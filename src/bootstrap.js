/*
 * Paper Columns
 * A "tags" column shows the tags that start with its prefix.
 * A "text" column shows the line "Prefix: text" of the Extra field.
 */
var PC;

const PREFS = "extensions.paper-columns.";
const GREY = "#8a8a8a";
// CSL variables that Zotero has no field for, but that citation styles can print from Extra
const CSL_ONLY = new Set(["type", "status", "annote", "note", "keyword", "source", "event", "event-title", "event-place", "original-date",
	"original-title", "original-publisher", "original-publisher-place", "reviewed-title", "submitted", "available-date",
	"references", "dimensions", "scale", "jurisdiction", "authority", "part-number", "part-title", "supplement-number", "printing-number"]);
const HTML = "http://www.w3.org/1999/xhtml";

const DEFAULTS = [
	{ id: "reading", name: "Reading", prefix: "reading : ", show: true, values: [
		["to read", "#8a8a8a"], ["reading", "#e0b400"], ["read", "#2ea87e"], ["read again", "#a06cd5"]] },
	{ id: "priority", name: "Priority", prefix: "priority : ", values: [
		["high", "#e5484d"], ["medium", "#e0b400"], ["low", "#8a8a8a"]] },
	{ id: "aspect", name: "Aspect", prefix: "/", multi: true, show: true, values: [
		["Detection", "#ff8c19"], ["Mitigation", "#2ea8e5"], ["Detection & Mitigation", "#009980"],
		["Causes", "#e5484d"], ["Types & Indicators", "#a06cd5"], ["Tool", "#5b7fe0"], ["Dataset or benchmark", "#a57c52"],
		["Impact", "#e0b400"], ["Management", "#d6409f"], ["Concepts", "#4a9c5d"], ["Research method", "#6b7a8f"]] },
	{ id: "rq", name: "Research questions", prefix: "rq : ", multi: true, show: true, values: [
		["RQ1", "#5fb236", "Detection"], ["RQ2", "#a28ae5", "Mitigation"], ["RQ3", "#2ea8e5", "Causes"], ["RQ4", "#f19837", "Indicators"]] },
	{ id: "type", name: "Paper type", prefix: "type : ", show: true, values: [
		["original article", "#2ea8e5"], ["review", "#a06cd5"], ["short paper", "#e0b400"], ["position paper", "#e5484d"],
		["guideline", "#ff8c19"], ["book or chapter", "#a57c52"], ["report", "#5b7fe0"], ["thesis", "#2ea87e"], ["website", "#8a8a8a"]] },
	{ id: "contribution", name: "Contribution", prefix: "contribution : ", multi: true, values: [
		["framework", "#5b7fe0"], ["tool", "#2ea87e"], ["model", "#a06cd5"], ["dataset", "#a57c52"], ["algorithm", "#ff8c19"],
		["empirical study", "#2ea8e5"]] },
	{ id: "method", name: "Method", prefix: "method : ", multi: true, values: [
		["experiment", "#2ea8e5"], ["repository mining", "#ff8c19"], ["case study", "#a57c52"], ["survey", "#e0b400"],
		["interviews", "#a06cd5"], ["benchmark", "#5b7fe0"], ["new approach", "#2ea87e"], ["literature review", "#e5484d"]] },
	{ id: "decision", name: "Decision", prefix: "decision : ", values: [
		["include", "#2ea87e"], ["uncertain", "#e0b400"], ["exclude", "#e5484d"]] },
	{ id: "reason", name: "Exclusion reason", prefix: "excluded : ", values: [
		["off topic", "#8a8a8a"], ["no empirical results", "#ff8c19"], ["not peer-reviewed", "#e0b400"], ["not in English", "#5b7fe0"],
		["no full text", "#a57c52"], ["duplicate or other version", "#a06cd5"]] },
	{ id: "quality", name: "Quality", prefix: "quality : ", values: [
		["4/4", "#2ea87e"], ["3/4", "#8fb339"], ["2/4", "#e0b400"], ["1/4", "#ff8c19"], ["0/4", "#e5484d"]] },
	{ id: "finding", name: "Key finding", prefix: "Key finding", kind: "text" },
	{ id: "gap", name: "Gap", prefix: "Research gap", kind: "text" },
	{ id: "titleTranslation", name: "Title translation", prefix: "Title translation", kind: "text" },
].map(c => ({
	kind: "tags", multi: false, show: false, ...c,
	values: (c.values || []).map(([name, color, note = ""]) => ({ name, color, note })),
}));

const clone = x => JSON.parse(JSON.stringify(x));
const label = s => s.charAt(0).toUpperCase() + s.slice(1);

class PaperColumns {
	constructor(id, rootURI) {
		this.id = id;
		this.rootURI = rootURI;
		this.keys = [];
		this.keyOf = new Map(); // id of a column -> the name Zotero gave it
		this.patched = new Map();
		this.config = this.load();
		this.setups = this.getOptions("setups", { active: "My research", others: [] });
		this.findForeign();
		this.filter = new PaperFilter(this);
	}

	/* ---------- settings ---------- */

	defaults() {
		return clone(DEFAULTS);
	}

	load() {
		try {
			let saved = Zotero.Prefs.get(PREFS + "columns", true);
			if (saved) return this.check(JSON.parse(saved));
		}
		catch (e) {
			Zotero.logError(e);
		}
		return clone(DEFAULTS);
	}

	/** Returns a clean copy; throws an Error with a message for the user if the settings can't work. */
	check(columns) {
		if (!Array.isArray(columns)) throw new Error("The settings are not a list of columns.");
		let prefixes = new Map(), ids = new Set();
		// The copy matters: a list made by the settings window can't be used once that window is closed
		return clone(columns).map((c) => {
			let name = String(c.name || "").trim();
			let kind = c.kind === "text" ? "text" : "tags";
			let prefix = String(c.prefix || "").trimStart();
			if (kind === "text") prefix = prefix.replace(/[\s:]+$/, "");
			if (!name) throw new Error("Every column needs a name.");
			if (!prefix) throw new Error(`The column "${name}" needs a prefix.`);
			let key = prefix.toLowerCase();
			for (let [p, k] of prefixes) {
				if (k === kind && (kind === "text" ? p === key : p.startsWith(key) || key.startsWith(p))) {
					throw new Error(`The prefix of "${name}" overlaps with that of another column.`);
				}
			}
			if (kind === "text") {
				// Zotero reads some lines of Extra as citation data, e.g. "Status: ..." or "DOI: ..."
				let { fields, creators, itemType } = Zotero.Utilities.Internal.extractExtraFields(`${prefix}: 2000`);
				if (/[:\n]/.test(prefix) || fields.size || creators.length || itemType || CSL_ONLY.has(key.replace(/ /g, "-"))) {
					throw new Error(`"${prefix}" can't be used for "${name}", because Zotero reads that line of Extra as citation data.`);
				}
			}
			prefixes.set(key, kind);
			let id = String(c.id || "").replace(/[^\w-]/g, "") || "c" + Zotero.Utilities.randomString(6);
			if (ids.has(id)) throw new Error("Two columns have the same internal ID.");
			ids.add(id);
			let seen = new Set();
			let values = (c.values || []).map(v => ({
				name: String(v.name || "").trim(),
				color: /^#[0-9a-f]{6}$/i.test(v.color) ? v.color : GREY,
				note: String(v.note || "").trim(),
			})).filter((v) => {
				let k = v.name.toLowerCase();
				if (!k || seen.has(k)) return false;
				return seen.add(k);
			});
			return { id, name, prefix, kind, multi: !!c.multi, show: !!c.show, values };
		});
	}

	save(columns) {
		let before = this.config;
		this.config = this.check(columns);
		Zotero.Prefs.set(PREFS + "columns", JSON.stringify(this.config), true);
		this.findForeign();
		this.filter.prune(before);
		this.unregister();
		this.register();
		this.redrawTagLists();
	}

	/** Saves changed columns. When a value or a prefix has a new name, asks whether the papers follow. Returns false if the user cancels. */
	async change(window, columns) {
		this.check(columns); // refuses wrong settings before anything is asked
		let { changes, items } = await this.findRenamed(columns);
		let follow = items.length ? this.askRename(window, items.length, changes) : false;
		if (follow === null) return false;
		this.save(columns);
		if (follow) await this.retag(items, changes);
		return true;
	}

	/** true: change the papers too; false: leave them; null: cancel. */
	askRename(window, n, changes) {
		let [[from, { to }]] = changes, more = changes.size - 1, p = Services.prompt;
		let text = `${n === 1 ? "One paper has" : `${n} papers have`} a tag with the old name: “${from}” is now “${to}”${more ? `, and ${more} more` : ""}. Change the tags of the papers as well?`;
		let answer = p.confirmEx(window, "Paper Columns", text, p.BUTTON_POS_0 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_1 * p.BUTTON_TITLE_CANCEL
			+ p.BUTTON_POS_2 * p.BUTTON_TITLE_IS_STRING, "Change the papers", null, "Leave the papers", null, {});
		return [true, null, false][answer];
	}

	/** Tags that have another name in `columns` than now, and the papers that have them. */
	async findRenamed(columns) {
		let changes = new Map(), ids = new Set();
		let elsewhere = this.tagsOf(this.setups.others.flatMap(s => s.columns));
		let libraries = Zotero.Libraries.getAll().filter(l => l.editable && ["user", "group"].includes(l.libraryType));
		for (let col of columns.filter(c => c.kind === "tags")) {
			let old = this.config.find(c => c.id === col.id && c.kind === "tags");
			if (!old) continue;
			let start = old.prefix.toLowerCase(), prefix = col.prefix.trimStart();
			let names = new Map(col.values.filter(v => v.was && v.name.trim() && v.was !== v.name.trim()).map(v => [v.was.toLowerCase(), v.name.trim()]));
			if (!names.size && prefix === old.prefix) continue;
			for (let { libraryID } of libraries) {
				for (let { tag } of await Zotero.Tags.getAll(libraryID)) {
					let key = tag.toLowerCase();
					if (!key.startsWith(start) || key.length === start.length || this.foreign.has(key)) continue;
					let name = tag.slice(start.length).trim(), to = prefix + (names.get(name.toLowerCase()) ?? name);
					if (to === tag) continue;
					let found = (await Zotero.Tags.getTagItems(libraryID, Zotero.Tags.getID(tag))).filter(id => this.usable(Zotero.Items.get(id)));
					if (!found.length) continue;
					// Another research may use the same tag: then the papers keep it beside the new one
					changes.set(tag, { to, keep: elsewhere.has(key) });
					for (let id of found) ids.add(id);
				}
			}
		}
		return { changes, items: Zotero.Items.get([...ids]) };
	}

	/** Gives papers the new tags, all at once, so that two values can also swap their names. */
	async retag(items, changes) {
		await Zotero.DB.executeTransaction(async () => {
			for (let item of items) {
				let tags = new Map();
				for (let t of item.getTags()) {
					let change = changes.get(t.tag);
					if (!change || change.keep) tags.set(t.tag, t);
					if (change) tags.set(change.to, { tag: change.to });
				}
				item.setTags([...tags.values()]);
				await item.save({ skipDateModifiedUpdate: true });
			}
		});
	}

	/* ---------- one set of columns for each research ---------- */

	/** `config` holds the columns of the research in use; those of the others wait in `setups.others`. */
	storeSetups(active, others) {
		this.setups = clone({ active, others });
		this.setOptions("setups", this.setups);
	}

	checkName(name, except) {
		name = String(name).trim();
		if (!name) throw notice("The research needs a name.");
		let used = [this.setups.active, ...this.setups.others.map(s => s.name)].filter(n => n !== except);
		if (used.some(n => n.toLowerCase() === name.toLowerCase())) throw notice(`There is already a research called “${name}”.`);
		return name;
	}

	/** Changes to another research, or to a new one with the given columns. */
	useSetup(name, columns) {
		let { active, others } = this.setups;
		columns = this.check(columns || others.find(s => s.name === name).columns);
		this.storeSetups(name, [...others.filter(s => s.name !== name), { name: active, columns: this.config }]);
		this.save(columns);
	}

	renameSetup(name) {
		this.storeSetups(this.checkName(name, this.setups.active), this.setups.others);
	}

	/** Deletes the columns of the research in use and goes to the next one. Tags stay on the papers. */
	deleteSetup() {
		let [next, ...rest] = this.setups.others;
		if (!next) return;
		let columns = this.check(next.columns);
		this.storeSetups(next.name, rest);
		this.save(columns);
	}

	/** A tag prefix that no research uses yet: made from `name`, or from "name 2", "name 3"… */
	freePrefix(name, make) {
		let used = [...this.config, ...this.setups.others.flatMap(s => s.columns)].map(c => c.prefix.toLowerCase());
		name = name.replace(/[:/\s]+/g, " ").trim() || "research";
		for (let i = 1; i < 50; i++) {
			let prefix = make(i > 1 ? `${name} ${i}` : name), key = prefix.toLowerCase();
			if (!used.some(u => u.startsWith(key) || key.startsWith(u))) return prefix;
		}
		throw notice("Choose another name for this research: a column already uses tags that start like it.");
	}

	/** All tags that the values of these columns stand for, in small letters. */
	tagsOf(columns) {
		return new Set(columns.filter(c => c.kind === "tags").flatMap(c => c.values.map(v => (c.prefix + v.name).toLowerCase())));
	}

	/** Tags that only another research uses. They are not shown as unknown values here. */
	findForeign() {
		let mine = this.tagsOf(this.config);
		this.foreign = new Set([...this.tagsOf(this.setups.others.flatMap(s => s.columns))].filter(t => !mine.has(t)));
	}

	/* ---------- tags ---------- */

	usable(item) {
		if (!item || item.isFeedItem || !(item.isRegularItem() || (item.isAttachment() && item.isTopLevelItem()))) return false;
		// Some plugins keep their own data in an item with this name
		return !(item.itemTypeID === Zotero.ItemTypes.getID("computerProgram") && item.getField("title") === "Addon Item");
	}

	getText(item, col) {
		if (!item.isRegularItem()) return "";
		let start = col.prefix.toLowerCase() + ":";
		let line = item.getField("extra").split("\n").find(l => l.toLowerCase().startsWith(start));
		return line ? line.slice(start.length).trim() : "";
	}

	async setText(item, col, text) {
		text = text.replace(/\s+/g, " ").trim();
		let start = col.prefix.toLowerCase() + ":";
		let lines = item.getField("extra").split("\n");
		let i = lines.findIndex(l => l.toLowerCase().startsWith(start));
		let line = `${col.prefix}: ${text}`;
		if (i >= 0) lines.splice(i, 1, ...(text ? [line] : []));
		else if (text) lines.push(line);
		item.setField("extra", lines.join("\n").replace(/^\n+/, ""));
		await item.saveTx({ skipDateModifiedUpdate: true });
	}

	async editText(window, item, col) {
		let value = { value: this.getText(item, col) };
		let title = item.getDisplayTitle();
		if (title.length > 90) title = title.slice(0, 90) + "…";
		if (Services.prompt.prompt(window, col.name, title, value, null, {})) {
			await this.setText(item, col, value.value);
		}
	}

	/** Plain text of a cell, for the export. */
	textOf(item, col) {
		return col.kind === "text" ? this.getText(item, col) : this.valuesOf(item, col).map(v => label(v.name)).join("; ");
	}

	/** Values of one column for an item, in the order of the settings; unknown values come last, in grey. */
	valuesOf(item, col) {
		let prefix = col.prefix.toLowerCase();
		let found = item.getTags()
			.filter(t => t.tag.toLowerCase().startsWith(prefix) && t.tag.length > prefix.length && !this.foreign.has(t.tag.toLowerCase()))
			.map((t) => {
				let name = t.tag.slice(prefix.length).trim();
				let i = col.values.findIndex(v => v.name.toLowerCase() === name.toLowerCase());
				return { tag: t.tag, name, order: i < 0 ? 98 : i, color: i < 0 ? GREY : col.values[i].color, note: col.values[i]?.note || "" };
			});
		return found.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
	}

	/** value === null clears the column. */
	async apply(items, col, value) {
		items = items.filter(i => this.usable(i) && i.isEditable());
		let has = i => this.valuesOf(i, col).filter(v => value !== null && v.name.toLowerCase() === value.toLowerCase());
		let remove = value !== null && col.multi && items.every(i => has(i).length);
		await Zotero.DB.executeTransaction(async () => {
			for (let item of items) {
				let mine = has(item), changed = false;
				let drop = value === null ? this.valuesOf(item, col)
					: remove ? mine
						: col.multi ? [] : this.valuesOf(item, col).filter(v => !mine.includes(v));
				for (let v of drop) changed = item.removeTag(v.tag) || changed;
				if (value !== null && !remove && !mine.length) changed = item.addTag(col.prefix + value) || changed;
				if (changed) await item.save({ skipDateModifiedUpdate: true });
			}
		});
	}

	/* ---------- columns ---------- */

	register() {
		let self = this;
		for (let col of this.config) this.keyOf.set(col.id, Zotero.ItemTreeManager.registerColumn({
			dataKey: col.id,
			label: col.name,
			pluginID: this.id,
			enabledTreeIDs: ["main"],
			width: String(Math.round(this.widthOf(col))),
			minWidth: 40,
			zoteroPersist: ["width", "hidden", "sortDirection"],
			// The number keeps the order of the settings when the column is sorted
			...(col.show ? { defaultIn: ["default"] } : {}),
			dataProvider: item => (!self.usable(item) ? ""
				: col.kind === "text" ? self.getText(item, col)
				: self.valuesOf(item, col).map(v => String(v.order + 1).padStart(2, "0") + " " + v.name).join(", ")),
			// Zotero calls this without the item tree as `this`
			renderCell: (index, data, column, isFirst, doc) => self.renderCell(
				doc.defaultView.ZoteroPane?.itemsView, col, index, column, doc),
		}));
		this.keys = [...this.keyOf.values()].filter(Boolean);
	}

	/** First width of a column: room for its longest value. */
	widthOf(col) {
		if (col.kind === "text") return 150;
		let pill = 56 + 7 * Math.max(0, ...col.values.map(v => v.name.length));
		return col.multi ? Math.min(250, 2.2 * pill) : Math.max(48 + 7 * col.name.length, Math.min(150, pill));
	}

	unregister() {
		for (let key of this.keys) Zotero.ItemTreeManager.unregisterColumn(key);
		this.keys = [];
		this.keyOf.clear();
	}

	renderCell(tree, col, index, column, doc) {
		let el = (tag, cls, text) => {
			let e = doc.createElementNS(HTML, tag);
			if (cls) e.className = cls;
			if (text) e.textContent = text;
			return e;
		};
		let item = tree?.getRow?.(index)?.ref;
		let cell = el("span", `cell ${column.className} paper-columns-cell`);
		if (!this.usable(item)) return cell;
		if (col.kind === "text") {
			let text = this.getText(item, col);
			if (text) {
				cell.append(el("span", "paper-columns-text", text));
				cell.title = text;
			}
			if (!item.isEditable() || !item.isRegularItem()) return cell;
			if (!text) cell.append(el("span", "paper-columns-add", "+"));
			cell.classList.add("clickable");
			cell.addEventListener("click", (event) => {
				if (event.button === 0) this.editText(doc.defaultView, item, col).catch(e => Zotero.logError(e));
			});
			cell.addEventListener("dblclick", event => event.stopPropagation());
			return cell;
		}
		let values = this.valuesOf(item, col);
		for (let v of values) {
			let pill = el("span", v.name.length > 12 ? "paper-columns-pill" : "paper-columns-pill short");
			pill.style.setProperty("--pc", v.color);
			pill.append(el("span", "", label(v.name)));
			cell.append(pill);
		}
		if (values.length) cell.title = values.map(v => label(v.name) + (v.note ? ` — ${v.note}` : "")).join("\n");
		if (!item.isEditable()) return cell;
		if (!values.length) cell.append(el("span", "paper-columns-add", "+"));
		// Zotero does not change the selection when a "clickable" cell is clicked
		cell.classList.add("clickable");
		cell.addEventListener("click", (event) => {
			if (event.button !== 0) return;
			let selected = doc.defaultView.ZoteroPane.getSelectedItems();
			let items = selected.includes(item) ? selected : [item];
			this.openPopup(doc, cell, col, items);
		});
		cell.addEventListener("dblclick", event => event.stopPropagation());
		return cell;
	}

	/* ---------- menus ---------- */

	dot(color, checked) {
		let tick = checked ? '<path d="M4.6 8.3l2.3 2.3 4.4-4.8" fill="none" stroke="#fff" stroke-width="1.8"/>' : "";
		return "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="${checked ? 7 : 5}" fill="${color}"/>${tick}</svg>`);
	}

	fillMenu(popup, col, items) {
		let doc = popup.ownerDocument;
		popup.replaceChildren();
		items = items.filter(i => this.usable(i) && i.isEditable());
		let current = col.kind === "text" ? [] : items.map(i => this.valuesOf(i, col).map(v => v.name.toLowerCase()));
		let add = (text, run, color, checked) => {
			let m = doc.createXULElement("menuitem");
			m.setAttribute("label", text);
			if (color) {
				m.setAttribute("class", "menuitem-iconic");
				m.setAttribute("image", this.dot(color, checked));
				if (checked) m.setAttribute("aria-checked", "true");
			}
			m.addEventListener("command", (event) => {
				event.stopPropagation();
				Promise.resolve(run()).catch(e => Zotero.logError(e));
			});
			popup.append(m);
			return m;
		};
		if (col.kind === "text") {
			add("Edit…", () => this.editText(doc.defaultView, items[0], col)).disabled = items.length !== 1 || !items[0].isRegularItem();
			return;
		}
		for (let v of col.values) {
			let checked = current.length && current.every(c => c.includes(v.name.toLowerCase()));
			add(label(v.name) + (v.note ? ` — ${v.note}` : ""), () => this.apply(items, col, v.name), v.color, checked);
		}
		popup.append(doc.createXULElement("menuseparator"));
		add("Clear", () => this.apply(items, col, null)).disabled = !current.some(c => c.length);
		add("New value…", () => this.addValue(doc.defaultView, col, items));
		add(`Edit “${col.name}”…`, () => PaperEditor.showColumn(doc.defaultView, this, col.id));
	}

	/** Asks for a value that the list does not have yet, and gives it to the papers. */
	async addValue(window, col, items) {
		let input = { value: "" };
		if (!Services.prompt.prompt(window, col.name, "New value:", input, null, {})) return;
		let name = input.value.trim();
		if (!name) return;
		let known = col.values.find(v => v.name.toLowerCase() === name.toLowerCase());
		if (!known) {
			this.save(this.config.map(c => (c.id !== col.id ? c
				: { ...c, values: [...c.values, { name, color: PaperEditor.nextColor(c.values) }] })));
		}
		await this.apply(items, this.config.find(c => c.id === col.id), known?.name || name);
	}

	openPopup(doc, anchor, col, items) {
		doc.getElementById("paper-columns-popup")?.remove();
		let popup = doc.createXULElement("menupopup");
		popup.id = "paper-columns-popup";
		(doc.getElementById("mainPopupSet") || doc.documentElement).append(popup);
		popup.addEventListener("popuphidden", () => doc.defaultView.setTimeout(() => popup.remove(), 0));
		this.fillMenu(popup, col, items);
		popup.openPopup(anchor, "after_start", 0, 0, false, false);
	}

	/* ---------- filter ---------- */

	/** The tags chosen in Zotero's own tag list. */
	currentFilter(window) {
		return new Set(window.ZoteroPane.getCollectionTreeRows()[0]?.tags || []);
	}

	/** Clears the filters of the columns and the tags chosen in Zotero's tag list. */
	async clearFilters(window) {
		let pane = window.ZoteroPane, tags = this.currentFilter(window).size;
		if (tags && pane.tagSelector) {
			pane.tagSelector.clearTagSelection();
			await pane.updateTagFilter();
			pane.tagSelector.forceUpdate?.();
		}
		// The tag selector is hidden
		else if (tags) await pane.itemsView.setFilter("tags", new Set());
		if (this.filter.active(window).size) await this.filter.clear(window);
	}

	/** Shows only the papers that also have this tag of a column. */
	filterByTag(window, tag) {
		let col = this.config.find(c => c.kind === "tags" && tag.toLowerCase().startsWith(c.prefix.toLowerCase()));
		let name = tag.slice(col.prefix.length).trim();
		return this.filter.narrow(window, col, { key: name.toLowerCase(), text: label(name), order: 0 });
	}

	/** One value of a column with a click; the last entry opens the full filter. */
	async fillFilterMenu(window, popup, col) {
		let doc = window.document, key = "pc:" + col.id, old = this.filter.active(window).get(key);
		let values = await this.filter.found(window, key);
		popup.replaceChildren();
		let add = (text, run) => {
			let m = doc.createXULElement("menuitem");
			m.setAttribute("label", text);
			m.addEventListener("command", (event) => {
				event.stopPropagation();
				run().catch(e => Zotero.logError(e));
			});
			popup.append(m);
			return m;
		};
		for (let v of values) {
			let on = !!old && !old.not && old.match !== "none" && old.set.has(v.key), only = on && old.set.size === 1;
			let m = add(`${v.key ? v.text : "Not set"}${v.note ? ` — ${v.note}` : ""} (${v.count})`,
				() => this.filter.set(window, key, only ? null : { not: false, set: new Map([[v.key, v]]) }));
			m.setAttribute("class", "menuitem-iconic");
			m.setAttribute("image", this.dot(v.color || GREY, on));
		}
		popup.append(doc.createXULElement("menuseparator"));
		add("Choose several…", () => this.filter.open(window, key));
	}

	/* ---------- export ---------- */

	/** The choices that the user made in a dialog the last time. */
	getOptions(name, defaults) {
		try {
			return { ...defaults, ...JSON.parse(Zotero.Prefs.get(PREFS + name, true) || "{}") };
		}
		catch (e) {
			Zotero.logError(e);
			return defaults;
		}
	}

	setOptions(name, options) {
		Zotero.Prefs.set(PREFS + name, JSON.stringify(options), true);
	}

	/** Asks for a file to save, or for a folder. Returns its path, or null if the user cancels. */
	async pickPath(window, { title, format, name, folder, start }) {
		let { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
		let fp = new FilePicker();
		fp.init(window, title, folder ? fp.modeGetFolder : fp.modeSave);
		if (folder) {
			if (start && await IOUtils.exists(start)) fp.displayDirectory = start;
		}
		else {
			fp.appendFilter([...PaperExport.FORMATS, ...PaperCharts.FORMATS].find(f => f[0] === format)[1], "*." + format);
			fp.defaultString = `${name}.${format}`;
			fp.defaultExtension = format;
		}
		let answer = await fp.show();
		if (answer !== fp.returnOK && answer !== fp.returnReplace) return null;
		return folder || fp.file.toLowerCase().endsWith("." + format) ? fp.file : `${fp.file}.${format}`;
	}

	/** All papers in the list, in the order shown. */
	listedItems(window) {
		let view = window.ZoteroPane.itemsView, items = [];
		for (let i = 0; i < view.rowCount; i++) {
			let ref = view.getRow(i).ref;
			if (ref instanceof Zotero.Item && ref.isRegularItem() && this.usable(ref)) items.push(ref);
		}
		return items;
	}

	exportTable(window) {
		let chosen = window.ZoteroPane.getSelectedItems();
		// Selected files and annotations stand for their paper
		let selected = [...new Set(chosen.map(i => i.topLevelItem))].filter(i => i.isRegularItem());
		return PaperExport.run(window, this, selected, this.listedItems(window), chosen.filter(i => i.isAnnotation()));
	}

	addButton(window) {
		let doc = window.document;
		let search = doc.getElementById("zotero-tb-search");
		if (!search) return;
		let button = doc.createXULElement("toolbarbutton");
		button.id = "paper-columns-button";
		button.className = "zotero-tb-button";
		button.setAttribute("type", "menu");
		button.setAttribute("wantdropmarker", "true");
		button.setAttribute("tooltiptext", "Paper Columns: filter, dashboard, export and backup");
		button.style.listStyleImage = `url("${this.rootURI}icon.svg")`;
		let popup = doc.createXULElement("menupopup");
		button.append(popup);
		let spinner = doc.getElementById("zotero-tb-search-spinner") || search;
		spinner.before(button);
		popup.addEventListener("popupshowing", (event) => {
			if (event.target !== popup) return;
			popup.replaceChildren();
			let item = (text, run) => {
				let m = doc.createXULElement("menuitem");
				m.setAttribute("label", text);
				m.addEventListener("command", () => Promise.resolve(run()).catch(e => Zotero.logError(e)));
				popup.append(m);
				return m;
			};
			let usable = this.filter.usableIn(window);
			for (let col of this.config.filter(c => c.kind === "tags")) {
				let m = doc.createXULElement("menu");
				m.disabled = !usable;
				m.setAttribute("label", col.name);
				let p = doc.createXULElement("menupopup");
				m.append(p);
				popup.append(m);
				if (usable) this.fillFilterMenu(window, p, col).catch(e => Zotero.logError(e));
			}
			let others = doc.createXULElement("menu"), columns = doc.createXULElement("menupopup");
			others.setAttribute("label", "Other columns");
			others.disabled = !usable;
			others.append(columns);
			popup.append(others);
			let own = new Set(this.keys), shown = window.ZoteroPane.itemsView?._getColumns().filter(c => !c.hidden && !own.has(c.dataKey)) || [];
			let keys = usable ? [...shown.map(c => c.dataKey), "tags", ...this.config.filter(c => c.kind === "text").map(c => "pc:" + c.id)] : [];
			for (let key of keys) {
				let m = doc.createXULElement("menuitem");
				m.setAttribute("label", `${this.filter.nameOf(window, key)}…`);
				m.addEventListener("command", () => this.filter.open(window, key).catch(e => Zotero.logError(e)));
				columns.append(m);
			}
			popup.append(doc.createXULElement("menuseparator"));
			let active = this.filter.active(window);
			for (let [key, filter] of active) {
				item(`Clear “${this.filter.nameOf(window, key)}”: ${this.filter.describe(filter)}`, () => this.filter.set(window, key, null));
			}
			item("Clear all filters", () => this.clearFilters(window)).disabled = !this.currentFilter(window).size && !active.size;
			let empty = !this.listedItems(window).length;
			popup.append(doc.createXULElement("menuseparator"));
			item("Research dashboard…", () => PaperInsight.showDashboard(window, this));
			item("Research question matrix…", () => PaperInsight.showMatrix(window, this)).disabled = empty;
			popup.append(doc.createXULElement("menuseparator"));
			item("Export to Excel, CSV or Word…", () => this.exportTable(window)).disabled = empty;
			item("Back up the library…", () => PaperBackup.show(window, this));
			popup.append(doc.createXULElement("menuseparator"));
			let research = doc.createXULElement("menu"), list = doc.createXULElement("menupopup");
			research.setAttribute("label", `Research: ${this.setups.active}`);
			research.append(list);
			popup.append(research);
			PaperEditor.fillMenu(window, list, this);
			item("Column settings…", () => Zotero.Utilities.Internal.openPreferences(this.paneID));
		});
	}

	/* ---------- tag list (bottom left) ---------- */

	/** True for a tag that a column already shows. */
	isColumnTag(name) {
		name = name.toLowerCase();
		return [...this.config, ...this.setups.others.flatMap(s => s.columns)].some(c => c.kind === "tags" && name.startsWith(c.prefix.toLowerCase()));
	}

	/** Leaves the columns' tags out of Zotero's tag list. Only the drawing changes, not the tags. */
	patchTagList(window) {
		let proto = Zotero.TagSelector?.prototype;
		if (proto && !this.patched.has(proto)) {
			let self = this, original = proto.render;
			let render = function () {
				let element = original.call(this);
				self.markButton(window);
				if (self.getAuto("showTags")) return element;
				// React keeps these objects, so they have to belong to the window
				let { Object: WinObject } = window;
				let copy = WinObject.assign(new WinObject(), element);
				copy.props = WinObject.assign(new WinObject(), element.props);
				copy.props.tags = element.props.tags.filter(t => !self.isColumnTag(t.name));
				return copy;
			};
			proto.render = render;
			this.patched.set(proto, () => {
				if (proto.render === render) proto.render = original;
			});
		}
		this.redrawTagLists();
	}

	redrawTagLists() {
		for (let window of Zotero.getMainWindows()) window.ZoteroPane?.tagSelector?.forceUpdate();
	}

	/** The button is highlighted while the list is filtered, because the chosen tag may be hidden. */
	markButton(window) {
		let on = this.currentFilter(window).size || (this.filter.usableIn(window) && this.filter.active(window).size);
		window.document.getElementById("paper-columns-button")?.toggleAttribute("filtering", !!on);
	}

	/* ---------- automatic reading status (off by default) ---------- */

	getAuto(name) {
		return !!Zotero.Prefs.get(PREFS + name, true);
	}

	setAuto(name, on) {
		Zotero.Prefs.set(PREFS + name, !!on, true);
		if (name === "showTags") this.redrawTagLists();
	}

	async notify(event, type, ids) {
		if (type === "item") this.cite?.changed();
		let col = this.config.find(c => c.id === "reading" && c.kind === "tags");
		if (!col || col.values.length < 2) return;
		if (type === "item" && event === "add" && this.getAuto("autoNew") && !Zotero.Sync.Runner.syncInProgress) {
			let items = (await Zotero.Items.getAsync(ids))
				.filter(i => i.isRegularItem() && !i.isFeedItem && !this.valuesOf(i, col).length);
			if (items.length) await this.apply(items, col, col.values[0].name);
		}
		else if (type === "file" && event === "open" && this.getAuto("autoOpen")) {
			for (let file of await Zotero.Items.getAsync(ids)) {
				let item = file.parentItem || file;
				if (!this.usable(item)) continue;
				let first = col.values[0].name.toLowerCase();
				if (this.valuesOf(item, col).some(v => v.name.toLowerCase() === first)) {
					await this.apply([item], col, col.values[1].name);
				}
			}
		}
	}

	addToWindow(window) {
		let doc = window.document;
		if (!window.ZoteroPane || doc.getElementById("paper-columns-style")) return;
		let css = doc.createElementNS(HTML, "link");
		css.id = "paper-columns-style";
		css.rel = "stylesheet";
		css.href = this.rootURI + "style.css";
		doc.documentElement.append(css);
		this.addButton(window);
		this.patchTagList(window);
		this.filter.addToWindow(window);

		let itemMenu = doc.getElementById("zotero-itemmenu");
		if (!itemMenu) return;
		let menu = doc.createXULElement("menu");
		menu.id = "paper-columns-menu";
		menu.setAttribute("label", "Paper Columns");
		let popup = doc.createXULElement("menupopup");
		menu.append(popup);
		itemMenu.append(menu);
		popup.addEventListener("popupshowing", (event) => {
			if (event.target !== popup) return;
			popup.replaceChildren();
			let items = window.ZoteroPane.getSelectedItems();
			for (let col of this.config) {
				let m = doc.createXULElement("menu");
				m.setAttribute("label", col.name);
				let p = doc.createXULElement("menupopup");
				m.append(p);
				popup.append(m);
				this.fillMenu(p, col, items);
			}
			if (PaperTranslate.options(this).mode === "off") return;
			let papers = items.filter(i => i.isRegularItem());
			let add = (text, usable, run) => {
				let m = doc.createXULElement("menuitem");
				m.setAttribute("label", text);
				m.disabled = !usable;
				m.addEventListener("command", () => run().catch(e => Zotero.logError(e)));
				popup.append(m);
			};
			popup.append(doc.createXULElement("menuseparator"));
			if (this.config.some(c => c.id === "titleTranslation" && c.kind === "text")) {
				add(papers.length > 1 ? `Translate ${papers.length} titles` : "Translate title", papers.some(i => i.isEditable()),
					() => PaperTranslate.translateTitles(this, window, papers));
			}
			add("Translate abstract…", papers.length === 1 && papers[0].getField("abstractNote"),
				() => PaperTranslate.showAbstract(this, window, papers[0]));
		});
		let onShowing = (event) => {
			if (event.target !== itemMenu) return;
			menu.hidden = !window.ZoteroPane.getSelectedItems().some(i => this.usable(i) && i.isEditable());
		};
		itemMenu.addEventListener("popupshowing", onShowing);
		menu._removeListener = () => itemMenu.removeEventListener("popupshowing", onShowing);
	}

	removeFromWindow(window) {
		let doc = window.document;
		this.filter.removeFromWindow(window);
		doc.getElementById("paper-columns-menu")?._removeListener();
		for (let id of ["paper-columns-button", "paper-columns-menu", "paper-columns-popup", "paper-columns-style"]) {
			doc.getElementById(id)?.remove();
		}
		for (let dialog of doc.querySelectorAll(".paper-columns-dialog")) dialog.close();
	}
}

function install() {}

async function startup({ id, rootURI }) {
	for (let file of ["dialog", "filter", "export", "backup", "charts", "insight", "translate", "editor", "match", "cite"]) Services.scriptloader.loadSubScript(`${rootURI}${file}.js`, this);
	PC = new PaperColumns(id, rootURI);
	Zotero.PaperColumns = PC;
	for (let window of Zotero.getMainWindows()) PC.addToWindow(window);
	PC.register();
	PC.cite = new PaperCite(PC);
	PC.translator = PaperTranslate;
	PC.editor = PaperEditor;
	PaperTranslate.register(PC);
	PC.observer = Zotero.Notifier.registerObserver({
		notify: (event, type, ids) => PC?.notify(event, type, ids).catch(e => Zotero.logError(e)),
	}, ["item", "file"], "paperColumns");
	PC.paneID = await Zotero.PreferencePanes.register({
		pluginID: id,
		src: rootURI + "settings.xhtml",
		scripts: [rootURI + "settings.js"],
		stylesheets: [rootURI + "settings.css"],
		label: "Paper Columns",
		image: rootURI + "icon.svg",
	});
}

function onMainWindowLoad({ window }) {
	PC?.addToWindow(window);
}

function onMainWindowUnload({ window }) {
	PC?.removeFromWindow(window);
}

async function shutdown(data, reason) {
	if (reason === APP_SHUTDOWN) return;
	Zotero.Notifier.unregisterObserver(PC.observer);
	PaperTranslate.unregister();
	PC.cite?.shutdown();
	let unfiltered = PC.filter.shutdown();
	for (let window of Zotero.getMainWindows()) PC.removeFromWindow(window);
	PC.unregister();
	for (let restore of PC.patched.values()) restore();
	PC.redrawTagLists();
	// First of all, so that a new version that starts meanwhile does not lose its own
	delete Zotero.PaperColumns;
	// Let the item lists drop the columns before this code goes away
	let old = PC;
	await Zotero.Notifier.trigger("refresh", "itemtree", []);
	await unfiltered;
	if (PC === old) PC = undefined;
}

function uninstall() {}
