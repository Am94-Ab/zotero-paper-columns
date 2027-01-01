/* Finds the highlight that a sentence is most likely based on, by their shared words and numbers. Loaded by bootstrap.js. */

var PaperMatch = {
	MIN: 0.18, // below this, two texts about the same subject look alike by chance

	stop: new Set(("a an the and or but of in on at to for from by with without as is are was were be been being has have had do does did "
		+ "this that these those it its their they we our i which who whose what when where while than then also can could may might will "
		+ "would should not no such into onto over under between among more most other some any each all both if so because however thus "
		+ "using used use based only very there here about through during after before within across per via et al e g i.e").split(" ")),

	/** Words without their endings, so that "generated" and "generates" are the same. */
	stem(word) {
		if (word.length < 5) return word;
		return word.replace(/ies$/, "y").replace(/(?:ations?|ments?|ings?|edly|ed|es|s|ly|ion|e)$/, end => (word.length - end.length >= 4 ? "" : end));
	},

	terms(text) {
		text = String(text || "").replace(/<\/?\w+>/g, "").replace(/\[[\d\s,;–-]+\]/g, " ")
			.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
		let words = (text.match(/[\p{L}\p{N}]+(?:[.,]\p{N}+)*/gu) || []).filter(w => w.length > 1 && !this.stop.has(w));
		return new Set(words.map(w => (/\d/.test(w) ? w.replace(/,(?=\d{3})/g, "") : this.stem(w))));
	},

	/** The sentence around a place in a paragraph, and the part of it that leads up to that place. */
	sentenceAt(text, offset) {
		let list = [...new Intl.Segmenter("en", { granularity: "sentence" }).segment(text)];
		if (!list.length) return null;
		let n = list.findIndex(x => offset < x.index + x.segment.length);
		if (n < 0) n = list.length - 1;
		let start = list[n].index, end = start + list[n].segment.length;
		// "et al." does not end a sentence, and a citation may stand after the full stop
		while (n > 0 && (/(?:et al|e\.g|i\.e|vs|cf|fig|no)\.\s*$/i.test(list[n - 1].segment) || !this.terms(text.slice(start, offset)).size)) {
			start = list[--n].index;
		}
		while (n < list.length - 1 && /(?:et al|e\.g|i\.e|vs|cf|fig|no)\.\s*$/i.test(text.slice(start, end))) {
			let next = list.find(x => x.index === end);
			if (!next) break;
			end += next.segment.length;
		}
		let sentence = text.slice(start, end).trim();
		if (this.terms(sentence).size < 3) return null;
		return { sentence, part: text.slice(start, offset).split(/[\])]/).filter(s => this.terms(s).size).pop() || "" };
	},

	/** How close each text is to the sentence, from 0 to 1. */
	scores({ sentence, part }, texts) {
		let all = texts.map(t => this.terms(t));
		// Words that are in every highlight of the paper say little; numbers say much
		let weight = w => (/\d/.test(w) ? 2 : 1) * Math.log(1 + (all.length + 1) / (all.filter(x => x.has(w)).length + 0.5));
		let sum = words => [...words].reduce((n, w) => n + weight(w), 0);
		let compare = (own) => {
			let total = sum(own);
			return all.map(x => (total && x.size ? sum([...own].filter(w => x.has(w))) / Math.sqrt(total * sum(x)) : 0));
		};
		let whole = compare(this.terms(sentence)), words = this.terms(part);
		if (words.size < 4) return whole;
		let near = compare(words);
		return whole.map((n, i) => (n + near[i]) / 2);
	},

	/** Positions of the closest texts; empty if none is close enough. Nearly equal ones come together. */
	closest(place, texts) {
		let scores = this.scores(place, texts), best = Math.max(...scores, 0);
		if (best < this.MIN) return [];
		return scores.map((n, i) => [n, i]).filter(([n]) => n >= best * 0.9).sort((a, b) => b[0] - a[0]).map(([, i]) => i);
	},

	/* ---------- quotations ---------- */

	/** The quotations of at least four words in a sentence. */
	quotations(text) {
		return [...text.matchAll(/[“„«"]([^“”„«»"]+)[”“»"]/g)].map(m => m[1].trim()).filter(q => q.split(/\s+/).length > 3);
	},

	/** Text without differences that do not matter: case, kinds of quotes and dashes, spaces, and words split at the end of a line. */
	plain(text) {
		return String(text || "").replace(/<\/?(?:i|b|sub|sup)>/g, "").normalize("NFKC").toLowerCase()
			.replace(/[‘’‚`´]/g, "'").replace(/[“”„«»]/g, '"').replace(/\u00ad/g, "")
			.replace(/[-‐‑‒–—−\s]+/g, "");
	},

	/** Is the quotation in the text, word for word? Parts left out with "…" or "[...]" may be missing. */
	contains(text, quote) {
		let where = 0, all = this.plain(text);
		let parts = quote.split(/\[?\s*(?:…|\.\.\.|\. \. \.)\s*\]?/).map(p => this.plain(p).replace(/^[.,;:]+|[.,;:]+$/g, "")).filter(Boolean);
		return !!parts.length && parts.every((part) => {
			let at = all.indexOf(part, where);
			where = at + part.length;
			return at >= 0;
		});
	},

	/** Does a passage of a paper refer to other papers, as in "[4, 21]" or "(Smith et al., 2020)"? */
	citesOthers(text) {
		return /\[\d{1,3}(?:\s*[,;–-]\s*\d{1,3})*\]|\(\s*[^()]*\p{Lu}[\p{L}'’.-]+[^()]*,?\s(?:19|20)\d\d[a-z]?\s*[);,]|et al\.,?\s\(?(?:19|20)\d\d/u.test(text || "");
	},
};
