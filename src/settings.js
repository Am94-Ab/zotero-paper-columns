var PaperColumnsPane = {
	HTML: "http://www.w3.org/1999/xhtml",

	init() {
		this.list = document.getElementById("pcs-list");
		document.getElementById("pcs-add-column").addEventListener("click", () => {
			this.addColumn({ id: "", name: "", prefix: "", kind: "tags", multi: false, show: true, values: [{ name: "", color: "#2ea8e5" }] });
		});
		document.getElementById("pcs-add-text").addEventListener("click", () => {
			this.addColumn({ id: "", name: "", prefix: "", kind: "text", multi: false, show: true, values: [] });
		});
		for (let name of ["showTags", "autoNew", "autoOpen"]) {
			let box = document.getElementById("pcs-" + name);
			box.checked = Zotero.PaperColumns.getAuto(name);
			box.addEventListener("change", () => Zotero.PaperColumns.setAuto(name, box.checked));
		}
		let translator = Zotero.PaperColumns.translator, options = translator.options(Zotero.PaperColumns);
		let field = name => document.getElementById("pcs-" + name);
		field("target").append(...Object.entries(translator.LANGUAGES).map(([value, name]) => this.el("option", { value }, name)));
		for (let name of ["mode", "target", "terms", "quality", "model"]) {
			field(name).value = options[name];
			field(name).addEventListener("change", () => {
				options = { ...options, [name]: field(name).value };
				if (name === "model") options.model = field(name).value = options.model.trim() || translator.DEFAULTS.model;
				Zotero.PaperColumns.setOptions("translate", options);
				field("advanced").hidden = options.quality !== "advanced";
			});
		}
		field("advanced").hidden = options.quality !== "advanced";
		translator.getKey().then((key) => {
			field("key").value = key;
		}).catch(e => Zotero.logError(e));
		field("key").addEventListener("change", () => translator.setKey(field("key").value.trim()).catch(e => Zotero.logError(e)));
		field("test").addEventListener("click", async () => {
			field("test").disabled = true;
			field("test-result").textContent = "…";
			try {
				await translator.setKey(field("key").value.trim());
				field("test-result").textContent = await translator.requestAdvanced("Generated code can hide technical debt.", options);
			}
			catch (e) {
				field("test-result").textContent = e.message;
			}
			field("test").disabled = false;
		});
		field("other").hidden = !translator.otherIsOn();
		document.getElementById("pcs-reset").addEventListener("click", () => {
			this.show(Zotero.PaperColumns.defaults(), Zotero.PaperColumns.config);
			this.say("The defaults are shown. Press Save to use them.");
		});
		document.getElementById("pcs-save").addEventListener("click", () => this.save());
		this.show(Zotero.PaperColumns.config);
		// The columns can also be changed in the main window
		window.addEventListener("focus", () => {
			if (this.shown === Zotero.PaperColumns.config) return;
			this.show(Zotero.PaperColumns.config);
			this.say("The columns were changed in the main window. This is the present state.");
		});
	},

	addColumn(col) {
		let card = this.column(col);
		this.list.append(card);
		card.querySelector(".pcs-name").focus();
		this.say("");
	},

	el(tag, props = {}, ...children) {
		let e = document.createElementNS(this.HTML, tag);
		for (let [k, v] of Object.entries(props)) {
			if (k === "onclick") e.addEventListener("click", v);
			else if (k in e) e[k] = v;
			else e.setAttribute(k, v);
		}
		e.append(...children);
		return e;
	},

	button(text, title, onclick) {
		return this.el("button", { type: "button", title, ariaLabel: title, onclick }, text);
	},

	move(node, by) {
		if (by < 0) node.previousElementSibling?.before(node);
		else node.nextElementSibling?.after(node);
	},

	show(columns, config = columns) {
		this.shown = config;
		document.getElementById("pcs-research").textContent = Zotero.PaperColumns.setups.active;
		this.list.replaceChildren(...columns.map(c => this.column(c)));
	},

	column(col) {
		let text = col.kind === "text";
		let values = this.el("div", { className: "pcs-values" }, ...col.values.map(v => this.value(v)));
		let card = this.el("div", { className: "pcs-column" },
			this.el("div", { className: "pcs-row" },
				this.el("label", {}, "Column", this.el("input", { type: "text", className: "pcs-name", value: col.name })),
				this.el("label", {}, text ? "Line in Extra" : "Tag prefix", this.el("input", { type: "text", className: "pcs-prefix", value: col.prefix })),
				...(text ? [] : [this.el("label", {}, this.el("input", { type: "checkbox", className: "pcs-multi", checked: col.multi }), "Several values per item")]),
				this.button("↑", "Move column up", () => this.move(card, -1)),
				this.button("↓", "Move column down", () => this.move(card, 1)),
				this.button("Remove column", "Remove column (its tags or text stay on your items)", () => card.remove())),
			values,
			text ? "Free text, one line per item." : this.button("Add value", "Add value", () => {
				let row = this.value({ name: "", color: Zotero.PaperColumns.editor.nextColor(Zotero.PaperColumns.editor.read(values)) });
				values.append(row);
				row.querySelector(".pcs-value-name").focus();
			}));
		card.dataset.id = col.id;
		card.dataset.kind = col.kind;
		card.dataset.show = col.show ? "1" : "";
		return card;
	},

	value(v) {
		return Zotero.PaperColumns.editor.row(window, v);
	},

	read() {
		return [...this.list.children].map(card => ({
			id: card.dataset.id,
			kind: card.dataset.kind,
			show: !!card.dataset.show,
			name: card.querySelector(".pcs-name").value,
			prefix: card.querySelector(".pcs-prefix").value,
			multi: !!card.querySelector(".pcs-multi")?.checked,
			values: Zotero.PaperColumns.editor.read(card),
		}));
	},

	say(text, error = false) {
		let m = document.getElementById("pcs-message");
		m.textContent = text;
		m.classList.toggle("error", error);
	},

	async save() {
		try {
			if (!await Zotero.PaperColumns.change(window, this.read())) return;
			this.show(Zotero.PaperColumns.config);
			this.say("Saved.");
		}
		catch (e) {
			this.say(e.message, true);
		}
	},
};

// This script runs before the pane's markup is inserted
(function waitForPane(tries) {
	if (document.getElementById("pcs-list")) PaperColumnsPane.init();
	else if (tries) window.setTimeout(() => waitForPane(tries - 1), 25);
})(400);
