/* Backup of the library and its files to a folder of the user's choice. Loaded by bootstrap.js. */

var PaperBackup = {
	// The ZIP writer has no ZIP64 support
	ZIP_BYTES: 3.9e9,
	ZIP_FILES: 60000,
	README: "How to restore.txt",
	ABOUT: "About this backup.txt",
	UNFILED: "Unfiled",
	ZOTERO_RDF: "14763d24-8ba0-45df-8f52-b8d1108e7ac9",

	/** Folder of a Google Drive app on this computer, or null. */
	async googleDrive() {
		let places = [];
		if (Zotero.isWin) {
			for (let letter of "DEFGHIJKLMNOPQRSTUVWXYZ") {
				let root = letter + ":\\";
				if (!await IOUtils.exists(root + ".shortcut-targets-by-id").catch(() => false)) continue;
				// "My Drive" has another name in some languages
				let names = (await IOUtils.getChildren(root)).filter(p => !/^[.$]/.test(PathUtils.filename(p)));
				places.push(...names.filter(p => /My Drive$/.test(p)), ...names.filter(p => !/(My Drive|Shared drives)$/.test(p)));
			}
		}
		let home = Services.dirsvc.get("Home", Ci.nsIFile).path;
		places.push(PathUtils.join(home, "My Drive"), PathUtils.join(home, "Google Drive"));
		for (let p of places) {
			if ((await IOUtils.stat(p).catch(() => null))?.type === "directory") return p;
		}
		return null;
	},

	async walk(folder, rel, out, skip = () => false) {
		for (let path of await IOUtils.getChildren(folder)) {
			let name = PathUtils.filename(path);
			if (skip(name)) continue;
			let info = await IOUtils.stat(path).catch(() => null);
			if (!info) out.missing.push(path);
			else if (info.type === "directory") await this.walk(path, `${rel}/${name}`, out);
			else out.files.push({ path, name: `${rel}/${name}`, size: info.size });
		}
	},

	/** What each part of the backup holds: { stored, linked, other }, each { files, missing, bytes }. */
	async plan() {
		let data = Zotero.DataDirectory.dir;
		let part = () => ({ files: [], missing: [] });
		let stored = part(), linked = part(), other = part();
		let storage = PathUtils.join(data, "storage");
		if (await IOUtils.exists(storage)) await this.walk(storage, "Zotero/storage", stored);
		// The database gets a safe copy of its own; the search index, cache and logs are made again by Zotero
		let skip = name => /^(storage|cache|tmp|logs|zotero\.sqlite.*|fulltext\.sqlite.*)$/i.test(name) || /-(wal|shm|journal)$|\.(tmp|lock)$/i.test(name);
		await this.walk(data, "Zotero", other, skip);
		let ids = await Zotero.DB.columnQueryAsync("SELECT itemID FROM itemAttachments WHERE linkMode=? AND itemID NOT IN (SELECT itemID FROM deletedItems)",
			[Zotero.Attachments.LINK_MODE_LINKED_FILE]);
		let seen = new Set();
		for (let item of await Zotero.Items.getAsync(ids)) {
			let path = await item.getFilePathAsync();
			if (!path) {
				linked.missing.push(item.getFilePath() || item.attachmentPath);
				continue;
			}
			if (seen.has(path.toLowerCase())) continue;
			seen.add(path.toLowerCase());
			let name = "Linked files/" + path.replace(/^([a-z]):/i, "$1").split(/[\\/]+/).filter(Boolean).join("/");
			linked.files.push({ path, name, size: (await IOUtils.stat(path)).size });
		}
		for (let p of [stored, linked, other]) p.bytes = p.files.reduce((n, f) => n + f.size, 0);
		return { stored, linked, other };
	},

	/** A name that Windows, macOS and Linux all accept. */
	safeName(name) {
		name = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, "-").trim().replace(/[. ]+$/, "") || "_";
		return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? "_" + name : name;
	},

	/**
	 * The files of all papers, each in the folders (collections) that its paper has in Zotero.
	 * Returns { items, files, missing, bytes, folders, foldersOf }; a file is { path, dir, file, size, pdf }.
	 */
	async papersPlan(libraryID) {
		let all = (await Zotero.Items.getAll(libraryID, true, false)).filter(i => i.isRegularItem() || i.isAttachment());
		await Zotero.Items.loadDataTypes(all);
		let collections = Zotero.Collections.getByLibrary(libraryID, true).filter(c => !c.deleted);
		let byID = new Map(collections.map(c => [c.id, c])), dirs = new Map(), used = new Set();
		let dirOf = (c) => {
			if (dirs.has(c.id)) return dirs.get(c.id);
			let parent = byID.get(c.parentID), base = (parent ? dirOf(parent) + "/" : "") + this.safeName(c.name), dir = base;
			for (let n = 2; used.has(dir.toLowerCase()); n++) dir = `${base} (${n})`;
			used.add(dir.toLowerCase());
			dirs.set(c.id, dir);
			return dir;
		};
		if (!collections.some(c => !c.parentID && c.name === this.UNFILED)) used.add(this.UNFILED.toLowerCase());
		collections.forEach(dirOf);
		let foldersOf = new Map(), files = [], missing = [];
		for (let item of all) {
			let own = item.getCollections().filter(id => dirs.has(id)).map(id => dirs.get(id));
			if (!own.length) own = [this.UNFILED];
			foldersOf.set(item.id, own);
			for (let a of item.isAttachment() ? [item] : await Zotero.Items.getAsync(item.getAttachments())) {
				if (!a.isFileAttachment()) continue;
				let path = await a.getFilePathAsync(), info = path && await IOUtils.stat(path).catch(() => null);
				if (!info) {
					missing.push(`${item.getDisplayTitle()} — ${a.attachmentFilename || a.getDisplayTitle()}`);
					continue;
				}
				let name = PathUtils.filename(path), list = [{ path, file: name, size: info.size, pdf: a.isPDFAttachment() ? a.id : 0 }], sub = "";
				if (a.isStoredFileAttachment() && /html/.test(a.attachmentContentType)) {
					// An older web page can need the pictures and styles beside it
					let rest = { files: [], missing: [] };
					await this.walk(PathUtils.parent(path), "", rest, n => n.startsWith(".") || n === name);
					if (rest.files.length) sub = "/" + this.safeName(name.replace(/\.[^.]+$/, "")).slice(0, 60).trim();
					list.push(...rest.files.map(f => ({ path: f.path, file: f.name.slice(1), size: f.size, pdf: 0 })));
				}
				for (let dir of own) files.push(...list.map(f => ({ ...f, dir: dir + sub, whole: !!sub })));
			}
		}
		return { items: all.filter(i => i.isRegularItem()), files, missing, folders: [...dirs.values()], foldersOf, libraryID,
			bytes: files.reduce((n, f) => n + f.size, 0) };
	},

	/** Gives every file its name in the backup: no doubles, and short enough for Windows. */
	arrange(files, room) {
		let used = new Map(), out = [];
		for (let f of files) {
			if (f.whole) {
				out.push({ ...f, name: `${f.dir}/${f.file}` });
				continue;
			}
			let [, stem, ext] = /^(.*?)(\.[^.]{1,10})?$/s.exec(this.safeName(f.file));
			ext ||= "";
			stem = stem.slice(0, Math.max(20, room - f.dir.length - ext.length - 6)).replace(/[\uD800-\uDBFF]$/, "").trimEnd();
			let name = `${f.dir}/${stem}${ext}`, twice = false;
			for (let n = 2; used.has(name.toLowerCase()); n++) {
				// The same file can be attached twice
				if (used.get(name.toLowerCase()) === f.path) {
					twice = true;
					break;
				}
				name = `${f.dir}/${stem} (${n})${ext}`;
			}
			if (twice) continue;
			used.set(name.toLowerCase(), f.path);
			out.push({ ...f, name });
		}
		return out;
	},

	/** The library as a Zotero RDF file, with collections, notes and tags, for File > Import. */
	async writeRDF(libraryID, path) {
		await Zotero.Schema.schemaUpdatePromise; // a new Zotero is still installing its translators
		let translation = new Zotero.Translate.Export();
		translation.setLibraryID(libraryID);
		translation.setTranslator(this.ZOTERO_RDF);
		translation.setDisplayOptions({ exportNotes: true, exportFileData: false });
		await translation.translate();
		if (!translation.string) throw new Error("The list for Zotero is empty.");
		await IOUtils.writeUTF8(path, translation.string);
	},

	/** Prepares the backup of the papers in `temp`. Returns the files to copy and the names of the folders. */
	async preparePapers(pc, plan, { temp, room, marks, step, missing, plain }) {
		let files = this.arrange(plan.files, room), ready = [], done = new Map();
		let notes = await PaperExport.annotationsOf(plan.items);
		for (let i = 0; i < files.length; i++) {
			let f = files[i];
			if (i % 5 === 0) await step("Preparing", i, files.length);
			try {
				if (marks && f.pdf && !done.has(f.pdf)) {
					let a = await Zotero.Items.getAsync(f.pdf), copy = null;
					await Zotero.Items.loadDataTypes([a], ["childItems"]);
					if (a.getAnnotations().some(x => !x.annotationIsExternal)) {
						copy = PathUtils.join(temp, f.pdf + ".pdf");
						try {
							await Zotero.PDFWorker.export(f.pdf, copy, true);
							if (!(await IOUtils.stat(copy)).size) throw new Error("Empty PDF");
						}
						catch (e) {
							Zotero.logError(e);
							plain.push(f.name);
							copy = null;
						}
					}
					done.set(f.pdf, copy);
				}
				let path = done.get(f.pdf) || f.path;
				await IOUtils.read(path, { maxBytes: 1 });
				ready.push({ path, name: f.name });
			}
			catch (e) {
				Zotero.logError(e);
				missing.push(f.name);
			}
		}
		await step("Writing the list of papers", files.length, files.length);
		let list = PathUtils.join(temp, "papers.xlsx"), rdf = PathUtils.join(temp, "papers.rdf");
		let cols = PaperExport.columns(pc);
		cols.splice(1, 0, { id: "_folders", name: "Folders", width: 36, get: i => plan.foldersOf.get(i.id).join("; ") });
		let tables = [{ name: "Papers", items: plan.items, cols }], annotated = [...notes.values()].flat();
		if (annotated.length) tables.push({ name: "Annotations", items: annotated, cols: PaperExport.annotationColumns(["page", "text", "comment", "tags"]) });
		await PaperExport.write(list, "xlsx", pc, tables, {});
		ready.push({ path: list, name: "Papers.xlsx" });
		try {
			await this.writeRDF(plan.libraryID, rdf);
			ready.push({ path: rdf, name: "Papers.rdf" });
		}
		catch (e) {
			// The files matter more than this list
			Zotero.logError(e);
			missing.push("Papers.rdf");
		}
		return ready;
	},

	about(missing, plain, marks) {
		return ["Papers and files of a Zotero library, saved on " + new Date().toLocaleString(), "",
			"The folders are the collections in Zotero. A paper that is in two collections is in both folders.",
			`"${this.UNFILED}" holds the files of papers that are in no collection.`, "",
			"Papers.xlsx  all papers, also those without a file, and all highlights and comments",
			"Papers.rdf   the same papers with their collections, notes and tags; in Zotero: File > Import",
			...(marks ? ["", "Highlights and comments made in Zotero are written into the PDFs of this backup."] : []),
			...(plain.length ? ["", `PDFs that could only be copied without them (${plain.length}):`, ...plain] : []),
			...(missing.length ? ["", `Files that were not found or could not be copied (${missing.length}):`, ...missing] : [])].join("\r\n") + "\r\n";
	},

	/** A consistent copy of the open database, checked before it is used. */
	async snapshot(path) {
		for (let tries = 5; ; tries--) {
			try {
				await Zotero.DB.queryAsync(`VACUUM INTO '${path.replace(/'/g, "''")}'`);
				break;
			}
			catch (e) {
				// Zotero is in the middle of saving something
				if (!tries || !/transaction|locked|busy/i.test(e.message)) throw e;
				await IOUtils.remove(path, { ignoreAbsent: true });
				await Zotero.Promise.delay(500);
			}
		}
		let { Sqlite } = ChromeUtils.importESModule("resource://gre/modules/Sqlite.sys.mjs");
		let db = await Sqlite.openConnection({ path, readOnly: true });
		try {
			let state = (await db.execute("PRAGMA quick_check(1)"))[0].getResultByIndex(0);
			let count = (await db.execute("SELECT COUNT(*) FROM items"))[0].getResultByIndex(0);
			if (state !== "ok" || !count) throw new Error("The copy of the database is damaged: " + state);
		}
		finally {
			await db.close();
		}
	},

	async copyDatabase(from, to) {
		let { Sqlite } = ChromeUtils.importESModule("resource://gre/modules/Sqlite.sys.mjs");
		let db = await Sqlite.openConnection({ path: from, readOnly: true });
		try {
			await db.backup(to);
		}
		finally {
			await db.close();
		}
	},

	readme(missing) {
		return ["Backup of a Zotero library, made on " + new Date().toLocaleString(), "",
			"To restore it on this or another computer:",
			"1. Install Zotero, open it, and go to Edit > Settings > Advanced > Files and Folders > Show Data Directory.",
			"2. Close Zotero. Keep a copy of what is in that folder.",
			"3. Copy everything in the \"Zotero\" folder of this backup into that folder, and open Zotero.",
			"", "\"Linked files\" holds the files that were kept outside Zotero. The first folder is the drive letter;",
			"put them back in the same place so that Zotero finds them.",
			"", "Files that Zotero had not downloaded to this computer are not in the backup.",
			...(missing.length ? ["", `Not copied (${missing.length}):`, ...missing] : [])].join("\r\n") + "\r\n";
	},

	async addToZip(writer, files) {
		for (let f of files) {
			let packed = /\.(pdf|zip|xpi|png|jpe?g|gif|webp|mp[34]|docx|xlsx|pptx|epub|gz|7z)$/i.test(f.name);
			writer.addEntryFile(f.name, packed ? Ci.nsIZipWriter.COMPRESSION_NONE : Ci.nsIZipWriter.COMPRESSION_DEFAULT,
				Zotero.File.pathToFile(f.path), true);
		}
		await new Promise((resolve, reject) => writer.processQueue({
			QueryInterface: ChromeUtils.generateQI(["nsIRequestObserver"]),
			onStartRequest() {},
			onStopRequest(request, status) {
				if (Components.isSuccessCode(status)) resolve();
				else reject(new Error("The ZIP file could not be written: 0x" + status.toString(16)));
			},
		}, null));
	},

	/** Reads every file of the ZIP again and compares its checksum. */
	async testZip(path, count, step) {
		let reader = Cc["@mozilla.org/libjar/zip-reader;1"].createInstance(Ci.nsIZipReader);
		reader.open(Zotero.File.pathToFile(path));
		try {
			// The reader also lists the folders
			let names = [...reader.findEntries(null)].filter(n => !n.endsWith("/"));
			if (names.length !== count) throw new Error("The ZIP file is not complete.");
			for (let i = 0; i < names.length; i++) {
				reader.test(names[i]);
				if (i % 10 === 0) await step("Checking", i, names.length);
			}
		}
		finally {
			reader.close();
		}
	},

	/**
	 * `step(text, done, total)` shows the progress and throws to stop the backup.
	 * Returns { path, files, bytes, missing }.
	 */
	async run({ folder, format, parts, step, papers, marks, pc }) {
		if (papers) parts = [papers];
		let files = parts.flatMap(p => p.files), missing = parts.flatMap(p => p.missing), plain = [];
		let README = papers ? this.ABOUT : this.README, text = () => (papers ? this.about(missing, plain, marks) : this.readme(missing));
		let inside = PathUtils.normalize(folder).toLowerCase() + "\\";
		if (inside.replace(/\//g, "\\").startsWith(Zotero.DataDirectory.dir.toLowerCase().replace(/\//g, "\\") + "\\")) {
			throw notice("Choose a folder outside the Zotero data folder.");
		}
		await IOUtils.makeDirectory(folder, { createAncestors: true, ignoreExisting: true });
		let bytes = files.reduce((n, f) => n + f.size, 0);
		if (format === "zip" && (bytes > this.ZIP_BYTES || files.length > this.ZIP_FILES)) {
			throw notice("This is too much for one ZIP file. Choose \"Folder\" instead.");
		}
		let d = new Date(), two = n => String(n).padStart(2, "0");
		let name = `Zotero ${papers ? "papers" : "backup"} ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`;
		let temp = await IOUtils.createUniqueDirectory(PathUtils.tempDir, "paper-columns-backup");
		let need = bytes * 1.05 + 5e7;
		for (let place of format === "zip" || (papers && marks) ? [folder, temp] : [folder]) {
			if (Zotero.File.pathToFile(place).diskSpaceAvailable < need) {
				await IOUtils.remove(temp, { recursive: true });
				throw notice(`There is not enough free space in ${place === temp ? "the temporary folder of this computer" : "that folder"}.`);
			}
		}
		let made = null; // unfinished result in the user's folder, removed if anything goes wrong
		try {
			let main = null, ready;
			if (papers) {
				ready = await this.preparePapers(pc, papers, { temp, marks, step, missing, plain, room: 245 - folder.length - name.length });
			}
			else {
				await step("Copying the database", 0, files.length);
				main = PathUtils.join(temp, "zotero.sqlite");
				await this.snapshot(main);
				ready = [{ path: main, name: "Zotero/zotero.sqlite" }];
				for (let f of files) {
					try {
						if (/^Zotero\/[^/]+\.sqlite$/i.test(f.name)) {
							// Another plugin may be writing to its database right now
							let copy = PathUtils.join(temp, "other-" + PathUtils.filename(f.path));
							await this.copyDatabase(f.path, copy);
							ready.push({ path: copy, name: f.name });
						}
						else {
							await IOUtils.read(f.path, { maxBytes: 1 });
							ready.push(f);
						}
					}
					catch (e) {
						Zotero.logError(e);
						missing.push(f.path);
					}
				}
			}
			let readme = PathUtils.join(temp, README);
			let path = PathUtils.join(folder, name + (format === "zip" ? ".zip" : ""));
			if (format === "zip") {
				await IOUtils.writeUTF8(readme, text());
				ready.push({ path: readme, name: README });
				let zip = PathUtils.join(temp, "backup.zip");
				let writer = Cc["@mozilla.org/zipwriter;1"].createInstance(Ci.nsIZipWriter);
				writer.open(Zotero.File.pathToFile(zip), 0x04 | 0x08 | 0x20); // read and write, create, truncate
				try {
					// Also the folders without a file
					for (let dir of papers?.folders || []) writer.addEntryDirectory(dir + "/", Date.now() * 1000, false);
					for (let i = 0; i < ready.length; i += 20) {
						await step("Copying", i, ready.length);
						await this.addToZip(writer, ready.slice(i, i + 20));
					}
				}
				finally {
					writer.close();
				}
				await this.testZip(zip, ready.length, step);
				await step("Saving in the chosen folder", ready.length, ready.length);
				made = path + ".part";
				await IOUtils.copy(zip, made);
				if ((await IOUtils.stat(made)).size !== (await IOUtils.stat(zip)).size) throw new Error("The copy in the chosen folder is not complete.");
				await IOUtils.move(made, path);
			}
			else {
				made = path;
				await IOUtils.makeDirectory(path);
				for (let dir of papers?.folders || []) await IOUtils.makeDirectory(PathUtils.join(path, ...dir.split("/")), { createAncestors: true, ignoreExisting: true });
				let copied = [];
				for (let i = 0; i < ready.length; i++) {
					if (i % 5 === 0) await step("Copying", i, ready.length);
					let f = ready[i], target = PathUtils.join(path, ...f.name.split("/"));
					try {
						await IOUtils.makeDirectory(PathUtils.parent(target), { createAncestors: true, ignoreExisting: true });
						await IOUtils.copy(f.path, target);
						if ((await IOUtils.stat(target)).size !== (await IOUtils.stat(f.path)).size) throw new Error("Not complete: " + target);
						copied.push(f);
					}
					catch (e) {
						if (f.path === main) throw e;
						Zotero.logError(e);
						missing.push(papers ? f.name : f.path);
					}
				}
				ready = copied;
				await IOUtils.writeUTF8(PathUtils.join(path, README), text());
			}
			made = null;
			return { path, files: ready.length, missing };
		}
		finally {
			if (made) await IOUtils.remove(made, { recursive: true, ignoreAbsent: true }).catch(e => Zotero.logError(e));
			await IOUtils.remove(temp, { recursive: true, ignoreAbsent: true }).catch(e => Zotero.logError(e));
		}
	},

	async show(window, pc) {
		let { el, button, radio, check, group, open } = dialogTools(window);
		let saved = pc.getOptions("backup", { folder: "", format: "folder", off: [], last: "" });
		// Settings of an older version know only the backup of everything
		if (!saved.what) Object.assign(saved, { what: "papers", format: "folder", marks: true });
		let folder = saved.folder, drive = await this.googleDrive().catch(() => null);
		let plan = null, papers = null, running = false, stopped = false;
		let names = {
			stored: "PDFs and other files stored in Zotero",
			linked: "Files linked from outside Zotero",
			other: "Other files in the Zotero folder (citation styles, data of other plugins)",
		};
		let boxes = Object.fromEntries(Object.entries(names).map(([id, text]) => [id, check("pcb-" + id, text, !saved.off.includes(id))]));
		let library = check("pcb-library", "Papers, notes, tags and annotations", true);
		library.firstChild.disabled = true;
		let marks = check("pcb-marks", "Write my highlights and comments into the copied PDFs", saved.marks);
		let count = el("div", { className: "pce-hint" });
		let ofPapers = el("div", { className: "pce-stack pce-sub" }, count, marks);
		let ofAll = el("div", { className: "pce-stack pce-sub" }, library, ...Object.values(boxes));
		let what = () => dialog.querySelector('[name="pcb-what"]:checked').value;
		let where = el("div", { className: "pce-path" });
		let last = el("div", { className: "pce-hint" }, saved.last ? `Last backup: ${new Date(saved.last).toLocaleString()}` : "No backup made yet with this plugin.");
		let hint = el("div", { className: "pce-hint" });
		let bar = el("progress", { max: 1, value: 0, hidden: true });
		let message = el("span", { className: "pce-message" });
		message.setAttribute("role", "status");
		let say = (text, error) => {
			message.textContent = text;
			message.classList.toggle("info", !error);
		};
		let update = () => {
			where.textContent = folder || "No folder chosen yet";
			hint.textContent = drive && folder.startsWith(drive) ? "Google Drive uploads the backup by itself afterwards." : "";
			ofPapers.hidden = what() !== "papers";
			ofAll.hidden = !ofPapers.hidden;
			start.disabled = running || !(what() === "papers" ? papers : plan) || !folder;
		};
		let choose = button("Choose folder…", async () => {
			let path = await pc.pickPath(window, { title: "Folder for the backup", folder: true, start: folder });
			if (path) folder = path;
			update();
		});
		let useDrive = button("Google Drive", () => {
			folder = PathUtils.join(drive, "Zotero backups");
			update();
		}, { hidden: !drive });
		let start = button("Back up", async () => {
			running = true;
			stopped = false;
			let parts = Object.keys(names).filter(id => boxes[id].firstChild.checked);
			let format = dialog.querySelector('[name="pcb-format"]:checked').value;
			let inputs = [...dialog.querySelectorAll("input:not(#pcb-library)"), choose, useDrive];
			for (let i of inputs) i.disabled = true;
			bar.hidden = false;
			update();
			try {
				let kind = what(), write = marks.firstChild.checked;
				let result = await this.run({ folder, format, pc, marks: write, papers: kind === "papers" ? papers : null, parts: parts.map(id => plan?.[id]).filter(Boolean), step: async (text, done, total) => {
					if (stopped) throw notice("The backup was stopped. Nothing was saved.");
					bar.value = total ? done / total : 0;
					say(total > done && done ? `${text}: ${done} of ${total}` : text + "…");
					await new Promise(resolve => window.setTimeout(resolve, 0));
				} });
				pc.setOptions("backup", { what: kind, marks: write, folder, format, off: Object.keys(names).filter(id => !parts.includes(id)), last: new Date().toISOString() });
				let missing = result.missing.length;
				last.textContent = `Last backup: ${new Date().toLocaleString()}`;
				say(`Backup finished: ${result.files} files.` + (missing ? ` ${missing} could not be copied: see "${kind === "papers" ? this.ABOUT : this.README}" in it.` : ""));
				start.replaceWith(button("Show in folder", () => Zotero.File.reveal(result.path), { className: "pce-ok" }));
				cancel.textContent = "Close";
				cancel.disabled = false;
			}
			catch (e) {
				if (!e.expected) Zotero.logError(e);
				say(e.message, true);
				for (let i of inputs) i.disabled = false;
				plan = papers = null; // files may have changed or been removed since the list was made
				load().then(update).catch(err => Zotero.logError(err));
			}
			finally {
				running = false;
				bar.hidden = true;
				cancel.disabled = false;
				update();
			}
		}, { className: "pce-ok", disabled: true });
		let leave = () => {
			if (!running) {
				dialog.close();
				return;
			}
			stopped = true;
			cancel.disabled = true;
			say("Stopping…");
		};
		let cancel = button("Cancel", leave);
		let dialog = open("paper-columns-backup", "Back up the library",
			group("What", "pce-stack",
				radio("pcb-what", "papers", "Papers and their files, in the same folders as in Zotero", saved.what === "papers"), ofPapers,
				radio("pcb-what", "all", "Everything, to restore Zotero itself", saved.what !== "papers"), ofAll),
			group("Save in", "pce-stack", where, el("div", { className: "pce-line pce-small" }, useDrive, choose), hint),
			group("Save as", "pce-line", radio("pcb-format", "zip", "One ZIP file", saved.format === "zip"),
				radio("pcb-format", "folder", "Folder", saved.format !== "zip")),
			last,
			bar, el("div", { className: "pce-bar" }, message, cancel, start));
		dialog.addEventListener("cancel", (event) => {
			event.preventDefault();
			leave();
		});
		dialog.addEventListener("change", update);
		let libraryID = window.ZoteroPane.getSelectedLibraryIDs()[0] || Zotero.Libraries.userLibraryID;
		if (Zotero.Libraries.get(libraryID).libraryType === "feed") libraryID = Zotero.Libraries.userLibraryID;
		let load = async () => {
			papers = await this.papersPlan(libraryID);
			update();
			plan = await this.plan();
		};
		update();
		say("Counting the files…");
		await load();
		let mb = n => (n < 1e6 ? "less than 1 MB" : Math.round(n / 1e6) + " MB");
		for (let id of Object.keys(names)) {
			let { files, bytes, missing } = plan[id];
			boxes[id].append(` — ${files.length} ${files.length === 1 ? "file" : "files"}, ${mb(bytes)}${missing.length ? `, ${missing.length} not found` : ""}`);
		}
		let n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
		count.textContent = `${n(papers.items.length, "paper", "papers")}, ${n(papers.files.length, "file", "files")} (${mb(papers.bytes)}) in ${n(papers.folders.length, "folder", "folders")}`
			+ (papers.missing.length ? `, ${papers.missing.length} not found` : "") + `. Library: ${Zotero.Libraries.get(libraryID).name}.`;
		if (!running) say("");
		update();
	},
};
