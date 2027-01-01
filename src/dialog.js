/* Small helpers for the dialogs. Loaded by bootstrap.js. */

/** An error that is only a message for the user. */
function notice(text) {
	return Object.assign(new Error(text), { expected: true });
}

/** Puts an error into Zotero's error log, unless it is only a message for the user. */
function report(e) {
	if (!e.expected) Zotero.logError(e);
}

function dialogTools(window) {
	let doc = window.document;
	let el = (tag, props = {}, ...children) => {
		let e = doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
		Object.assign(e, props);
		e.append(...children);
		return e;
	};
	return {
		el,
		button: (text, run, props = {}) => el("button", { type: "button", textContent: text, onclick: run, ...props }),
		radio: (name, value, text, checked, disabled) => el("label", {},
			el("input", { type: "radio", name, value, checked, disabled: !!disabled }), text),
		check: (id, text, checked) => el("label", {}, el("input", { type: "checkbox", id, checked }), text),
		group: (title, cls, ...children) => el("fieldset", { className: cls }, el("legend", {}, title), ...children),
		open(id, title, ...children) {
			doc.getElementById(id)?.remove();
			let heading = el("h2", { id: id + "-title" }, title);
			let dialog = el("dialog", { id, className: "paper-columns-dialog" }, heading, ...children);
			dialog.setAttribute("aria-labelledby", heading.id);
			// Keep Zotero's own shortcuts from acting on the list behind the dialog
			dialog.addEventListener("keydown", event => event.stopPropagation());
			dialog.addEventListener("close", () => dialog.remove());
			doc.documentElement.append(dialog);
			dialog.showModal();
			return dialog;
		},
	};
}

/** "Smith et al., 2024". Zotero puts invisible direction marks around the names. */
function sourceOf(item) {
	// A source that is only in a Word document has no short form of its authors
	let who = item.firstCreator || item.getCreators()[0]?.lastName || "";
	return [who.replace(/[\u2068\u2069]/g, ""), item.getField("year", false, true)].filter(Boolean).join(", ");
}
