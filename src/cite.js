/* The sources of a citation and their highlights, in the window for Add/Edit Citation: which of them the sentence is
   based on, and whether a quotation is exact. Loaded by bootstrap.js. */

var PaperCite = class {
	constructor(pc) {
		this.pc = pc;
		this.wordApp = "[Runtime.InteropServices.Marshal]::GetActiveObject('Word.Application')";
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
		let box = el("textarea", { rows: 1, dir: "auto", spellcheck: false });
		let hint = "Paste or type it here to find the highlight it is based on";
		box.placeholder = hint;
		let quotes = el("div", { className: "pcs-quotes", role: "status" });
		let sentence = el("div", { className: "pcs-sentence" }, el("label", {}, "Your sentence", box), quotes);
		let citation = window.arguments[0].wrappedJSObject.citation, edited = window.arguments[0].wrappedJSObject;
		let state = { part: "", read: "", links: new Set(this.linksOf(citation.citationID)), all: new Set(), id: citation.citationID };
		// Inside Zotero's bottom bar, because Zotero counts the height of that bar when it sizes the window
		let panel = el("div", { id: "paper-columns-sources", hidden: true }, toggle, sentence, list);
		panel.dataset.tabindex = "65";
		// Zotero takes Enter as "insert the citation" and has its own order for Tab
		panel.addEventListener("keydown", (event) => {
			if (event.key !== "Escape") event.stopPropagation();
		});
		// Zotero moves the focus back to its own search field after a click elsewhere
		panel.addEventListener("mousedown", event => event.stopPropagation());
		doc.documentElement.append(css);
		bottom.prepend(panel);

		let gone = false, run = 0, height = 0, timer;
		let fit = async () => {
			if (gone || !window.DIALOG_STATE?.loaded) return;
			let now = panel.getBoundingClientRect().height;
			if (now === height) return;
			// Zotero does not let the window grow beyond this height by itself
			window.lastSetWindowHeight += now - height;
			height = now;
			let typing = doc.activeElement === box;
			await window.currentLayout?.resizeWindow();
			if (typing && !gone) box.focus();
		};
		let showOpen = () => {
			list.hidden = sentence.hidden = !open;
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
			let text = box.value.trim();
			box.rows = text.length > 90 ? 2 : 1;
			let place = text ? { sentence: text, part: text === state.read ? state.part : "" } : null;
			let checked = place ? await this.checkQuotes(text, items, found) : [];
			// Another change may have come meanwhile, or the window may be closed
			if (gone || mine !== run) return;
			let count = items.reduce((n, item) => n + (found.get(item.id)?.length || 0), 0);
			toggle.textContent = `Cited sources: ${items.length} · Highlights: ${count}`;
			let top = list.scrollTop;
			quotes.replaceChildren(...checked.map(q => el("div", { className: q.ok ? "pcs-ok" : "pcs-warn", dir: "auto" }, q.text)));
			let context = { place, state, redraw: later, save: () => this.saveLinks(state.id, state.links) };
			list.replaceChildren(...items.map(item => this.source(window, item, found.get(item.id) || [], context)));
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
		box.addEventListener("input", later);
		// Zotero gives the citation a new ID when it is inserted or changed
		edited.promise.then(async () => {
			if (!state.links.size || !citation.citationItems.length) return;
			for (let n = 0; n < 120 && (!citation.citationID || citation.citationID === state.id); n++) await Zotero.Promise.delay(500);
			if (citation.citationID) this.saveLinks(citation.citationID, state.links, state.id);
		}).catch(e => Zotero.logError(e));
		if (!citation.citationItems.length || state.id) {
			if (this.inWord()) box.placeholder = "Reading the sentence from Word…";
			this.readWord(citation.citationItems.length ? state.id : "").finally(() => {
				if (!gone) box.placeholder = hint;
			}).then((place) => {
				if (gone || !place || box.value) return;
				box.value = state.read = place.sentence;
				state.part = place.part;
				later();
			}).catch(e => Zotero.logError(e));
		}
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
			if (!this.windows.size) this.texts = null;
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

	/* ---------- links between a citation and highlights ---------- */

	/** Kept in Zotero's settings: citation ID -> { keys: highlights, next: the ID that replaced it }. */
	links() {
		return this.pc.getOptions("citationLinks", {});
	}

	keyOf(annotation) {
		return `${annotation.libraryID}/${annotation.key}`;
	}

	linksOf(id) {
		return (id && this.links()[id]?.keys) || [];
	}

	saveLinks(id, keys, old) {
		if (!id) return; // a new citation has no ID until it is inserted
		let all = this.links();
		if (keys.size) all[id] = { keys: [...keys] };
		else delete all[id];
		// The old ID stays, because the document may be closed without saving
		if (old && old !== id && all[old]) all[old].next = id;
		this.pc.setOptions("citationLinks", all);
	}

	usedElsewhere(annotation, id) {
		let key = this.keyOf(annotation);
		return Object.entries(this.links()).some(([other, x]) => other !== id && !x.next && x.keys.includes(key));
	}

	/* ---------- the sentence in Word ---------- */

	inWord() {
		return Zotero.isWin && Zotero.Integration.currentSession?._app?.processorName === "Word";
	}

	/** Reads the sentence of the citation from Word for Windows, without changing anything there. Null if that is not possible. */
	async readWord(id) {
		if (!this.inWord() || id && !/^\w+$/.test(id)) return null;
		let script = `$id='${id}';for($n=0;$n -lt 6;$n++){try{$s=${this.wordApp}.Selection;$p=$s.Range.Paragraphs.Item(1).Range;`
			+ "$p.TextRetrievalMode.IncludeFieldCodes=$false;$at=$s.Start;"
			// The ID shows that this is the right document and the right place
			+ "if($id){$at=-1;foreach($f in $p.Fields){if($f.Code.Text.Contains($id)){$at=$f.Code.Start-1;break}};if($at -lt 0){exit 3}};"
			+ "$b=$p.Duplicate;$b.SetRange($p.Start,$at);$b.TextRetrievalMode.IncludeFieldCodes=$false;"
			+ "$o=@{text=[string]$p.Text;before=[string]$b.Text}|ConvertTo-Json -Compress;"
			+ "[Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($o)));exit 0}catch{Start-Sleep -Milliseconds 400}};exit 4";
		let { Subprocess } = ChromeUtils.importESModule("resource://gre/modules/Subprocess.sys.mjs");
		let process = await Subprocess.call({
			command: PathUtils.join(Services.env.get("SystemRoot"), "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
			arguments: ["-NoProfile", "-NonInteractive", "-Command", script],
		});
		let out = "", done = false;
		Zotero.Promise.delay(20000).then(() => !done && process.kill());
		for (let part; (part = await process.stdout.readString());) out += part;
		await process.wait();
		done = true;
		if (!out) return null;
		let bytes = Uint8Array.from(atob(out), c => c.charCodeAt(0));
		let { text, before } = JSON.parse(new TextDecoder().decode(bytes));
		// Word may add the codes of its fields: \x13 code \x14 result \x15
		let clean = (s) => {
			for (let old; old !== s;) [old, s] = [s, s.replace(/\x13[^\x13-\x15]*(?:\x14([^\x13-\x15]*))?\x15/g, "$1")];
			return s.replace(/\x13[^\x14]*\x14?/g, "").replace(/[\x00-\x1f]/g, " ");
		};
		let place = PaperMatch.sentenceAt(clean(text), clean(before).length);
		return place && { sentence: place.sentence.replace(/\s+/g, " "), part: place.part };
	}

	/* ---------- quotations ---------- */

	/** Looks for the quotations of the sentence, word for word, in the highlights and then in the text of the PDFs. */
	async checkQuotes(text, items, found) {
		let results = [];
		for (let quote of PaperMatch.quotations(text)) {
			let short = `“${quote.length > 60 ? quote.slice(0, 57) + "…" : quote}”`, where = null, unread = [];
			for (let item of items) {
				let mark = (found.get(item.id) || []).find(a => PaperMatch.contains(a.annotationText, quote));
				if (mark) where = sourceOf(item) + (mark.annotationPageLabel ? `, p. ${mark.annotationPageLabel}` : "");
				if (where) break;
			}
			for (let item of where ? [] : items) {
				let content = await this.textOf(item);
				if (!content) unread.push(sourceOf(item));
				else if (PaperMatch.contains(content, quote)) where = `the PDF of ${sourceOf(item)}`;
				if (where) break;
			}
			if (where) results.push({ ok: true, text: `✓ ${short} is word for word in ${where}.` });
			else if (unread.length === items.length) results.push({ ok: false, text: `${short} could not be checked: no readable PDF.` });
			else results.push({ ok: false, text: `${short} was not found word for word${unread.length ? ` (no readable PDF: ${unread.join("; ")})` : ""}. Check it against the source.` });
		}
		return results;
	}

	async textOf(item) {
		this.texts ||= new Map();
		if (!item.id || item.cslItemID || !item.isRegularItem()) return "";
		if (!this.texts.has(item.id)) {
			let all = "";
			for (let file of await Zotero.Items.getAsync(item.getAttachments())) {
				if (!file.isPDFAttachment()) continue;
				try {
					all += " " + (await file.attachmentText || "");
				}
				catch (e) {
					Zotero.logError(e);
				}
			}
			// Kept only while a citation window is open
			this.texts.set(item.id, all.trim());
		}
		return this.texts.get(item.id);
	}

	/* ---------- one source ---------- */

	source(window, item, highlights, { place, state, redraw, save }) {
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
		let texts = highlights.flatMap(a => [a.annotationText, a.annotationComment]);
		// The comment counts too: it may be in the language of the sentence
		let near = place ? [...new Set(PaperMatch.closest(place, texts).map(i => i >> 1))] : [];
		let rank = (a, i) => (state.links.has(this.keyOf(a)) ? 0 : near.includes(i) ? 1 + near.indexOf(i) : 1e6);
		let order = highlights.map((a, i) => [a, i]).sort((x, y) => rank(...x) - rank(...y));
		let rows = order.map(([a, i]) => {
			let key = this.keyOf(a), mine = state.links.has(key), page = a.annotationPageLabel;
			let notes = [
				mine && ["pcs-ok", "Linked to this citation"],
				!mine && near.includes(i) && ["pcs-near", "Closest to your sentence"],
				this.usedElsewhere(a, state.id) && ["", "Also linked to another citation"],
				PaperMatch.citesOthers(a.annotationText) && ["pcs-warn", "Cites other works: check the original source"],
			].filter(Boolean);
			let bubbles = window.CitationDataManager.getItems({ itemID: item.id });
			let bubble = bubbles.find(b => !b.locator) || bubbles[0];
			let cited = bubbles.some(b => b.locator === page && (!b.label || b.label === "page"));
			let row = el("div", { className: "pcs-row" },
				button(a.annotationPageLabel ? `p. ${a.annotationPageLabel}` : "Open",
					run(() => Zotero.FileHandlers.open(a.parentItem, { location: { annotationID: a.key } })), { title: "Open this highlight in the PDF" }),
				el("div", {},
					...notes.map(([className, text]) => el("span", { className: "pcs-note " + className }, text)),
					...[["text", "pcs-text"], ["comment", "pcs-comment"]].filter(([id]) => get[id](a))
						.map(([id, className]) => el("div", { className, dir: "auto" }, get[id](a)))),
				el("div", { className: "pcs-actions" },
					...(page ? [button(cited ? "Page cited" : "Cite page", () => {
						bubble.locator = page;
						bubble.label = "page";
						window.dialogNotPristine?.();
						window.IOManager.updateBubbleInput();
					}, { disabled: cited, title: `Add p. ${page} to the citation` })] : []),
					button(mine ? "Unlink" : "Link", () => {
						if (!state.links.delete(key)) state.links.add(key);
						save();
						redraw();
					}, { className: "pcs-link", title: mine ? "Forget this link" : "Remember that this citation is based on this highlight" })));
			row.classList.toggle("linked", mine);
			row.classList.toggle("main", mine || near.includes(i));
			row.style.setProperty("--pc", a.annotationColor || "#ffd400");
			return row;
		});
		if (!linked) rows = [line("This source is stored only in the document and is not linked to your library.")];
		else if (!rows.length) rows = [line("No highlights in this source.")];
		// What the sentence is based on comes first; the other highlights wait behind a button
		let main = rows.filter(row => row.classList.contains("main")), others = rows.slice(main.length);
		let none = !main.length && place && highlights.length ? [line("No highlight of this source is close to your sentence.")] : [];
		// Without a sentence there is nothing to put first, so every highlight is shown
		if (!(main.length || none.length) || others.length < 2) return el("section", {}, head, ...none, ...rows);
		let id = item.id, rest = el("div", { hidden: !state.all.has(id) }, ...others);
		let label = main.length ? `Show ${others.length} other highlights` : `Show all ${others.length} highlights`;
		let more = button("", () => {
			if (!state.all.delete(id)) state.all.add(id);
			redraw();
		}, { className: "pcs-more", textContent: rest.hidden ? label : main.length ? "Hide the other highlights" : "Hide the highlights" });
		more.setAttribute("aria-expanded", String(!rest.hidden));
		return el("section", {}, head, ...none, ...main, more, rest);
	}
};
