/* The research dashboard and the research question matrix. Loaded by bootstrap.js. */

var PaperInsight = {
	/** Papers behind both windows: those in the list now, or the whole library. */
	async library(window, pc) {
		let row = window.ZoteroPane.getCollectionTreeRows()[0];
		let items = await Zotero.Items.getAll(row?.ref?.libraryID ?? Zotero.Libraries.userLibraryID, true);
		return items.filter(i => i.isRegularItem() && !i.deleted && pc.usable(i));
	},

	percent: (n, total) => (total ? Math.round(1000 * n / total) / 10 : 0),

	/* ---------- dashboard ---------- */

	STATUS: { journalArticle: "Journal", conferencePaper: "Conference", bookSection: "Book or chapter", book: "Book or chapter", preprint: "Preprint" },
	STOP: new Set(("a an the and or of in on for to with by from at as is are be do does how what why when which who can its it this that their our we "
		+ "using use based via towards toward into between under over an not no new study approach case").split(" ")),

	/** What papers can be grouped by: each { id, name, values: [{ name, note, color }], of(item) -> names }. */
	facets(pc, items) {
		let list = pc.config.filter(c => c.kind === "tags").map((col) => {
			let { values } = PaperExport.counts(pc, items, col);
			return { id: col.id, name: col.name, multi: col.multi, of: item => pc.valuesOf(item, col).map(v => label(v.name)),
				values: values.map(v => ({ name: label(v.name), note: v.note, color: v.color })) };
		}).filter(f => f.values.length);
		let years = [...new Set(items.map(i => i.getField("year", false, true)).filter(Boolean))].sort();
		let first = years.length ? Math.max(+years[0], +years.at(-1) - 11) : 0, before = `Before ${first}`;
		let steps = years.length ? Array.from({ length: +years.at(-1) - first + 1 }, (_, i) => String(first + i)) : [];
		if (years.length && +years[0] < first) steps.unshift(before);
		list.push({ id: "_year", name: "Year", values: steps.map(name => ({ name })), of: (item) => {
			let y = item.getField("year", false, true);
			return !y ? [] : [+y < first ? before : y];
		} });
		let status = item => [this.STATUS[Zotero.ItemTypes.getName(item.itemTypeID)] || "Other"];
		list.push({ id: "_review", name: "Publication status", of: status,
			values: ["Journal", "Conference", "Book or chapter", "Preprint", "Other"].filter(n => items.some(i => status(i)[0] === n)).map(name => ({ name })) });
		return list;
	},

	/** Papers for each name that `of(item)` returns, most frequent first. */
	rank(items, of, { limit = 12, least = 1 } = {}) {
		let found = new Map();
		for (let item of items) {
			for (let name of new Set(of(item))) {
				if (!found.has(name)) found.set(name, []);
				found.get(name).push(item.id);
			}
		}
		let rows = [...found].map(([name, ids]) => ({ name, n: ids.length, ids })).filter(r => r.n >= least).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
		return { rows: rows.slice(0, limit), all: rows.length };
	},

	/** Journal, proceedings or repository, without the year or number of the edition. */
	venue(item) {
		let get = f => (Zotero.ItemFields.isValidForType(Zotero.ItemFields.getID(f), item.itemTypeID) ? item.getField(f) : "");
		return (item.getField("publicationTitle", false, true) || get("conferenceName") || get("repository"))
			.replace(/^Proceedings of (the )?/i, "").replace(/\b(19|20)\d\d\b|\b\d+(st|nd|rd|th)\b|'\d\d\b/gi, "").replace(/\(\s*\)/g, "").replace(/\s+([),.])/g, "$1").replace(/\s+/g, " ").replace(/^[\s,:-]+|[\s,:-]+$/g, "");
	},

	/** Two to four neighbouring words in a title, without common words. */
	phrases(item) {
		let result = [];
		for (let part of item.getDisplayTitle().replace(/<[^>]+>/g, "").toLowerCase().split(/[^\p{L}\p{N}\s'’-]+|\s[-–—]\s/u)) {
			let words = part.split(/\s+/).filter(Boolean);
			for (let i = 0; i < words.length; i++) {
				for (let n = 1; n <= 4 && i + n <= words.length; n++) {
					let last = words[i + n - 1];
					if (this.STOP.has(last) || /^\d+$/.test(last) || last.length < 2) break;
					if (n > 1) result.push(words.slice(i, i + n).join(" "));
				}
			}
		}
		return result;
	},

	/** Horizontal bars of the first page, and the names of the columns without values. */
	charts(pc, items) {
		let charts = [], empty = [], total = items.length;
		for (let col of pc.config.filter(c => c.kind === "tags")) {
			let { values, none } = PaperExport.counts(pc, items, col);
			if (!values.length) {
				empty.push(col.name);
				continue;
			}
			let rows = values.map(v => ({ name: label(v.name), note: v.note, n: v.n, color: v.color, tag: v.tag }));
			if (none) rows.push({ name: "Not set", n: none, color: GREY, ids: items.filter(i => !pc.valuesOf(i, col).length).map(i => i.id) });
			charts.push({ kind: "bars", id: col.id, title: col.name, note: col.multi ? "a paper can have several" : "", rows, total });
		}
		let facet = (id, title, note, missing) => {
			let f = this.facets(pc, items).find(x => x.id === id), { rows } = this.rank(items, f.of, { limit: Infinity });
			rows = f.values.map(v => rows.find(r => r.name === v.name)).filter(Boolean);
			let rest = items.filter(i => !f.of(i).length);
			if (rest.length) rows.push({ name: missing, n: rest.length, color: GREY, ids: rest.map(i => i.id) });
			charts.push({ kind: "bars", id, title, note, rows, total });
		};
		facet("_year", "Year of publication", "", "No year");
		facet("_review", "Publication status", "from the item type in Zotero; preprints are not peer-reviewed", "");
		return { charts, empty };
	},

	/** Papers whose record lacks something that a review needs. */
	gaps(pc, items) {
		let field = f => i => !i.getField(f, false, true);
		let checks = [["Year", field("year")], ["Authors", i => !i.numCreators()], ["Abstract", field("abstractNote")],
			["DOI", i => !i.getField("DOI", false, true) && !/^DOI:/im.test(i.getField("extra"))],
			["Journal, proceedings or repository", i => !this.venue(i)],
			["PDF or other file", i => !Zotero.Items.get(i.getAttachments()).some(a => a.isFileAttachment())],
			...pc.config.filter(c => c.kind === "tags" && items.some(i => pc.valuesOf(i, c).length)).map(c => [`Column “${c.name}”`, i => !pc.valuesOf(i, c).length])];
		let rows = checks.map(([name, missing]) => {
			let ids = items.filter(missing).map(i => i.id);
			return { name, n: ids.length, ids, color: "#c9772b" };
		});
		return { kind: "bars", id: "_missing", title: "Missing information", unit: "Missing", note: "click a line to select these papers in Zotero",
			rows: rows.filter(r => r.n), total: items.length };
	},

	async tiles(pc, items) {
		let tiles = [["Papers", items.length]];
		let reading = pc.config.find(c => c.id === "reading" && c.kind === "tags");
		if (reading) {
			let read = items.filter(i => pc.valuesOf(i, reading).some(v => /^read( again)?$/i.test(v.name))).length;
			tiles.push(["Read", read], ["Reading progress", this.percent(read, items.length) + "%", items.length ? read / items.length : 0]);
		}
		let scores = items.flatMap((i) => {
			let col = pc.config.find(c => c.id === "quality" && c.kind === "tags"), m = col && pc.valuesOf(i, col)[0]?.name.match(/^([\d.]+)\s*\/\s*([\d.]+)$/);
			return m ? [m.slice(1).map(Number)] : [];
		});
		// A mean makes sense only when every score has the same maximum
		if (scores.length && scores.every(s => s[1] === scores[0][1])) {
			tiles.push([`Mean quality (${scores.length} ${scores.length === 1 ? "paper" : "papers"})`, `${(scores.reduce((n, s) => n + s[0], 0) / scores.length).toFixed(2)} / ${scores[0][1]}`]);
		}
		let ids = new Set(items.map(i => i.id)), notes = 0;
		await Zotero.DB.queryAsync(`SELECT F.parentItemID AS id, COUNT(*) AS n FROM itemAnnotations A JOIN itemAttachments F ON A.parentItemID=F.itemID
			WHERE A.itemID NOT IN (SELECT itemID FROM deletedItems) AND F.itemID NOT IN (SELECT itemID FROM deletedItems) GROUP BY F.parentItemID`, [], { onRow: (row) => {
			if (ids.has(row.getResultByIndex(0))) notes += row.getResultByIndex(1);
		} });
		tiles.push(["Annotations", notes]);
		return tiles;
	},

	async showDashboard(window, pc) {
		let { el, button, radio, open } = dialogTools(window);
		let listed = pc.listedItems(window), all = await this.library(window, pc);
		let saved = pc.getOptions("dashboard", { row: "", col: "", split: "" });
		let body = el("div", { className: "pci-body" });
		let message = el("span", { className: "pce-message info" });
		message.setAttribute("role", "status");
		let whole = false, items = listed, page = "overview", turn = 0;

		let select = async (ids) => {
			dialog.close();
			await window.ZoteroPane.selectItems(ids, { inLibraryRoot: whole });
		};
		let run = task => () => Promise.resolve(task()).catch((e) => {
			Zotero.logError(e);
			message.textContent = "That did not work. If the file is open in another program, close it there first.";
		});
		let save = (figure, format) => run(async () => {
			let path = await pc.pickPath(window, { title: `Save “${figure.title}”`, format, name: figure.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") });
			if (!path) return;
			if (PaperCharts.FORMATS.some(f => f[0] === format)) await PaperCharts.saveImage(window, figure, path, format);
			else await PaperExport.write(path, format, pc, [PaperCharts.table(figure)], { colours: false, summary: false });
			message.textContent = "Saved.";
		});
		let head = figure => el("h3", {}, el("span", {}, figure.title, ...(figure.note ? [el("small", {}, figure.note)] : [])),
			el("span", { className: "pci-save" }, ...[["png", "PNG"], ["svg", "SVG"], ["xlsx", "Excel"]].map(([format, text]) => button(text, save(figure, format),
				{ title: `Save this chart as ${text}`, ariaLabel: `Save “${figure.title}” as ${text}` }))));

		let bars = (c) => {
			let most = Math.max(...c.rows.map(r => r.n));
			return el("section", { className: "pci-chart", id: "pci-chart-" + c.id }, head(c), ...c.rows.map((r) => {
				let bar = el("span", { className: "pci-bar" });
				bar.style.width = 100 * r.n / most + "%";
				if (r.color) bar.style.background = r.color;
				if (r.color === GREY && !r.tag) bar.classList.add("none");
				// Filtering works on the list, so it is offered only when the numbers are those of the list
				let click = r.ids ? () => select(r.ids) : !whole && r.tag ? () => {
					dialog.close();
					return pc.setFilter(window, new Set([...pc.currentFilter(window), r.tag]));
				} : null;
				let line = el(click ? "button" : "div", { className: "pci-row",
					title: `${r.name}: ${r.n} of ${c.total} papers (${this.percent(r.n, c.total)}%)${click ? `\nClick to ${r.ids ? "select" : "show only"} these papers` : ""}` },
				el("span", { className: "pci-name" }, r.name, ...(r.note ? [el("small", {}, r.note)] : [])),
				el("span", { className: "pci-track" }, bar), el("span", { className: "pci-n" }, String(r.n)),
				el("span", { className: "pci-percent" }, this.percent(r.n, c.total) + "%"));
				if (click) {
					line.type = "button";
					line.addEventListener("click", run(click));
				}
				return line;
			}));
		};
		let drawing = figure => el("section", { className: "pci-chart wide", id: "pci-chart-" + figure.id }, head(figure), el("div", { className: "pci-figure" }, PaperCharts.node(window, figure)));
		let chooser = (text, facets, value, change) => {
			let pick = el("select", {}, ...facets.map(f => el("option", { value: f.id }, f.name)));
			pick.value = value;
			pick.addEventListener("change", () => change(pick.value));
			return el("label", {}, text, pick);
		};
		let remember = (change) => {
			saved = { ...saved, ...change };
			pc.setOptions("dashboard", saved);
			draw();
		};
		let choose = (facets, wanted, ...ids) => [wanted, ...ids].map(id => facets.find(f => f.id === id)).find(Boolean) || facets[0];

		let pages = {
			overview: async () => {
				let { charts, empty } = this.charts(pc, items);
				let tile = ([name, value, part]) => {
					let bar = el("span", { className: "pci-bar" });
					bar.style.width = 100 * part + "%";
					return el("div", { className: "pci-tile" }, el("span", {}, name), el("strong", {}, String(value)),
						...(part === undefined ? [] : [el("span", { className: "pci-meter" }, bar)]));
				};
				return [el("div", { className: "pci-tiles" }, ...(await this.tiles(pc, items)).map(tile)), el("div", { className: "pci-charts" }, ...charts.map(bars)),
					...(empty.length ? [el("div", { className: "pce-hint" }, `No values yet: ${empty.join(", ")}.`)] : [])];
			},
			trends: () => {
				let facets = this.facets(pc, items), year = facets.find(f => f.id === "_year"), others = facets.filter(f => f !== year);
				if (!year.values.length) return [el("div", { className: "pce-hint" }, "These papers have no year.")];
				let by = choose(others, saved.split, "rq", "aspect", "type"), steps = year.values.map(v => v.name);
				let count = list => steps.map(s => list.filter(i => year.of(i)[0] === s).length);
				let months = new Map();
				for (let i of items) months.set(i.dateAdded.slice(0, 7), (months.get(i.dateAdded.slice(0, 7)) || 0) + 1);
				let end = [...months.keys()].sort().at(-1).split("-").map(Number);
				let last = Array.from({ length: 12 }, (_, k) => new Date(Date.UTC(end[0], end[1] - 12 + k, 1)).toISOString().slice(0, 7));
				return [el("div", { className: "pce-line pci-pick" }, chooser("Split by ", others, by.id, split => remember({ split }))),
					drawing({ kind: "multiples", id: "_trend", title: `Papers per year by ${by.name.toLowerCase()}`, steps,
						series: [{ name: "All papers", all: true, counts: count(items) }, ...by.values.map(v => ({ name: v.name + (v.note ? ` (${v.note})` : ""), color: v.color,
							counts: count(items.filter(i => by.of(i).includes(v.name))) }))] }),
					drawing({ kind: "multiples", id: "_added", title: "Papers added to Zotero per month", note: "the last twelve months with new papers", steps: last,
						series: [{ name: "Added", counts: last.map(m => months.get(m) || 0) }] })];
			},
			map: () => {
				let facets = this.facets(pc, items).filter(f => f.values.length);
				let row = choose(facets, saved.row, "rq", "aspect"), col = choose(facets.filter(f => f !== row), saved.col === row.id ? "" : saved.col, "_year", "type");
				if (!row || !col) return [el("div", { className: "pce-hint" }, "Two columns with values are needed.")];
				let at = row.values.map(r => col.values.map(c => items.filter(i => row.of(i).includes(r.name) && col.of(i).includes(c.name))));
				let holes = at.flat().filter(x => !x.length).length, outside = items.filter(i => !row.of(i).length || !col.of(i).length).length;
				let named = values => values.map(v => ({ name: v.name + (v.note ? ` (${v.note})` : "") }));
				let figure = { kind: "map", id: "_map", title: `${row.name} by ${col.name.toLowerCase()}`, rowName: row.name, colName: col.name,
					rows: named(row.values), cols: named(col.values), n: at.map(r => r.map(x => x.length)) };
				let section = drawing(figure), papers = el("div", { className: "pci-papers" });
				for (let cell of section.querySelectorAll("g[data-row]")) {
					let r = +cell.dataset.row, c = +cell.dataset.col, found = at[r][c];
					if (!found.length) continue;
					cell.setAttribute("tabindex", "0");
					cell.setAttribute("role", "button");
					let show = () => {
						papers.replaceChildren(el("h3", {}, el("span", {}, `${figure.rows[r].name} × ${figure.cols[c].name}`),
							button(`Select ${found.length === 1 ? "this paper" : `these ${found.length} papers`} in Zotero`, run(() => select(found.map(i => i.id))))),
						el("ul", {}, ...found.map(i => el("li", {}, i.getDisplayTitle(), el("small", {}, sourceOf(i))))));
						papers.scrollIntoView({ block: "nearest" });
					};
					cell.addEventListener("click", show);
					cell.addEventListener("keydown", (event) => {
						if (event.key === "Enter" || event.key === " ") {
							event.preventDefault();
							show();
						}
					});
				}
				return [el("div", { className: "pce-line pci-pick" }, chooser("Rows ", facets, row.id, id => remember({ row: id, ...(id === col.id ? { col: row.id } : {}) })),
					chooser("Columns ", facets.filter(f => f !== row), col.id, id => remember({ col: id }))),
				section, el("div", { className: "pce-hint" }, `${holes} of ${at.flat().length} places have no paper (dashed circles): possible research gaps.`
					+ (outside ? ` ${outside} papers without a value in one of the two are not shown.` : "") + " Click a bubble to see its papers."), papers];
			},
			sources: () => {
				let names = i => i.getCreators().filter(c => Zotero.CreatorTypes.getName(c.creatorTypeID) !== "editor").map(c => [c.firstName, c.lastName].filter(Boolean).join(" "));
				let rank = (id, title, unit, of, options) => {
					let { rows, all } = this.rank(items, of, options);
					return { kind: "bars", id, title, unit, rows, total: items.length, note: all > rows.length ? `the first ${rows.length} of ${all}` : "" };
				};
				let phrases = rank("_phrases", "Frequent phrases in titles", "Phrase", i => this.phrases(i), { least: 2, limit: Infinity });
				// "large language" says nothing beside "large language models"
				phrases.rows = phrases.rows.filter(r => !phrases.rows.some(x => x !== r && x.n >= 0.6 * r.n && ` ${x.name} `.includes(` ${r.name} `))).slice(0, 15);
				return [el("div", { className: "pci-charts" }, ...[
					rank("_venues", "Publication venues", "Venue", i => [this.venue(i)].filter(Boolean)),
					rank("_authors", "Authors with most papers", "Author", names, { least: 2 }),
					phrases,
				].filter(c => c.rows.length).map(bars))];
			},
			missing: () => {
				let c = this.gaps(pc, items);
				return c.rows.length ? [bars(c)] : [el("div", { className: "pce-hint" }, "Nothing is missing.")];
			},
		};
		let tabs = [["overview", "Overview"], ["trends", "Trends"], ["map", "Evidence map"], ["sources", "Sources"], ["missing", "Missing information"]].map(([id, text]) => {
			let tab = button(text, () => {
				page = id;
				draw();
			}, { className: "pci-tab" });
			tab.dataset.page = id;
			return tab;
		});
		let draw = async () => {
			let mine = ++turn;
			for (let tab of tabs) tab.setAttribute("aria-pressed", tab.dataset.page === page);
			message.textContent = "";
			let content;
			try {
				content = items.length ? await pages[page]() : [el("div", { className: "pce-hint" }, "There are no papers here.")];
			}
			catch (e) {
				Zotero.logError(e);
				content = [el("div", { className: "pce-hint" }, "This page could not be drawn.")];
			}
			if (mine === turn) body.replaceChildren(...content);
		};
		let dialog = open("paper-columns-dashboard", "Research dashboard",
			el("div", { className: "pce-line pci-scope" }, el("div", { className: "pci-tabs" }, ...tabs),
				radio("pci-scope", "list", `In the list (${listed.length})`, true), radio("pci-scope", "all", `Whole library (${all.length})`, false)),
			body, el("div", { className: "pce-bar" }, message, button("Close", () => dialog.close(), { className: "pce-ok" })));
		for (let input of dialog.querySelectorAll('[name="pci-scope"]')) {
			input.addEventListener("change", () => {
				whole = input.value === "all";
				items = whole ? all : listed;
				draw();
			});
		}
		await draw();
	},

	/* ---------- research question matrix ---------- */

	/** The matrix as a table for the export. */
	matrixTable(pc, items, col) {
		let has = (item, v) => pc.valuesOf(item, col).some(x => x.name.toLowerCase() === v.name.toLowerCase());
		let base = PaperExport.columns(pc).filter(c => ["_title", "_authors", "_year"].includes(c.id));
		let cols = [...base, ...col.values.map(v => ({ id: "v", name: label(v.name) + (v.note ? ` — ${v.note}` : ""), width: 16,
			get: item => (has(item, v) ? "✓" : ""), color: item => (has(item, v) ? v.color : "") }))];
		return { name: col.name, items, cols, total: ["Total", "", "", ...col.values.map(v => items.filter(i => has(i, v)).length)] };
	},

	showMatrix(window, pc) {
		let { el, button, open } = dialogTools(window);
		let items = pc.listedItems(window);
		let choices = pc.config.filter(c => c.kind === "tags" && c.multi && c.values.length);
		let pick = el("select", { ariaLabel: "Column" }, ...choices.map(c => el("option", { value: c.id }, c.name)));
		let format = el("select", { ariaLabel: "Format" }, ...PaperExport.FORMATS.map(([id, text]) => el("option", { value: id }, text)));
		let message = el("span", { className: "pce-message" });
		let table = el("table", { className: "pci-matrix" });
		let colNow = () => choices.find(c => c.id === pick.value);
		let draw = () => {
			let col = colNow();
			let totals = col.values.map(() => el("td"));
			let count = () => {
				col.values.forEach((v, i) => {
					totals[i].textContent = items.filter(item => pc.valuesOf(item, col).some(x => x.name.toLowerCase() === v.name.toLowerCase())).length;
				});
				let open = items.filter(i => !pc.valuesOf(i, col).length).length;
				message.textContent = open ? `${open} of ${items.length} papers are not linked yet.` : "Every paper is linked.";
			};
			let row = (item) => {
				let title = item.getDisplayTitle();
				let source = sourceOf(item);
				let cells = col.values.map((v) => {
					let cell = el("button", { type: "button", disabled: !item.isEditable() });
					cell.style.setProperty("--pc", v.color);
					cell.addEventListener("click", async () => {
						cell.disabled = true;
						try {
							await pc.apply([item], col, v.name);
						}
						catch (e) {
							Zotero.logError(e);
							message.textContent = "The change could not be saved.";
						}
						cell.disabled = false;
						cell.focus();
						mark();
						count();
					});
					return cell;
				});
				let mark = () => {
					let mine = pc.valuesOf(item, col).map(v => v.name.toLowerCase());
					col.values.forEach((v, i) => {
						let on = mine.includes(v.name.toLowerCase());
						cells[i].textContent = on ? "✓" : "—";
						cells[i].setAttribute("aria-pressed", on);
						cells[i].setAttribute("aria-label", `${label(v.name)}: ${title}`);
					});
				};
				mark();
				return el("tr", {}, el("th", { scope: "row", title }, el("span", {}, title), el("small", {}, source)), ...cells.map(c => el("td", {}, c)));
			};
			table.replaceChildren(
				el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Paper"), ...col.values.map((v) => {
					let head = el("th", { scope: "col" }, el("span", {}, label(v.name)), el("small", {}, v.note || ""));
					head.style.setProperty("--pc", v.color);
					return head;
				}))),
				el("tbody", {}, ...items.map(row)),
				el("tfoot", {}, el("tr", {}, el("th", { scope: "row" }, "Total"), ...totals)));
			count();
		};
		let start = choices.find(c => c.id === "rq") || choices[0];
		let save = async () => {
			let col = colNow(), type = format.value;
			let path = await pc.pickPath(window, { title: "Export the matrix", format: type, name: "matrix" });
			if (!path) return;
			try {
				await PaperExport.write(path, type, pc, [this.matrixTable(pc, items, col)], { colours: true, summary: false });
				message.textContent = "Saved.";
			}
			catch (e) {
				Zotero.logError(e);
				message.textContent = "The file could not be saved. If it is open in another program, close it there first.";
			}
		};
		let dialog = open("paper-columns-matrix", "Research question matrix",
			el("div", { className: "pce-line pci-scope" }, pick,
				el("span", { className: "pce-hint" }, "Click a cell to link the paper or to undo it."),
				button("Edit questions…", () => {
					dialog.close();
					Zotero.Utilities.Internal.openPreferences(pc.paneID);
				})),
			el("div", { className: "pci-scroll" }, table),
			el("div", { className: "pce-bar" }, message, format, button("Export…", save), button("Close", () => dialog.close(), { className: "pce-ok" })));
		message.classList.add("info");
		if (!start) {
			message.textContent = "No column takes several values per paper.";
			return;
		}
		pick.value = start.id;
		pick.addEventListener("change", draw);
		draw();
	},
};
