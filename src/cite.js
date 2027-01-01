/* The sources of a citation and their highlights, in the window that Word opens for Add/Edit Citation. Loaded by bootstrap.js. */

var PaperCite = class {
	constructor(pc) {
		this.pc = pc;
		this.windows = new Map(); // citation window -> how to undo what was added to it
		this.opened = { observe: window => window.addEventListener("load", () => this.addToWindow(window), { once: true }) };
		Services.obs.addObserver(this.opened, "domwindowopened");
		for (let window of Services.wm.getEnumerator("zotero:citation-dialog")) this.addToWindow(window);
	}

	shutdown() {
		Services.obs.removeObserver(this.opened, "domwindowopened");
		for (let { undo } of [...this.windows.values()]) undo();
	}

	/** Called when something in the library changes, e.g. a new highlight. */
	changed() {
		for (let { later } of this.windows.values()) later();
	}

	addToWindow(window) {
		let doc = window.document, bottom = doc.getElementById("bottom-area-wrapper"), io = window.IOManager;
		if (doc.documentElement.id !== "citation-dialog" || !bottom || !io?.updateBubbleInput || this.windows.has(window)) return;
		let { el } = dialogTools(window);
		let css = el("link", { id: "paper-columns-style", rel: "stylesheet", href: this.pc.rootURI + "style.css" });
		let open = this.pc.getOptions("citation", { open: true }).open;
		let toggle = el("button", { type: "button", className: "pcs-toggle", tabIndex: 0 });
		let list = el("div", { className: "pcs-list" });
		// Inside Zotero's bottom bar, because Zotero counts the height of that bar when it sizes the window
		let panel = el("div", { id: "paper-columns-sources", hidden: true }, toggle, list);
		panel.dataset.tabindex = "65";
		// Zotero takes Enter as "insert the citation" and has its own order for Tab
		panel.addEventListener("keydown", (event) => {
			if (event.key !== "Escape") event.stopPropagation();
		});
		doc.documentElement.append(css);
		bottom.prepend(panel);

		let gone = false, run = 0, height = 0, timer;
		let fit = () => {
			if (gone || !window.DIALOG_STATE?.loaded) return;
			let now = panel.getBoundingClientRect().height;
			if (now === height) return;
			// Zotero does not let the window grow beyond this height by itself
			window.lastSetWindowHeight += now - height;
			height = now;
			window.currentLayout?.resizeWindow();
		};
		let showOpen = () => {
			list.hidden = !open;
			toggle.setAttribute("aria-expanded", String(open));
		};
		toggle.addEventListener("click", () => {
			open = !open;
			this.pc.setOptions("citation", { open });
			showOpen();
			fit();
		});
		let draw = async () => {
			let mine = ++run;
			let citing = window.DIALOG_STATE.isCitingItems();
			let items = citing ? [...new Map(window.CitationDataManager.items.map(b => [b.id, b.item])).values()] : [];
			let found = await this.highlightsOf(items);
			// Another change may have come meanwhile, or the window may be closed
			if (gone || mine !== run) return;
			let count = items.reduce((n, item) => n + (found.get(item.id)?.length || 0), 0);
			toggle.textContent = `Cited sources: ${items.length} · Highlights: ${count}`;
			let top = list.scrollTop;
			list.replaceChildren(...items.map(item => this.source(window, item, found.get(item.id) || [])));
			panel.hidden = !items.length;
			showOpen();
			list.scrollTop = top;
			fit();
		};
		let update = () => draw().catch(e => Zotero.logError(e));
		let later = () => {
			window.clearTimeout(timer);
			timer = window.setTimeout(update, 200);
		};
		// Zotero calls this whenever the sources of the citation change
		let original = io.updateBubbleInput;
		let wrapped = function (...args) {
			let result = original.apply(this, args);
			if (!gone) later();
			return result;
		};
		io.updateBubbleInput = wrapped;
		let onUnload = () => undo();
		let undo = () => {
			gone = true;
			window.clearTimeout(timer);
			window.removeEventListener("unload", onUnload);
			this.windows.delete(window);
			if (io.updateBubbleInput === wrapped) io.updateBubbleInput = original;
			panel.remove();
			css.remove();
		};
		window.addEventListener("unload", onUnload);
		this.windows.set(window, { undo, later });
		later();
	}

	/** Map from item ID to the highlights of that paper. Sources that are only in the document have no ID. */
	async highlightsOf(items) {
		let own = items.filter(item => item.id && !item.cslItemID && item.isRegularItem());
		for (let item of own) await item.loadAllData();
		let all = await PaperExport.annotationsOf(own);
		for (let [id, list] of all) all.set(id, list.filter(a => a.annotationText || a.annotationComment));
		return all;
	}

	source(window, item, highlights) {
		let { el, button } = dialogTools(window);
		let linked = item.id && !item.cslItemID;
		let run = f => () => Promise.resolve(f()).catch(e => Zotero.logError(e));
		let get = Object.fromEntries(PaperExport.annotationColumns(["page", "text", "comment"]).map(c => [c.id, c.get]));
		let line = text => el("div", { className: "pcs-none" }, text);
		let plainTitle = item.getDisplayTitle().replace(/<\/?(?:i|b|sub|sup|sc)>/g, "");
		let head = el("div", { className: "pcs-head" },
			el("strong", { dir: "auto" }, plainTitle), el("span", {}, sourceOf(item)));
		if (linked) {
			head.append(button("Show in Zotero", run(() => Zotero.getActiveZoteroPane()?.selectItem(item.id))));
			let pdf = item.isRegularItem() && item.numPDFAttachments?.();
			if (pdf) {
				head.append(button("Open PDF", run(async () => {
					let file = await item.getBestAttachment();
					if (file) await Zotero.FileHandlers.open(file);
				})));
			}
		}
		let rows = highlights.map((a) => {
			let row = el("div", { className: "pcs-row" },
				button(a.annotationPageLabel ? `p. ${a.annotationPageLabel}` : "Open",
					run(() => Zotero.FileHandlers.open(a.parentItem, { location: { annotationID: a.key } })), { title: "Open this highlight in the PDF" }),
				el("div", {},
					...[["text", "pcs-text"], ["comment", "pcs-comment"]].filter(([id]) => get[id](a))
						.map(([id, className]) => el("div", { className, dir: "auto" }, get[id](a)))));
			row.style.setProperty("--pc", a.annotationColor || "#ffd400");
			return row;
		});
		if (!linked) rows = [line("This source is stored only in the document and is not linked to your library.")];
		else if (!rows.length) rows = [line("No highlights in this source.")];
		return el("section", {}, head, ...rows);
	}
};
