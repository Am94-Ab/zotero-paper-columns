/* Changing the columns: one column in a small window, and a set of columns for each research. Loaded by bootstrap.js. */

var PaperEditor = {
	PALETTE: ["#2ea8e5", "#ff8c19", "#a06cd5", "#2ea87e", "#e5484d", "#e0b400", "#5b7fe0", "#d6409f", "#a57c52", "#4a9c5d", "#009980", "#6b7a8f"],

	/** A colour that the values do not have yet. */
	nextColor(values) {
		let used = new Set(values.map(v => v.color.toLowerCase()));
		return this.PALETTE.find(c => !used.has(c)) || this.PALETTE[values.length % this.PALETTE.length];
	},

	/** The line of one value, here and in the settings. `was` keeps its present name, so that a new name can be seen. */
	row(window, v) {
		let { el, button } = dialogTools(window);
		let input = (type, cls, value, text, props = {}) => el("input", { type, className: cls, value, ariaLabel: text, ...props });
		let row = el("div", { className: "pcs-row pcs-value" }, input("color", "pcs-color", v.color, "Colour"), input("text", "pcs-value-name", v.name, "Value"),
			input("text", "pcs-note", v.note || "", "Description", { placeholder: "Description (optional)" }),
			button("↑", () => row.previousElementSibling?.before(row), { title: "Move up", ariaLabel: "Move up" }),
			button("↓", () => row.nextElementSibling?.after(row), { title: "Move down", ariaLabel: "Move down" }),
			button("✕", () => row.remove(), { title: "Remove value", ariaLabel: "Remove value" }));
		row.dataset.was = v.name;
		return row;
	},

	/** The values in the lines of `box`. */
	read(box) {
		return [...box.querySelectorAll(".pcs-value")].map(row => ({
			color: row.querySelector(".pcs-color").value,
			name: row.querySelector(".pcs-value-name").value,
			note: row.querySelector(".pcs-note").value,
			was: row.dataset.was,
		}));
	},

	showColumn(window, pc, id) {
		let { el, button, check, open } = dialogTools(window);
		let col = pc.config.find(c => c.id === id);
		let name = el("input", { type: "text", className: "pcs-name", value: col.name });
		let multi = check("pce-multi", "Several values per paper", col.multi);
		let values = el("div", { className: "pcs-values" }, ...col.values.map(v => this.row(window, v)));
		let message = el("span", { className: "pce-message" });
		message.setAttribute("role", "status");
		let save = button("Save", async () => {
			save.disabled = true;
			try {
				let columns = pc.config.map(c => (c.id !== id ? c : { ...c, name: name.value, multi: multi.querySelector("input").checked, values: this.read(values) }));
				if (await pc.change(window, columns)) dialog.close();
			}
			catch (e) {
				report(e);
				message.textContent = e.message;
			}
			save.disabled = false;
		}, { className: "pce-ok" });
		let dialog = open("paper-columns-editor", `Edit “${col.name}”`,
			el("div", { className: "pcs-row" }, el("label", {}, "Column name ", name), multi), values,
			el("div", { className: "pcs-row" }, button("Add value", () => {
				let row = this.row(window, { name: "", color: this.nextColor(this.read(values)) });
				values.append(row);
				row.querySelector(".pcs-value-name").focus();
			})),
			el("p", { className: "pce-hint" }, "When you remove a value, papers keep its tag and show it in grey."),
			el("div", { className: "pce-bar" }, message, button("Cancel", () => dialog.close()), save));
	},

	/** Columns for a new research: those in use now, with other aspects and research questions. */
	columnsFor(pc, name, aspects, questions) {
		let lines = text => text.split("\n").map(l => l.trim()).filter(Boolean);
		let columns = clone(pc.config), values = { aspect: [], rq: [] };
		for (let line of lines(aspects)) values.aspect.push({ name: line, color: this.nextColor(values.aspect) });
		for (let line of lines(questions)) {
			values.rq.push({ name: `RQ${values.rq.length + 1}`, note: line.replace(/^RQ\s*\d+\s*[:.)\-–—]?\s*/i, ""), color: this.nextColor(values.rq) });
		}
		for (let [id, list] of Object.entries(values)) {
			let col = columns.find(c => c.id === id && c.kind === "tags");
			if (!col) columns.push(col = pc.defaults().find(c => c.id === id));
			col.values = list;
			// Tags of its own: "RQ1" of one research says nothing about another
			col.prefix = pc.freePrefix(name, id === "rq" ? n => `rq ${n} : ` : n => `${n}/`);
		}
		return pc.check(columns);
	},

	showNew(window, pc) {
		let { el, button, open } = dialogTools(window);
		let name = el("input", { type: "text", className: "pce-wide" });
		let area = placeholder => el("textarea", { rows: 6, className: "pce-wide", placeholder, dir: "auto" });
		let aspects = area("Privacy\nUsability\nCost"), questions = area("Which methods are used?\nWhich problems remain?");
		let message = el("span", { className: "pce-message" });
		message.setAttribute("role", "status");
		let field = (text, input) => el("label", { className: "pce-field" }, el("span", {}, text), input);
		let dialog = open("paper-columns-new", "New research",
			el("p", { className: "pce-hint" }, `The new research gets the same columns as “${pc.setups.active}”, with its own aspects and research questions. Reading status, paper type and the other columns stay common to both. Nothing changes in “${pc.setups.active}”, and you can go back to it at any time.`),
			field("Name", name), field("Aspects, one per line", aspects), field("Research questions, one per line (RQ1, RQ2… are added)", questions),
			el("div", { className: "pce-bar" }, message, button("Cancel", () => dialog.close()), button("Create", () => {
				try {
					let chosen = pc.checkName(name.value);
					pc.useSetup(chosen, this.columnsFor(pc, chosen, aspects.value, questions.value));
					dialog.close();
				}
				catch (e) {
					report(e);
					message.textContent = e.message;
				}
			}, { className: "pce-ok" })));
		name.focus();
	},

	/** The menu that switches between researches. */
	fillMenu(window, popup, pc) {
		let doc = window.document, { active, others } = pc.setups;
		let add = (text, run, props = {}) => {
			let m = doc.createXULElement("menuitem");
			m.setAttribute("label", text);
			for (let [k, v] of Object.entries(props)) m.setAttribute(k, v);
			m.addEventListener("command", () => {
				try {
					run();
				}
				catch (e) {
					report(e);
					Services.prompt.alert(window, "Paper Columns", e.message);
				}
			});
			popup.append(m);
			return m;
		};
		popup.replaceChildren();
		for (let name of [active, ...others.map(s => s.name)].sort((a, b) => a.localeCompare(b))) {
			add(name, () => name !== active && pc.useSetup(name), { type: "radio", ...(name === active ? { checked: "true" } : {}) });
		}
		popup.append(doc.createXULElement("menuseparator"));
		add("New research…", () => this.showNew(window, pc));
		add("Rename this research…", () => {
			let value = { value: active };
			if (Services.prompt.prompt(window, "Paper Columns", "Name of this research:", value, null, {})) pc.renameSetup(value.value);
		});
		add("Delete this research…", () => {
			let text = `Delete “${active}”? Its columns and lists are deleted. The papers and their tags stay.`;
			if (Services.prompt.confirm(window, "Paper Columns", text)) pc.deleteSetup();
		}).disabled = !others.length;
	},
};
