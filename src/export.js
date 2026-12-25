/* Export of the paper table to Excel, CSV and Word. Loaded by bootstrap.js, again each time the plugin is enabled (hence `var`). */

var xml = s => String(s)
	.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "")
	.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
var XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
var MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
var REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
var PKG = "http://schemas.openxmlformats.org/package/2006";

/** Mixes a colour with white, for a light cell background. */
function tint(hex, part = 0.25) {
	return [1, 3, 5].map(i => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * part)
		.toString(16).padStart(2, "0")).join("").toUpperCase();
}

var PaperExport = {
	FORMATS: [["xlsx", "Excel (.xlsx)"], ["csv", "CSV (.csv)"], ["docx", "Word (.docx)"]],

	/** Every column that can be exported; `width` is in characters. */
	columns(pc) {
		let field = f => item => String(item.getField(f, false, true) || "");
		return [
			{ id: "_title", name: "Title", width: 55, get: item => item.getDisplayTitle() },
			{ id: "_authors", name: "Authors", width: 32, get: item => item.getCreators()
				.map(c => [c.lastName, c.firstName].filter(Boolean).join(", ")).join("; ") },
			{ id: "_year", name: "Year", width: 8, get: field("year") },
			{ id: "_venue", name: "Published in", width: 32, get: field("publicationTitle") },
			{ id: "_doi", name: "DOI", width: 26, get: field("DOI") },
			{ id: "_itemType", name: "Item type", width: 17, get: item => Zotero.ItemTypes.getLocalizedString(item.itemTypeID) },
			...pc.config.map(c => ({ id: c.id, name: c.name, width: c.kind === "text" ? 45 : c.multi ? 32 : 18,
				get: item => pc.textOf(item, c), tags: c.kind === "tags" ? c : null,
				color: c.kind === "tags" ? item => pc.valuesOf(item, c)[0]?.color : null })),
			{ id: "_abstract", name: "Abstract", width: 80, off: true, get: field("abstractNote") },
			{ id: "_url", name: "URL", width: 35, off: true, get: field("url") },
		];
	},

	/** Columns of the annotation table; the rows are annotation items. */
	annotationColumns(parts) {
		let plain = s => String(s || "").replace(/<\/?(?:i|b|sub|sup)>/g, "").trim();
		let kinds = { image: "[Image]", ink: "[Drawing]" };
		let link = (a) => {
			let library = a.library.libraryType === "group" ? `groups/${a.library.groupID}` : "library";
			return `zotero://open-pdf/${library}/items/${a.parentItem.key}?annotation=${a.key}`;
		};
		return [
			{ id: "paper", name: "Paper", width: 40, get: a => a.topLevelItem.getDisplayTitle() },
			{ id: "source", name: "Authors, year", width: 20, get: a => sourceOf(a.topLevelItem) },
			{ id: "page", name: "Page", width: 9, get: a => a.annotationPageLabel || "Open", link },
			{ id: "text", name: "Highlighted text", width: 70, get: a => plain(a.annotationText) || kinds[a.annotationType] || "",
				color: a => a.annotationColor },
			{ id: "comment", name: "Comment", width: 60, get: a => plain(a.annotationComment) },
			{ id: "tags", name: "Tags", width: 18, get: a => a.getTags().map(t => t.tag).join("; ") },
		].filter(c => ["paper", "source"].includes(c.id) || parts.includes(c.id));
	},

	/** Loads the annotations of the papers. Returns a Map from item ID to its annotations, in reading order. */
	async annotationsOf(items) {
		let map = new Map();
		for (let item of items) {
			let files = (await Zotero.Items.getAsync(item.getAttachments())).filter(a => a.isFileAttachment());
			await Zotero.Items.loadDataTypes(files, ["childItems"]);
			let all = [];
			for (let file of files) {
				let list = file.getAnnotations();
				await Zotero.Items.loadDataTypes(list, ["annotation", "annotationDeferred", "tags"]);
				all.push(...list.sort((a, b) => (a.annotationSortIndex > b.annotationSortIndex ? 1 : -1)));
			}
			if (all.length) map.set(item.id, all);
		}
		return map;
	},

	/** The annotations of one paper as text, for the single table of a CSV file. */
	annotationText(list, parts) {
		let cols = Object.fromEntries(this.annotationColumns(parts).map(c => [c.id, c.get]));
		return list.map((a) => {
			let get = id => cols[id]?.(a) || "";
			return [get("page") && `[p. ${get("page")}]`, get("text") && `“${get("text")}”`, get("comment") && `— ${get("comment")}`,
				get("tags") && `(${get("tags")})`].filter(Boolean).join(" ");
		}).join("\n");
	},

	/** Colour and number of papers for each value of a tag column. */
	counts(pc, items, col) {
		let found = new Map(), none = 0;
		for (let item of items) {
			let values = pc.valuesOf(item, col);
			if (!values.length) none++;
			for (let v of values) {
				let f = found.get(v.name) || { ...v, n: 0 };
				f.n++;
				found.set(v.name, f);
			}
		}
		return { values: [...found.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)), none };
	},

	csv({ items, cols, total }) {
		// A leading = + - @ would make a spreadsheet run the cell as a formula
		let cell = v => '"' + String(v).replace(/^(?=[=+\-@\t\r])/, "'").replace(/"/g, '""') + '"';
		return "\uFEFF" + [cols.map(c => c.name), ...items.map(i => cols.map(c => c.get(i))), ...(total ? [total] : [])]
			.map(r => r.map(cell).join(",")).join("\r\n") + "\r\n";
	},

	/** `tables` is a list of { name, items, cols }. Returns the parts of an .xlsx file as [path, text]. */
	xlsx(pc, tables, { colours = true, summary = true } = {}) {
		let ref = (r, c) => {
			let s = "";
			for (c++; c; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s;
			return s + r;
		};
		// Styles: 0 plain, 1 header, 2 wrapped text, 3 link, 4... one per colour
		let fills = [];
		let styleOf = (color) => {
			let c = tint(color), i = fills.indexOf(c);
			return 4 + (i < 0 ? fills.push(c) - 1 : i);
		};
		let text = (r, c, v, s) => (v === "" ? `<c r="${ref(r, c)}" s="${s}"/>`
			: `<c r="${ref(r, c)}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(String(v).slice(0, 32000))}</t></is></c>`);
		let number = (r, c, v, s) => `<c r="${ref(r, c)}" s="${s}"><v>${v}</v></c>`;
		let sheets = tables.map(({ name, items, cols, total }) => {
			name = name.replace(/[[\]:*?/\\']/g, " ").slice(0, 31);
			let links = [];
			let rows = [`<row r="1" ht="22" customHeight="1">${cols.map((c, j) => text(1, j, c.name, 1)).join("")}</row>`];
			items.forEach((item, i) => {
				let r = i + 2;
				rows.push(`<row r="${r}">` + cols.map((c, j) => {
					let v = c.get(item);
					if (c.id === "_year" && /^\d{4}$/.test(v)) return number(r, j, v, 2);
					let url = c.link ? c.link(item)
						: c.id === "_doi" && /^10\.\d+\//.test(v) ? "https://doi.org/" + encodeURI(v).replace(/#/g, "%23")
							: c.id === "_url" && /^https?:\/\/\S+$/i.test(v) ? v : "";
					if (url && url.length < 2000) {
						links.push([ref(r, j), url]);
						return text(r, j, v, 3);
					}
					let color = colours && c.color?.(item);
					if (typeof v === "number") return number(r, j, v, 2);
					return text(r, j, v, /^#[0-9a-f]{6}$/i.test(color) ? styleOf(color) : 2);
				}).join("") + "</row>");
			});
			let last = ref(items.length + 1, cols.length - 1);
			if (total) rows.push(`<row r="${items.length + 2}">${total.map((v, j) => (typeof v === "number" ? number : text)(items.length + 2, j, v, 1)).join("")}</row>`);
			let side = ["_title", "paper"].includes(cols[0].id);
			let sheet = `${XML}<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`
				+ `<sheetViews><sheetView workbookViewId="0"><pane ${side ? 'xSplit="1" ' : ""}ySplit="1" topLeftCell="${side ? "B2" : "A2"}" activePane="${side ? "bottomRight" : "bottomLeft"}" state="frozen"/></sheetView></sheetViews>`
				+ `<cols>${cols.map((c, j) => `<col min="${j + 1}" max="${j + 1}" width="${c.width}" customWidth="1"/>`).join("")}</cols>`
				+ `<sheetData>${rows.join("")}</sheetData><autoFilter ref="A1:${last}"/>`
				+ (links.length ? `<hyperlinks>${links.map(([c], i) => `<hyperlink ref="${c}" r:id="rId${i + 1}"/>`).join("")}</hyperlinks>` : "")
				+ `<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup orientation="landscape" fitToHeight="0"/></worksheet>`;
			return { name, sheet, links, range: "$A$1:" + last.replace(/([A-Z]+)(\d+)/, "$$$1$$$2") };
		});
		let papers = tables.find(t => t.cols.some(c => c.tags));
		if (summary && papers) {
			let { items } = papers;
			let out = [], r = 1;
			let row = cells => out.push(`<row r="${r}">${cells}</row>`) && r++;
			row(text(r, 0, "Papers", 1) + number(r, 1, items.length, 1));
			for (let c of papers.cols.filter(col => col.tags)) {
				let { values, none } = this.counts(pc, items, c.tags);
				if (!values.length) continue;
				r++;
				row(text(r, 0, c.name, 1) + text(r, 1, "Papers", 1));
				for (let v of values) row(text(r, 0, v.name.charAt(0).toUpperCase() + v.name.slice(1), colours ? styleOf(v.color) : 2) + number(r, 1, v.n, 2));
				if (none) row(text(r, 0, "Not set", 2) + number(r, 1, none, 2));
			}
			sheets.push({ name: "Summary", links: [], sheet: `${XML}<worksheet xmlns="${MAIN}"><cols><col min="1" max="1" width="32" customWidth="1"/><col min="2" max="2" width="10" customWidth="1"/></cols><sheetData>${out.join("")}</sheetData></worksheet>` });
		}
		let border = '<border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFD9D9D9"/></bottom><diagonal/></border>';
		let xf = (font, fill) => `<xf numFmtId="0" fontId="${font}" fillId="${fill}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>`;
		let solid = c => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`;
		let styles = `${XML}<styleSheet xmlns="${MAIN}"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Calibri"/></font></fonts>`
			+ `<fills count="${fills.length + 3}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${solid("E7EAF0")}${fills.map(solid).join("")}</fills>`
			+ `<borders count="2">${border}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>`
			+ `<cellXfs count="${fills.length + 4}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${xf(1, 2)}${xf(0, 0)}${xf(2, 0)}${fills.map((f, i) => xf(0, i + 3)).join("")}</cellXfs>`
			+ `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
		let type = "application/vnd.openxmlformats-officedocument.spreadsheetml.";
		let parts = [
			["[Content_Types].xml", `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}styles+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}worksheet+xml"/>`).join("")}</Types>`],
			["_rels/.rels", `${XML}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
			["xl/workbook.xml", `${XML}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${sheets.map(({ name }, i) => `<sheet name="${xml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets><definedNames>${sheets.map((s, i) => (s.range ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xml(s.name)}'!${s.range}</definedName>` : "")).join("")}${sheets.map((s, i) => (s.range ? `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${xml(s.name)}'!$1:$1</definedName>` : "")).join("")}</definedNames></workbook>`],
			["xl/_rels/workbook.xml.rels", `${XML}<Relationships xmlns="${PKG}/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
			["xl/styles.xml", styles],
			...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, s.sheet]),
			...sheets.map((s, i) => [`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, s.links.length
				&& `${XML}<Relationships xmlns="${PKG}/relationships">${s.links.map(([, url], n) => `<Relationship Id="rId${n + 1}" Type="${REL}/hyperlink" Target="${xml(url)}" TargetMode="External"/>`).join("")}</Relationships>`]),
		];
		return parts.filter(p => p[1]);
	},

	/** Returns the parts of a .docx file with one table per list, on landscape A4 pages. */
	docx(pc, tables, { colours = true } = {}) {
		let total = 15398;
		let para = (v, size, bold) => String(v).split("\n").map(line => `<w:p><w:pPr><w:spacing w:before="20" w:after="20"/></w:pPr>`
			+ (line.trim() ? `<w:r><w:rPr>${bold ? "<w:b/>" : ""}<w:sz w:val="${size}"/></w:rPr><w:t xml:space="preserve">${xml(line.trim())}</w:t></w:r>` : "") + "</w:p>").join("");
		let line = ["top", "left", "bottom", "right", "insideH", "insideV"].map(b => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`).join("");
		let body = tables.map(({ name, items, cols, total: totals }) => {
			let sum = cols.reduce((n, c) => n + c.width, 0);
			let widths = cols.map(c => Math.floor(total * c.width / sum));
			let size = cols.length > 10 ? 14 : cols.length > 6 ? 16 : 18;
			let cell = (v, w, fill, bold) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ""}</w:tcPr>${para(v, size, bold)}</w:tc>`;
			let head = `<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>${cols.map((c, j) => cell(c.name, widths[j], "E7EAF0", true)).join("")}</w:tr>`;
			let rows = items.map(item => `<w:tr>${cols.map((c, j) => {
				let color = colours && c.color?.(item);
				return cell(c.get(item), widths[j], /^#[0-9a-f]{6}$/i.test(color) ? tint(color) : "");
			}).join("")}</w:tr>`).join("");
			if (totals) rows += `<w:tr>${totals.map((v, j) => cell(v, widths[j], "E7EAF0", true)).join("")}</w:tr>`;
			return `${para(`${name} (${items.length})`, 28, true)}<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/><w:tblBorders>${line}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="70" w:type="dxa"/><w:right w:w="70" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map(w => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${head}${rows}</w:tbl><w:p/>`;
		}).join("");
		return [
			["[Content_Types].xml", `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`],
			["_rels/.rels", `${XML}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`],
			["word/document.xml", `${XML}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="400" w:footer="400" w:gutter="0"/></w:sectPr></w:body></w:document>`],
		];
	},

	/** Writes next to the target first, so that a failed export never damages an older file. */
	async write(path, format, pc, tables, options) {
		let temp = path + ".tmp";
		try {
			if (format === "csv") {
				await IOUtils.writeUTF8(temp, this.csv(tables[0]));
			}
			else {
				let zip = Cc["@mozilla.org/zipwriter;1"].createInstance(Ci.nsIZipWriter);
				zip.open(Zotero.File.pathToFile(temp), 0x02 | 0x08 | 0x20); // write, create, truncate
				try {
					for (let [name, text] of this[format](pc, tables, options)) {
						let stream = Cc["@mozilla.org/io/string-input-stream;1"].createInstance(Ci.nsIStringInputStream);
						stream.setByteStringData(unescape(encodeURIComponent(text)));
						zip.addEntryStream(name, Date.now() * 1000, Ci.nsIZipWriter.COMPRESSION_DEFAULT, stream, false);
					}
				}
				finally {
					zip.close();
				}
			}
			await IOUtils.move(temp, path);
		}
		finally {
			await IOUtils.remove(temp, { ignoreAbsent: true });
		}
	},

	/** Asks for the options. Returns null if the user cancels. */
	ask(window, pc, selected, listed, picked, annotations) {
		let { el, button, radio, check, group, open } = dialogTools(window);
		let saved = pc.getOptions("export", { format: "xlsx", columns: null, colours: true, summary: true, open: false,
			annotations: "none", parts: ["page", "text", "comment", "tags"] });
		let useSelected = selected.length > 1 || (picked.length > 0 && selected.length > 0);
		let all = this.columns(pc);
		let boxes = all.map((c) => {
			let box = check("", c.name, saved.columns ? saved.columns.includes(c.id) : !c.off);
			box.firstChild.value = c.id;
			return box;
		});
		let setAll = on => boxes.forEach(b => { b.firstChild.checked = on; });
		let colours = check("pce-colours", "Colour the cells as in Zotero", saved.colours);
		let summary = check("pce-summary", "Add a sheet with the number of papers per value", saved.summary);
		let openAfter = check("pce-open", "Open the file when it is ready", saved.open);
		let parts = [["page", "Page"], ["text", "Highlighted text"], ["comment", "Comment"], ["tags", "Tags"]].map(([id, text]) => {
			let box = check("", text, saved.parts.includes(id));
			box.firstChild.value = id;
			return box;
		});
		let mode = picked.length ? "picked" : saved.annotations;
		let fromPapers = radio("pce-annotations", "papers", "", mode === "papers");
		let partLine = el("div", { className: "pce-line pce-sub" }, el("span", {}, "Include:"), ...parts);
		let tagLine = el("div", { className: "pce-line pce-sub" });
		let value = name => dialog.querySelector(`[name="${name}"]:checked`).value;
		let papers = () => (value("pce-items") === "selected" ? selected : listed);
		let ofPapers = () => papers().flatMap(i => annotations.get(i.id) || []);
		let off = new Set(); // tags that the user has unticked; "" stands for annotations without a tag
		let chosenAnnotations = () => (value("pce-annotations") === "none" ? [] : value("pce-annotations") === "picked" ? picked
			: ofPapers().filter(a => (a.getTags().length ? a.getTags().some(t => !off.has(t.tag)) : !off.has(""))));
		let message = el("span", { className: "pce-message" });
		let ok = button("Export…", null, { className: "pce-ok" });
		let cancel = button("Cancel", () => dialog.close());
		let dialog = open("paper-columns-export", "Export papers",
			group("Format", "pce-line", ...this.FORMATS.map(([id, text]) => radio("pce-format", id, text, saved.format === id))),
			group("Papers", "pce-line",
				radio("pce-items", "list", `All in the list (${listed.length})`, !useSelected),
				radio("pce-items", "selected", `Selected (${selected.length})`, useSelected, !selected.length)),
			group("Columns", "pce-columns", ...boxes),
			el("div", { className: "pce-line pce-small" },
				button("All", () => setAll(true)), button("None", () => setAll(false))),
			group("Annotations", "pce-stack",
				el("div", { className: "pce-line" }, radio("pce-annotations", "none", "None", mode === "none"), fromPapers,
					radio("pce-annotations", "picked", `Only the ones selected in the list (${picked.length})`, mode === "picked", !picked.length)),
				partLine, tagLine),
			group("Options", "pce-stack", colours, summary, openAfter),
			el("div", { className: "pce-bar" }, message, cancel, ok));
		let format = () => value("pce-format");
		let update = () => {
			let counts = new Map(), all = ofPapers();
			for (let a of all) {
				let names = a.getTags().map(t => t.tag);
				for (let n of names.length ? names : [""]) counts.set(n, (counts.get(n) || 0) + 1);
			}
			fromPapers.lastChild.data = `From these papers (${all.length})`;
			partLine.hidden = value("pce-annotations") === "none";
			tagLine.hidden = value("pce-annotations") !== "papers" || !counts.size;
			tagLine.replaceChildren(el("span", {}, "With tag:"), ...[...counts].sort((a, b) => !a[0] - !b[0] || a[0].localeCompare(b[0])).map(([name, n]) => {
				let box = check("", `${name || "No tag"} (${n})`, !off.has(name));
				box.firstChild.className = "pce-tag";
				box.firstChild.addEventListener("change", (event) => {
					if (event.target.checked) off.delete(name);
					else off.add(name);
				});
				return box;
			}));
			colours.firstChild.disabled = format() === "csv";
			summary.firstChild.disabled = format() !== "xlsx";
		};
		dialog.addEventListener("change", (event) => {
			// Redrawing the tags while one is being ticked would take the keyboard focus away
			if (!event.target.classList.contains("pce-tag")) update();
		});
		update();
		return new Promise((resolve) => {
			let result = null;
			ok.addEventListener("click", () => {
				let ids = boxes.map(b => b.firstChild).filter(b => b.checked).map(b => b.value);
				let annotated = chosenAnnotations(), chosenParts = parts.map(b => b.firstChild).filter(b => b.checked).map(b => b.value);
				if (!ids.length && !annotated.length) {
					message.textContent = "Choose at least one column.";
					return;
				}
				if (value("pce-annotations") !== "none" && (!annotated.length || !chosenParts.length)) {
					message.textContent = annotated.length ? "Choose what to include from the annotations." : "No annotation matches this choice.";
					return;
				}
				let options = { format: format(), columns: ids, colours: colours.firstChild.checked,
					summary: summary.firstChild.checked, open: openAfter.firstChild.checked,
					parts: chosenParts, annotations: value("pce-annotations") === "none" ? "none" : "papers" };
				pc.setOptions("export", options);
				result = { ...options, items: papers(), annotated };
				dialog.close();
			});
			dialog.addEventListener("close", () => resolve(result));
		});
	},

	/** The tables of the file: the papers, and the annotations if there are any. */
	tables(pc, { format, columns, items, annotated, parts }) {
		let cols = this.columns(pc).filter(c => columns.includes(c.id));
		let papers = { name: "Papers", items, cols }, notes = { name: "Annotations", items: annotated, cols: this.annotationColumns(parts) };
		if (!annotated.length) return [papers];
		if (!cols.length) return [notes];
		if (format !== "csv") return [papers, notes];
		// A CSV file holds one table, so the annotations get a column in it
		let own = new Map();
		for (let a of annotated) own.set(a.topLevelItem.id, [...own.get(a.topLevelItem.id) || [], a]);
		cols.push({ id: "annotations", name: "Annotations", get: item => this.annotationText(own.get(item.id) || [], parts) });
		return [papers];
	},

	async run(window, pc, selected, listed, picked) {
		let annotations = await this.annotationsOf([...new Set([...listed, ...selected])]);
		let choice = await this.ask(window, pc, selected, listed, picked, annotations);
		if (!choice) return;
		let { format, items } = choice;
		let path = await pc.pickPath(window, { title: `Export ${items.length} papers`, format, name: "papers" });
		if (!path) return;
		try {
			await this.write(path, format, pc, this.tables(pc, choice), choice);
		}
		catch (e) {
			Zotero.logError(e);
			Services.prompt.alert(window, "Paper Columns", "The file could not be saved. If it is open in another program, close it there and try again.");
			return;
		}
		if (choice.open) Zotero.launchFile(path);
	},
};
