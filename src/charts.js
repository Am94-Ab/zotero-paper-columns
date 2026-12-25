/* Figures of the dashboard as SVG, and their export as image or table. Loaded by bootstrap.js. */

var PaperCharts = {
	FORMATS: [["png", "PNG image (300 dpi)"], ["svg", "SVG image"]],
	// On screen the colours follow the theme of Zotero; in a file they are always dark on white
	SCREEN: { ink: "var(--fill-primary)", muted: "var(--fill-secondary)", line: "color-mix(in srgb, var(--fill-primary) 18%, transparent)", accent: "#2e7fb8" },
	PAPER: { ink: "#1a1a1a", muted: "#595959", line: "#cfcfcf", accent: "#2e7fb8" },

	/** Cuts a text to about `width` pixels at the given size. */
	fit(text, width, size = 12) {
		let max = Math.max(3, Math.floor(width / (size * 0.54)));
		return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;
	},

	/** Splits a heading into at most three short lines. */
	wrap(text, width, size = 12) {
		let lines = [""], max = width / (size * 0.54);
		for (let word of text.split(" ")) {
			if (lines.at(-1) && (lines.at(-1) + " " + word).length > max) lines.push(word);
			else lines[lines.length - 1] = (lines.at(-1) + " " + word).trim();
		}
		if (lines.length > 3) lines = [...lines.slice(0, 2), lines.slice(2).join(" ")];
		return lines.map(l => this.fit(l, width, size));
	},

	svg(width, height, theme, parts) {
		return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Arial, sans-serif" font-size="12" fill="${theme.ink}">${parts.join("")}</svg>`;
	},

	text(x, y, text, { anchor = "start", fill, size, bold, full } = {}) {
		return `<text x="${x}" y="${y}" text-anchor="${anchor}"${fill ? ` fill="${fill}"` : ""}${size ? ` font-size="${size}"` : ""}${bold ? ' font-weight="bold"' : ""}>`
			+ `${full && full !== text ? `<title>${xml(full)}</title>` : ""}${xml(text)}</text>`;
	},

	/** A bar that is rounded only at its free end. */
	bar(x, y, w, h, fill, up) {
		let r = Math.min(4, up ? h : w, (up ? w : h) / 2);
		return up ? `<path d="M${x} ${y + h}V${y + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${y + h}z" fill="${fill}"/>`
			: `<path d="M${x} ${y}h${w - r}q${r} 0 ${r} ${r}v${h - 2 * r}q0 ${r} ${-r} ${r}H${x}z" fill="${fill}"/>`;
	},

	/** Horizontal bars. rows: [{ name, note, n, color }]; `total` gives the percentages. */
	bars({ rows, total }, theme) {
		let most = Math.max(1, ...rows.map(r => r.n)), height = rows.length * 24 + 8;
		return this.svg(640, height, theme, rows.map((r, i) => {
			let y = 4 + i * 24, name = r.name + (r.note ? ` (${r.note})` : "");
			return this.text(212, y + 16, this.fit(name, 205), { anchor: "end", full: name })
				+ this.bar(220, y + 5, Math.max(2, 320 * r.n / most), 14, r.color || theme.accent)
				+ this.text(228 + 320 * r.n / most, y + 16, total ? `${r.n} (${PaperInsight.percent(r.n, total)}%)` : String(r.n));
		}));
	},

	/** One small column chart per series, all with the same scale. steps: names on the x axis; series: [{ name, color, counts }]. */
	multiples({ steps, series }, theme) {
		let slot = Math.max(34, Math.min(64, 560 / steps.length)), left = 170, h = 58;
		let most = Math.max(1, ...series.flatMap(s => s.counts)), width = left + slot * steps.length + 12;
		let parts = series.map((s, k) => {
			let base = (k + 1) * h, sum = s.counts.reduce((a, b) => a + b, 0);
			return this.text(left - 12, base - 14, this.fit(s.name, left - 20), { anchor: "end", bold: k === 0 && s.all, full: s.name })
				+ this.text(left - 12, base, `${sum} ${sum === 1 ? "paper" : "papers"}`, { anchor: "end", fill: theme.muted, size: 11 })
				+ `<line x1="${left}" x2="${width - 12}" y1="${base}" y2="${base}" stroke="${theme.line}"/>`
				+ s.counts.map((n, i) => {
					if (!n) return "";
					let bh = Math.max(2, (h - 24) * n / most), w = Math.min(30, slot - 8), x = left + slot * i + (slot - w) / 2;
					return this.bar(x, base - bh, w, bh, s.color || theme.accent, true) + this.text(x + w / 2, base - bh - 4, String(n), { anchor: "middle", size: 11 });
				}).join("");
		});
		let bottom = series.length * h, names = steps.map(s => this.wrap(s, slot - 4, 11));
		names.forEach((lines, i) => lines.forEach((l, k) => {
			parts.push(this.text(left + slot * (i + 0.5), bottom + 16 + 13 * k, l, { anchor: "middle", fill: theme.muted, size: 11, full: steps[i] }));
		}));
		return this.svg(width, bottom + 11 + 13 * Math.max(...names.map(l => l.length)), theme, parts);
	},

	/** Bubbles where rows and columns meet; an empty place is a gap. n[r][c] is the number of papers. */
	map({ rows, cols, n }, theme) {
		let left = 190, cw = cols.length > 9 ? 62 : 84, ch = 50, top = 54;
		let most = Math.max(1, ...n.flat()), width = left + cols.length * cw + 8, height = top + rows.length * ch + 8;
		let parts = cols.flatMap((c, j) => {
			let lines = this.wrap(c.name, cw - 6, 11);
			return lines.map((l, k) => this.text(left + cw * (j + 0.5), top - 10 - 13 * (lines.length - 1 - k), l, { anchor: "middle", size: 11, full: c.name }));
		});
		rows.forEach((r, i) => {
			let y = top + ch * (i + 0.5);
			parts.push(`<line x1="${left}" x2="${width - 8}" y1="${y}" y2="${y}" stroke="${theme.line}"/>`);
			parts.push(this.text(left - 12, y + 4, this.fit(r.name, left - 20), { anchor: "end", full: r.name }));
			cols.forEach((c, j) => {
				let x = left + cw * (j + 0.5), v = n[i][j], title = `<title>${xml(`${r.name} × ${c.name}: ${v || "no"} ${v === 1 ? "paper" : "papers"}`)}</title>`;
				let mark = v ? `<circle cx="${x}" cy="${y}" r="${Math.max(9, 22 * Math.sqrt(v / most)).toFixed(1)}" fill="${theme.accent}" fill-opacity=".28" stroke="${theme.accent}"/>`
					+ this.text(x, y + 4, String(v), { anchor: "middle", bold: true })
					: `<circle cx="${x}" cy="${y}" r="7" fill="none" stroke="${theme.muted}" stroke-dasharray="2 3"/>`;
				parts.push(`<g data-row="${i}" data-col="${j}">${title}<rect x="${x - cw / 2}" y="${y - ch / 2}" width="${cw}" height="${ch}" fill="transparent"/>${mark}</g>`);
			});
		});
		return this.svg(width, height, theme, parts);
	},

	/** The figure as an element for the window. */
	node(window, figure) {
		let text = this[figure.kind](figure, this.SCREEN);
		let svg = window.document.importNode(new window.DOMParser().parseFromString(text, "image/svg+xml").documentElement, true);
		svg.setAttribute("role", "img");
		svg.setAttribute("aria-label", figure.title);
		return svg;
	},

	/** Tells other programs that the PNG has 300 dots per inch, so that Word gives it the right size. */
	withDpi(bytes) {
		let chunk = new Uint8Array(21), view = new DataView(chunk.buffer);
		view.setUint32(0, 9);
		chunk.set([0x70, 0x48, 0x59, 0x73], 4); // pHYs
		view.setUint32(8, 11811); // dots per metre
		view.setUint32(12, 11811);
		chunk[16] = 1;
		let crc = ~0;
		for (let byte of chunk.subarray(4, 17)) {
			crc ^= byte;
			for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >>> 1) ^ 0xEDB88320 : crc >>> 1;
		}
		view.setUint32(17, ~crc >>> 0);
		let result = new Uint8Array(bytes.length + 21); // after the signature and the header, which take 33 bytes
		result.set(bytes.subarray(0, 33));
		result.set(chunk, 33);
		result.set(bytes.subarray(33), 54);
		return result;
	},

	async saveImage(window, figure, path, format) {
		let text = this[figure.kind](figure, this.PAPER);
		if (format === "svg") {
			await IOUtils.writeUTF8(path, XML + text, { tmpPath: path + ".tmp" });
			return;
		}
		let image = new window.Image();
		image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(text);
		await image.decode();
		let canvas = window.document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
		// 16 cm wide at 300 dpi, or sharper for a wide figure
		let scale = Math.max(2, 1890 / image.naturalWidth);
		canvas.width = Math.round(image.naturalWidth * scale);
		canvas.height = Math.round(image.naturalHeight * scale);
		let ctx = canvas.getContext("2d");
		ctx.fillStyle = "#ffffff";
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
		let blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
		await IOUtils.write(path, this.withDpi(new Uint8Array(await blob.arrayBuffer())), { tmpPath: path + ".tmp" });
	},

	/** The numbers behind a figure, for Excel, CSV or Word. */
	table(figure) {
		let { kind, title, rows, total } = figure, col = (name, width, i) => ({ id: "c" + i, name, width, get: r => r[i] });
		let head, body;
		if (kind === "bars") {
			head = [figure.unit || "Value", "Papers", ...(total ? ["%"] : [])];
			body = rows.map(r => [r.name + (r.note ? ` — ${r.note}` : ""), r.n, ...(total ? [PaperInsight.percent(r.n, total)] : [])]);
		}
		else if (kind === "multiples") {
			head = ["Papers", ...figure.steps, "Total"];
			body = figure.series.map(s => [s.name, ...s.counts, s.counts.reduce((a, b) => a + b, 0)]);
		}
		else {
			head = [`${figure.rowName} / ${figure.colName}`, ...figure.cols.map(c => c.name)];
			body = rows.map((r, i) => [r.name, ...figure.n[i]]);
		}
		return { name: title, items: body, cols: head.map((h, i) => col(h, i ? 14 : 40, i)) };
	},
};
