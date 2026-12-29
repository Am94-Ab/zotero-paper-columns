/*
 * Filters on the column headers, like in a spreadsheet. Loaded by bootstrap.js.
 * Only the list changes: Zotero asks a collection for its items, and the ones that don't match are left out of the answer.
 * A filter is { not, set, match, contains, excludes, from, to }. `set` holds the ticked values,
 * or with `not` the values without a tick, so that values in other collections stay visible.
 */
var FILTER_DATES = new Set(["date", "year", "dateAdded", "dateModified", "accessDate", "lastRead"]);
var FILTER_SHOWN = 400;

var PaperFilter = class {
	constructor(pc) {
		this.pc = pc;
		this.states = new WeakMap(); // window -> Map of column -> filter
		this.windows = new Map(); // window -> function that undoes the changes to it
		this.patch();
	}

	/* ---------- the list ---------- */

	patch() {
		let proto = Zotero.CollectionTreeRow.prototype, self = this;
		let { getItems, isSearchMode } = proto;
		this.allItems = getItems;
		let filteredItems = async function (options) {
			let items = await getItems.apply(this, arguments);
			let window = options?.unfiltered ? null : self.windowOf(this);
			if (!window) return items;
			// Zotero opens the papers whose files are in the answer. That is right for a search, but not for a filter
			let children = isSearchMode.call(this);
			return items.filter(i => (children || !i.parentItemID) && self.passes(window, i.topLevelItem || i));
		};
		// Zotero then runs the filter again when a paper changes
		let filteredMode = function () {
			return isSearchMode.apply(this, arguments) || !!self.windowOf(this);
		};
		Object.assign(proto, { getItems: filteredItems, isSearchMode: filteredMode });
		this.unpatch = () => {
			if (proto.getItems === filteredItems) proto.getItems = getItems;
			if (proto.isSearchMode === filteredMode) proto.isSearchMode = isSearchMode;
		};
	}

	/** The window whose item list shows this collection, if a column is filtered there. */
	windowOf(row) {
		return Zotero.getMainWindows().find(w => this.active(w).size && w.ZoteroPane?.itemsView?.collectionTreeRows?.includes(row) && this.usableIn(w));
	}

	/** Feeds have other columns, and their items are not papers. */
	usableIn(window) {
		let rows = window.ZoteroPane?.itemsView?.collectionTreeRows || [];
		return rows.length > 0 && !rows.some(r => r.isFeedsOrFeed() || r.isShare() || r.isBucket());
	}

	active(window) {
		if (!this.states.has(window)) this.states.set(window, new Map());
		return this.states.get(window);
	}

	passes(window, item, except) {
		for (let [key, filter] of this.active(window)) {
			if (key !== except && !this.matches(item, key, filter)) return false;
		}
		return true;
	}

	matches(item, key, f) {
		if (f.contains || f.excludes) {
			let text = this.fold(this.textOf(item, key));
			if (f.contains && !text.includes(this.fold(f.contains))) return false;
			if (f.excludes && text.includes(this.fold(f.excludes))) return false;
		}
		if (f.from || f.to) {
			let date = this.dateOf(item, key);
			// "2023" stands for the whole year; "~" sorts after everything in it
			if (!date || (f.from && date + "~" < f.from) || (f.to && date > f.to + "~")) return false;
		}
		if (f.not && !f.set.size) return true;
		let keys = this.valuesOf(item, key).map(v => v.key);
		if (f.match === "all") return [...f.set.keys()].every(k => keys.includes(k));
		if (f.match === "none") return !keys.some(k => f.set.has(k));
		return keys.some(k => f.set.has(k) !== f.not);
	}

	/** Changes the filter of one column; null removes it. */
	async set(window, key, filter) {
		if (filter) this.active(window).set(key, filter);
		else this.active(window).delete(key);
		await this.refresh(window);
	}

	async clear(window) {
		this.active(window).clear();
		await this.refresh(window);
	}

	async refresh(window) {
		this.decorate(window);
		await this.listAgain(window);
	}

	async listAgain(window) {
		let view = window.ZoteroPane?.itemsView;
		if (!view?.collectionTreeRows?.length) return;
		view._cacheState?.();
		await view.rowProvider.refresh({ restoreSelection: true });
		await view.waitForLoad();
	}

	/** Shows only the papers with one more value, for the toolbar menu and the dashboard. */
	narrow(window, col, value) {
		let key = "pc:" + col.id, old = this.active(window).get(key), set = new Map([[value.key, value]]);
		let add = col.multi && old && !old.not && (old.match === "all" || (!old.match && old.set.size === 1));
		return this.set(window, key, { not: false, set: add ? new Map([...old.set, ...set]) : set, ...(add ? { match: "all" } : {}) });
	}

	/** After a change of the settings: drops filters on columns or values that are gone. */
	prune(before) {
		for (let window of this.windows.keys()) {
			for (let [key, filter] of this.active(window)) {
				if (!key.startsWith("pc:")) continue;
				let find = list => list.find(c => "pc:" + c.id === key), old = find(before), now = find(this.pc.config);
				let names = c => new Set(c.values.map(v => v.name.toLowerCase()));
				let gone = !now || !old || now.kind !== old.kind || now.prefix !== old.prefix
					|| [...filter.set.keys()].some(k => names(old).has(k) && !names(now).has(k));
				if (gone) this.active(window).delete(key);
			}
		}
	}

	/* ---------- what a column holds ---------- */

	fold(text) {
		return text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
	}

	column(key) {
		return key.startsWith("pc:") ? this.pc.config.find(c => "pc:" + c.id === key) : null;
	}

	kindOf(key) {
		if (key === "tags" || key === "hasAttachment" || this.column(key)?.kind === "tags") return "values";
		return FILTER_DATES.has(key) ? "date" : "text";
	}

	isMulti(key) {
		return key === "tags" || key === "hasAttachment" || !!this.column(key)?.multi;
	}

	nameOf(window, key) {
		if (key === "tags") return "Tags";
		let own = this.column(key);
		if (own) return own.name;
		let column = window.ZoteroPane.itemsView._getColumns().find(c => c.dataKey === key);
		return column ? window.require("components/virtualized-table").formatColumnName(column) : key;
	}

	/** The part of a date that is known: "2023", "2023-05" or "2023-05-10", in local time. */
	dateOf(item, key) {
		let local = d => (d ? [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n, i) => String(n).padStart(i ? 2 : 4, "0")).join("-") : "");
		if (key === "date" || key === "year") {
			let date = item.getField("date", true, true).slice(0, 10);
			if (!/^\d{4}/.test(date) || date.startsWith("0000")) return "";
			return key === "year" ? date.slice(0, 4) : date.replace(/-00.*$/, "");
		}
		if (key === "lastRead") {
			let seconds = item.getItemLastRead?.();
			return seconds ? local(new Date(seconds * 1000)) : "";
		}
		let value = item.getField(key);
		return value ? local(Zotero.Date.sqlToDate(value, !Zotero.Date.isSQLDate(value))) : "";
	}

	/** The words that "contains" looks at. */
	textOf(item, key) {
		if (key === "firstCreator" && item.isRegularItem()) {
			return item.getCreators().map(c => `${c.firstName} ${c.lastName}, ${c.firstName}`).join("; ");
		}
		return this.cellOf(item, key);
	}

	cellOf(item, key) {
		let text = "";
		try {
			let own = this.column(key);
			if (own) text = this.pc.textOf(item, own);
			else if (key === "title") text = item.getDisplayTitle().replace(/<\/?(i|b|sub|sup|span)\b[^>]*>/g, "");
			else if (key === "itemType") text = Zotero.ItemTypes.getLocalizedString(item.itemTypeID);
			else if (key === "numNotes") text = item.isRegularItem() ? item.numNotes() || "" : "";
			else if (key === "addedBy" || key === "lastModifiedBy") {
				let id = (key === "lastModifiedBy" && item.lastModifiedByUserID) || item.createdByUserID;
				text = id ? Zotero.Users.getName(id) : "";
			}
			else if (Zotero.ItemTreeManager.isCustomColumn(key)) text = Zotero.ItemTreeManager.getCustomCellData(item, key);
			else text = item.getField(key, false, true);
		}
		catch (e) {
			Zotero.logError(e);
		}
		// Zotero wraps names in invisible direction marks
		return String(text ?? "").replace(/[\u200e\u200f\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim();
	}

	filesOf(item) {
		let files = item.isAttachment() ? [item] : item.isRegularItem() ? Zotero.Items.get(item.getAttachments()) : [];
		return [...new Set(files.map(f => (f.isPDFAttachment() ? "PDF" : f.isEPUBAttachment() ? "EPUB" : f.isSnapshotAttachment() ? "Web snapshot"
			: f.attachmentLinkMode === Zotero.Attachments.LINK_MODE_LINKED_URL ? "Web link" : "Other file")))];
	}

	/** The values of a cell in the list of the filter. An empty cell has the value "". */
	valuesOf(item, key) {
		let own = this.column(key), values;
		if (own?.kind === "tags") {
			values = this.pc.valuesOf(item, own).map(v => ({ key: v.name.toLowerCase(), text: label(v.name), note: v.note, color: v.color, order: v.order }));
		}
		else {
			let texts = key === "tags" ? item.getTags().map(t => t.tag).filter(t => this.pc.getAuto("showTags") || !this.pc.isColumnTag(t))
				: key === "hasAttachment" ? this.filesOf(item)
				: this.kindOf(key) === "date" ? [this.dateOf(item, key).slice(0, 7)] : [this.cellOf(item, key)];
			values = texts.filter(Boolean).map(text => ({ key: text.toLowerCase(), text, order: 0 }));
		}
		return values.length ? values : [{ key: "", text: key === "hasAttachment" ? "(No files)" : "(Blanks)", order: Infinity }];
	}

	/** The papers that the other filters leave in the list, and the values they have in this column. */
	async found(window, key) {
		let rows = window.ZoteroPane.itemsView.collectionTreeRows, items = new Set();
		for (let row of rows) {
			for (let item of await this.allItems.call(row)) items.add(item.topLevelItem || item);
		}
		let values = new Map();
		for (let item of items) {
			if (!this.passes(window, item, key)) continue;
			for (let v of this.valuesOf(item, key)) {
				if (!values.has(v.key)) values.set(v.key, { ...v, count: 0 });
				values.get(v.key).count++;
			}
		}
		// Ticked values that no paper here has stay in the list, so that they are not lost
		for (let [k, v] of this.active(window).get(key)?.set || []) if (!values.has(k)) values.set(k, { ...v, count: 0 });
		let back = this.kindOf(key) === "date" ? -1 : 1;
		return [...values.values()].sort((a, b) => (a.key === "") - (b.key === "") || a.order - b.order
			|| back * a.text.localeCompare(b.text, undefined, { numeric: true, sensitivity: "base" }));
	}

	/* ---------- headers ---------- */

	keyOf(cell) {
		let name = cell?.querySelector(".label")?.className.replace(/^label /, "");
		if (!name) return null;
		for (let [id, key] of this.pc.keyOf) if (key === name) return "pc:" + id;
		return name;
	}

	cellFor(window, key) {
		return [...window.document.querySelectorAll("#zotero-items-tree .virtualized-table-header > .cell")].find(c => this.keyOf(c) === key);
	}

	/** Puts the arrows on the headers. Zotero draws the headers again now and then, so this runs after every change. */
	decorate(window) {
		let doc = window.document, on = this.usableIn(window), filters = this.active(window);
		for (let cell of doc.querySelectorAll("#zotero-items-tree .virtualized-table-header > .cell")) {
			let arrow = cell.querySelector(":scope > .paper-columns-filter"), key = this.keyOf(cell);
			if (!on || !key) {
				arrow?.remove();
				cell.removeAttribute("paper-columns-filtered");
				continue;
			}
			if (!arrow) {
				arrow = doc.createElementNS(HTML, "span");
				arrow.className = "paper-columns-filter";
				// The header would sort or move the column
				for (let type of ["mousedown", "mouseup", "dblclick"]) arrow.addEventListener(type, event => event.stopPropagation());
				arrow.addEventListener("click", (event) => {
					event.stopPropagation();
					if (event.button === 0) this.open(window, this.keyOf(cell)).catch(e => Zotero.logError(e));
				});
				cell.append(arrow);
			}
			cell.toggleAttribute("paper-columns-filtered", filters.has(key));
			let title = filters.has(key) ? `Filtered: ${this.describe(filters.get(key))}` : "Filter this column";
			if (arrow.title !== title) arrow.title = title;
		}
		this.pc.markButton(window);
	}

	/** A filter in words. */
	describe(f) {
		let names = [...f.set.values()].map(v => v.text), list = names.slice(0, 5).join(", ") + (names.length > 5 ? ` and ${names.length - 5} more` : "");
		return [f.contains && `contains “${f.contains}”`, f.excludes && `does not contain “${f.excludes}”`, f.from && `from ${f.from}`, f.to && `to ${f.to}`,
			names.length && (f.not ? `all but ${list}` : f.match === "none" ? `without ${list}` : f.match === "all" ? `all of ${list}` : list)].filter(Boolean).join("; ");
	}

	addToWindow(window) {
		let doc = window.document, root = doc.getElementById("zotero-items-tree"), pane = window.ZoteroPane;
		if (!root || this.windows.has(window)) return;
		let observer = new window.MutationObserver(() => {
			let header = root.querySelector(".virtualized-table-header");
			let cells = header?.querySelectorAll(":scope > .cell").length, arrows = header?.querySelectorAll(".paper-columns-filter").length;
			if (header && (cells !== arrows || !this.usableIn(window))) this.decorate(window);
		});
		observer.observe(root, { childList: true, subtree: true });

		// The menu that Zotero opens with a right-click on a header
		let clicked = null;
		let onContext = (event) => {
			clicked = this.keyOf(event.target.closest(".virtualized-table-header > .cell"));
		};
		let onPopup = (event) => {
			if (event.target.id === "zotero-column-picker" && clicked && this.usableIn(window)) this.fillHeaderMenu(window, event.target, clicked);
		};
		root.addEventListener("contextmenu", onContext, true);
		doc.addEventListener("popupshowing", onPopup, true);

		// A paper that Zotero is told to show ("Show in Library", a new item) must not stay hidden
		let original = pane.selectItems, self = this;
		let selectItems = async function (ids) {
			let filters = self.active(window);
			if (filters.size && ids?.length) {
				let items = (await Zotero.Items.getAsync(ids)).map(i => i.topLevelItem || i);
				let hiding = [...filters].filter(([key, f]) => !items.every(i => self.matches(i, key, f)));
				for (let [key] of hiding) filters.delete(key);
				if (hiding.length) await self.refresh(window);
			}
			return original.apply(this, arguments);
		};
		pane.selectItems = selectItems;

		this.windows.set(window, () => {
			observer.disconnect();
			root.removeEventListener("contextmenu", onContext, true);
			doc.removeEventListener("popupshowing", onPopup, true);
			if (pane.selectItems === selectItems) pane.selectItems = original;
			for (let arrow of root.querySelectorAll(".paper-columns-filter")) arrow.remove();
			for (let cell of root.querySelectorAll("[paper-columns-filtered]")) cell.removeAttribute("paper-columns-filtered");
		});
		this.decorate(window);
	}

	removeFromWindow(window) {
		this.windows.get(window)?.();
		this.windows.delete(window);
	}

	/** Takes every change back at once, and then lets the lists show all papers again. */
	async shutdown() {
		let filtered = [...this.windows.keys()].filter(w => this.active(w).size);
		this.states = new WeakMap();
		this.unpatch();
		for (let window of [...this.windows.keys()]) this.removeFromWindow(window);
		for (let window of filtered) await this.listAgain(window).catch(e => Zotero.logError(e));
	}

	fillHeaderMenu(window, popup, key) {
		let doc = window.document, name = this.nameOf(window, key), filters = this.active(window), nodes = [];
		let add = (text, run) => {
			let m = doc.createXULElement("menuitem");
			m.setAttribute("label", text);
			m.addEventListener("command", () => run().catch(e => Zotero.logError(e)));
			nodes.push(m);
		};
		add(`Filter “${name}”…`, () => this.open(window, key));
		if (filters.has(key)) add(`Clear Filter of “${name}”`, () => this.set(window, key, null));
		if (filters.size) add("Clear All Column Filters", () => this.clear(window));
		popup.prepend(...nodes, doc.createXULElement("menuseparator"));
	}

	/* ---------- the window of a filter ---------- */

	/** direction: 1 for A to Z, -1 for Z to A. */
	sort(window, key, direction) {
		let dataKey = key.startsWith("pc:") ? this.pc.keyOf.get(key.slice(3)) : key;
		let columns = window.ZoteroPane.itemsView.tree._columns, list = columns.getAsArray(), i = list.findIndex(c => c.dataKey === dataKey);
		if (i < 0) return;
		// Zotero turns the present direction round
		list[i].sortDirection = -direction;
		columns.toggleSort(i);
	}

	/** Reads "2023", "2023-5" or "2023/05/10", also in Arabic digits. Returns null if it is not a date. */
	readDate(text) {
		text = text.trim().replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, d => d.charCodeAt(0) - 0x6f0);
		if (!text) return "";
		let m = text.match(/^(\d{4})(?:[-/.](\d{1,2}))?(?:[-/.](\d{1,2}))?$/);
		if (!m || m[2] > 12 || m[2] === "0" || m[2] === "00" || m[3] > 31 || m[3] === "0" || m[3] === "00") return null;
		return m.slice(1).filter(Boolean).map((n, i) => n.padStart(i ? 2 : 4, "0")).join("-");
	}

	async open(window, key) {
		let { el, button, open } = dialogTools(window), doc = window.document;
		let kind = this.kindOf(key), name = this.nameOf(window, key), old = this.active(window).get(key);
		let all = await this.found(window, key);
		let not = old ? old.not : true, set = new Map(old?.set), draft = null; // `draft`: the ticks before a search
		let ticked = v => set.has(v.key) !== not;
		let field = (id, text, value, placeholder = "") => {
			let input = el("input", { type: "text", id: "pcf-" + id, value: value || "", placeholder });
			return { input, line: el("label", { className: "pcf-field" }, el("span", {}, text), input) };
		};
		let year = key === "year", hint = year ? "2020" : "2020 or 2020-05-31";
		let first = kind === "text" ? field("contains", "Contains", old?.contains) : kind === "date" ? field("from", "From", old?.from, hint) : null;
		let second = kind === "text" ? field("excludes", "Does not contain", old?.excludes) : kind === "date" ? field("to", "To", old?.to, hint) : null;
		let match = el("select", { id: "pcf-match" }, ...[["", "any ticked value"], ["all", "all ticked values"], ["none", "none of the ticked values"]]
			.map(([value, text]) => el("option", { value, textContent: text })));
		match.value = old?.match || "";

		let search = el("input", { type: "search", id: "pcf-search", placeholder: "Search the values" });
		search.setAttribute("aria-label", "Search the values");
		let every = el("input", { type: "checkbox", id: "pcf-all" }), everyText = el("span", {});
		let list = el("div", { className: "pcf-list" }), message = el("span", { className: "pce-message" });
		message.setAttribute("role", "status");
		let shown = () => {
			let words = this.fold(search.value.trim());
			return words ? all.filter(v => this.fold(v.text + " " + (v.note || "")).includes(words)) : all;
		};
		let check = () => {
			let values = shown(), n = values.filter(ticked).length;
			every.checked = n > 0 && n === values.length;
			every.indeterminate = n > 0 && n < values.length;
			ok.disabled = !(not || set.size);
			message.textContent = "";
		};
		let draw = () => {
			let values = shown();
			everyText.textContent = search.value.trim() ? "Select all results" : "Select all";
			list.replaceChildren(...values.slice(0, FILTER_SHOWN).map((v) => {
				let box = el("input", { type: "checkbox", checked: ticked(v) });
				box.addEventListener("change", () => {
					if (box.checked === not) set.delete(v.key);
					else set.set(v.key, v);
					check();
				});
				let line = el("label", { title: v.text + (v.note ? ` — ${v.note}` : "") }, box);
				if (v.color) {
					let dot = el("span", { className: "pcf-dot" });
					dot.style.background = v.color;
					line.append(dot);
				}
				line.append(el("span", { className: "pcf-name" }, v.text, ...(v.note ? [el("small", {}, v.note)] : [])), el("small", { className: "pcf-count" }, String(v.count)));
				return line;
			}));
			if (values.length > FILTER_SHOWN) list.append(el("small", {}, `${values.length - FILTER_SHOWN} more. Use the search box to find them.`));
			if (!values.length) list.append(el("small", {}, all.length ? "No value matches the search." : "No papers here."));
			check();
		};
		search.addEventListener("input", () => {
			if (search.value.trim()) {
				// As in Excel: the results of the search are ticked, and nothing else
				draft ||= { not, set };
				not = false;
				set = new Map(shown().map(v => [v.key, v]));
			}
			else if (draft) {
				({ not, set } = draft);
				draft = null;
			}
			draw();
		});
		every.addEventListener("change", () => {
			let on = every.checked;
			if (draft || match.value) set = new Map(on ? shown().map(v => [v.key, v]) : []);
			else {
				not = on;
				set = new Map();
			}
			draw();
		});
		match.addEventListener("change", () => {
			// "All" and "none" make sense for chosen values only
			if (match.value && not) {
				set = new Map(set.size ? all.filter(ticked).map(v => [v.key, v]) : []);
				not = false;
				draw();
			}
		});

		let run = promise => promise.catch(e => Zotero.logError(e));
		let apply = () => {
			let filter = { not, set, match: this.isMulti(key) ? match.value : "" };
			if (kind === "text") Object.assign(filter, { contains: first.input.value.trim(), excludes: second.input.value.trim() });
			if (kind === "date") {
				let from = this.readDate(first.input.value), to = this.readDate(second.input.value);
				if (from === null || to === null) message.textContent = year ? "Write a year, such as 2020." : "Write a date as 2020, 2020-05 or 2020-05-31.";
				else if (from && to && from > to + "~") message.textContent = "“From” is later than “To”.";
				if (message.textContent) return;
				Object.assign(filter, year ? { from: from.slice(0, 4), to: to.slice(0, 4) } : { from, to });
			}
			let empty = not && !set.size && !["contains", "excludes", "from", "to"].some(k => filter[k]);
			dialog.close();
			run(this.set(window, key, empty ? null : filter));
		};
		let ok = button("OK", apply, { className: "pce-ok" });
		let sorts = (kind === "date" ? [["Oldest first", 1], ["Newest first", -1]] : [["Sort A to Z", 1], ["Sort Z to A", -1]]).map(([text, direction]) =>
			button(text, () => {
				dialog.close();
				this.sort(window, key, direction);
			}));
		let canSort = this.cellFor(window, key) && window.ZoteroPane.itemsView.isSortable;
		let clear = button("Clear filter", () => {
			dialog.close();
			run(this.set(window, key, null));
		}, { disabled: !old });

		let dialog = open("paper-columns-filter", `Filter: ${name}`,
			...(canSort ? [el("div", { className: "pcf-sort" }, ...sorts)] : []),
			...(first ? [first.line, second.line] : []),
			...(this.isMulti(key) ? [el("label", { className: "pcf-field" }, el("span", {}, "Papers with"), match)] : []),
			search, el("label", { className: "pcf-every" }, every, everyText), list,
			el("div", { className: "pce-bar" }, clear, message, button("Cancel", () => dialog.close()), ok));
		draw();
		// The height stays the same during a search
		list.style.height = Math.max(60, Math.min(list.scrollHeight, 230)) + "px";
		dialog.addEventListener("keydown", (event) => {
			if (event.key === "Enter" && event.target.localName === "input" && !ok.disabled) {
				event.preventDefault();
				apply();
			}
		});
		// A click beside the window closes it, like a menu
		dialog.addEventListener("mousedown", (event) => {
			let r = dialog.getBoundingClientRect();
			if (event.target === dialog && (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)) dialog.close();
		});
		let anchor = (this.cellFor(window, key) || doc.getElementById("paper-columns-button")).getBoundingClientRect(), size = dialog.getBoundingClientRect();
		dialog.style.left = Math.max(8, Math.min(anchor.left, window.innerWidth - size.width - 8)) + "px";
		dialog.style.top = Math.max(8, Math.min(anchor.bottom + 2, window.innerHeight - size.height - 8)) + "px";
		(kind === "text" ? first.input : search).focus();
		return dialog;
	}
};
