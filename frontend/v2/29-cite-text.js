// Sentences without a source in a Korean page, and putting footnotes behind them, as pure
// functions (tested in frontend/tests/v2/cite-text.test.js). Used by 출처 찾기 (59-cite.js).
//
// A sentence is known by its wikitext and by which of several same ones it is ({ raw, nth }),
// not by its place: the page may have been edited since the search. insert() finds it again.
// It adds footnotes and nothing else; only a footnote of the page that is used once more may
// get a name, and a page without a list of footnotes gets one.

WV.citeText = {
	// What the constructs of a line are replaced with to find the ends of sentences, at the
	// same length (private use characters: no page has them)
	MASK: { ref: '\uE000', comment: '\uE001', need: '\uE002', text: '\uE003', none: '\uE004' },
	// Templates that are footnotes, templates that ask for one
	CITE_TEMPLATE: /^(?:r|rp|sfnm?p?|harv(?:p|nb|txt)?)$/i,
	NEED_TEMPLATE: /^(?:출처 ?필요|사실|citation needed|cn|fact)$/i,
	NOTE_TEMPLATE: /^(?:efn|refn|주|내용주)$/i, // footnotes with a remark, which may cite something themselves
	// Templates within a sentence that show one of their unnamed parameters: which one
	TEXT_TEMPLATE: [
		[/^(?:nowrap|nobr|small|작게|abbr|lang-.+|임시링크|ill|interlanguage link|첫가끝|nihongo|일본어)$/i, 1],
		[/^(?:llang|langx?|color|색|글자 ?색)$/i, 2]
	],
	// Not the end of a sentence: initials, "No. 31"
	ABBREVIATION: /(?:^|[\s(\[‘“"'·])(?:[A-Za-z]|No|Nos|St|Dr|Mr|Mrs|Ms|Jr|Sr|Vol|vs|pp|ca)$/,
	MIN_LENGTH: 10,
	MAX_LENGTH: 2000, // the server takes no longer ones

	/** What a construct (WV.supplementText.ranges) is: a key of MASK, and the text it shows */
	construct(raw, kind) {
		const st = WV.supplementText;
		if (/^\s*<!--/.test(raw)) return { type: 'comment', text: '' };
		if (/^<ref[\s/>]/i.test(raw)) return { type: 'ref', text: '' };
		if (kind === '{{') {
			const name = st.templateName(raw);
			if (this.CITE_TEMPLATE.test(name)) return { type: 'ref', text: '' };
			if (this.NEED_TEMPLATE.test(name)) return { type: 'need', text: '' };
			if (this.NOTE_TEMPLATE.test(name)) return { type: /<ref[\s/>]/i.test(raw) ? 'ref' : 'comment', text: '' };
			if (/^(?:convert|cvt|변환|단위 ?변환)$/i.test(name)) return { type: 'text', text: this.unnamed(raw).slice(0, 2).join(' ') };
			const shows = this.TEXT_TEMPLATE.find(([re]) => re.test(name));
			const text = shows ? this.plain(this.unnamed(raw)[shows[1] - 1] || '') : '';
			return { type: text ? 'text' : 'none', text };
		}
		if (kind === '[[') {
			const target = /^\[\[\s*(:?)([^|\]]*)/.exec(raw);
			if (!target[1] && (st.FILE_LINK.test(raw) || /^(?:분류|category)\s*:/i.test(target[2]))) return { type: 'none', text: '' };
			const bar = raw.indexOf('|');
			return { type: 'text', text: this.plain(raw.slice(bar === -1 ? 2 + target[1].length : bar + 1, -2)) };
		}
		// A tag with a paragraph of its own in it (<div>…), a table, formulas: no part of a sentence
		if (kind[0] !== '<' || raw.includes('\n')) return { type: 'none', text: '' };
		const text = this.plain(raw.slice(raw.indexOf('>') + 1, raw.lastIndexOf('</')));
		return { type: text ? 'text' : 'none', text };
	},

	/** The unnamed parameters of a template */
	unnamed(raw) {
		const inner = raw.slice(2, -2);
		const hidden = this.blank(inner, WV.supplementText.ranges(inner));
		const parts = [];
		let start = 0;
		for (let i = 0; i <= hidden.length; i++) {
			if (i < hidden.length && hidden[i] !== '|') continue;
			if (parts.length || start) {
				if (!hidden.slice(start, i).includes('=')) parts.push(inner.slice(start, i).trim());
			}
			start = i + 1;
		}
		return parts;
	},

	blank(text, ranges) {
		let out = '';
		let pos = 0;
		ranges.forEach((r) => {
			out += text.slice(pos, r.start) + this.MASK.none.repeat(r.end - r.start);
			pos = r.end;
		});
		return out + text.slice(pos);
	},

	/** What a reader sees of some wikitext, without footnotes, pictures and most templates */
	plain(text) {
		let out = '';
		let pos = 0;
		WV.supplementText.ranges(text).forEach((r) => {
			out += text.slice(pos, r.start) + this.construct(text.slice(r.start, r.end), r.kind).text;
			pos = r.end;
		});
		return (out + text.slice(pos))
			.replace(/\[(?:https?:)?\/\/[^\s\]]+\s*([^\]]*)\]/gi, '$1')
			.replace(/'{2,}/g, '')
			.replace(/<br\s*\/?>/gi, ' ')
			.replace(/<\/?[a-z][^<>]*>/gi, '')
			.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
			.replace(/\(\s*[,;]*\s*\)/g, '')
			.replace(/\(\s*[,;]\s*/g, '(').replace(/\s*[,;]\s*\)/g, ')')
			.replace(/\s+/g, ' ').trim();
	},

	/** The text with its constructs replaced by characters of MASK; positions stay the same */
	mask(text) {
		let out = '';
		let pos = 0;
		WV.supplementText.ranges(text).forEach((r) => {
			out += text.slice(pos, r.start) + this.MASK[this.construct(text.slice(r.start, r.end), r.kind).type].repeat(r.end - r.start);
			pos = r.end;
		});
		return out + text.slice(pos);
	},

	/**
	 * Cuts a line (masked) into sentences: [{ start, at, end }]. at: behind the full stop, where
	 * a footnote goes; end: behind the footnotes and tags that follow it.
	 */
	split(line) {
		const { ref, comment, need, text, none } = this.MASK;
		const re = new RegExp('[.!?。][\\])"”’\'」』]*((?:[ \\t]*[' + ref + comment + need + '])*)', 'g');
		const out = [];
		let start = /^[*#:;\s]*/.exec(line)[0].length;
		let m;
		while ((m = re.exec(line)) !== null) {
			const end = m.index + m[0].length;
			const before = line.slice(start, m.index);
			const after = line.slice(end);
			const closed = !after || /^(?:\s|<br)/i.test(after) || m[1] ||
				(/다$/.test(before) && m[0].length === 1 && new RegExp('^[가-힣' + text + none + ']').test(after));
			if (!closed) continue;
			if (line[m.index] === '.' && after) {
				if (this.ABBREVIATION.test(before) || /^\d*$/.test(before)) continue;
				if (/\d$/.test(before) && /^\s*\d/.test(after)) continue; // 1950. 6. 25.
			}
			out.push({ start, at: end - m[1].length, end });
			start = end + /^\s*(?:<br\s*\/?>\s*)*/i.exec(after)[0].length;
		}
		if (line.slice(start).trim()) {
			// Without a full stop: "…이다", maybe with a footnote
			const rest = line.slice(start);
			let at = rest.length;
			while (at > 0 && (/\s/.test(rest[at - 1]) || [ref, comment, need].includes(rest[at - 1]))) at--;
			if (at) out.push({ start, at: start + at, end: start + rest.trimEnd().length, open: true });
		}
		return out;
	},

	/**
	 * The sentences of the page's own text (no lists of names, tables, or sections at the end).
	 * @returns {{ raw: string, nth: number, at: number, text: string, section: string,
	 *   cited: boolean, later: boolean, needed: boolean }[]} at: where its footnote goes;
	 *   text: as read; later: not cited, but a later sentence of its paragraph is, which by
	 *   custom may cover it; needed: {{출처 필요}} is on it
	 */
	sentences(text, ctx) {
		const st = WV.supplementText;
		const masked = this.mask(text);
		const { ref, need, comment, none } = this.MASK;
		const leading = new RegExp('^[\\s' + none + comment + ']+');
		const out = [];
		const seen = new Map();
		let section = '';
		let ends = false; // in a section at the end (각주, 외부 링크…)
		st.blocks(text, ctx).forEach((block) => {
			if (block.kind === 'heading') {
				section = block.title;
				if (block.level <= 2) ends = st.endSection(block.title) !== -1;
				return;
			}
			if (ends || block.kind !== 'text') return;
			let lineStart = block.start;
			masked.slice(block.start, block.end).split('\n').forEach((line) => {
				const paragraph = [];
				this.split(line).forEach((s) => {
					const skip = leading.exec(line.slice(s.start, s.at));
					const start = lineStart + s.start + (skip ? skip[0].length : 0);
					const at = lineStart + s.at;
					const end = lineStart + s.end;
					const raw = text.slice(start, at);
					const shown = this.plain(raw);
					const hidden = masked.slice(start, end);
					const cited = hidden.includes(ref) || /<ref[\s/>]/i.test(raw);
					const isSentence = shown.length >= this.MIN_LENGTH && shown.length <= this.MAX_LENGTH &&
						/[가-힣]/.test(shown) && (!s.open || /다["”’'」』)]*$/.test(shown));
					paragraph.push({ raw, at, text: shown, section, cited, later: false, needed: hidden.includes(need), isSentence });
				});
				let later = false;
				[...paragraph].reverse().forEach((s) => {
					s.later = later && !s.cited;
					later = later || s.cited;
				});
				paragraph.filter((s) => s.isSentence).forEach(({ isSentence, ...s }) => {
					const nth = seen.get(s.raw) || 0;
					seen.set(s.raw, nth + 1);
					out.push({ ...s, nth });
				});
				lineStart += line.length + 1;
			});
		});
		return out;
	},

	/** Those to look for first, at most max, in the order of the page: marked ones, then those nothing covers */
	suggest(sentences, max) {
		const open = sentences.filter((s) => !s.cited);
		const chosen = new Set([...open.filter((s) => s.needed), ...open.filter((s) => !s.needed && !s.later)].slice(0, max));
		return open.filter((s) => chosen.has(s));
	},

	/** A name for a footnote that is used more than once: its own, else author and year, else its title */
	refName(footnote, taken) {
		const clean = (s) => String(s || '').replace(/["'<>=/\\[\]{}|\s]+/g, ' ').trim();
		let name = clean(footnote.name);
		if (!name || /^:?\d+$/.test(name)) {
			const year = /\b\d{4}\b/.exec(footnote.date || '');
			name = [clean(String(footnote.author || '').split(',')[0]), year && year[0]].filter(Boolean).join(' ');
		}
		if (!name || /^\d+$/.test(name)) name = clean(clean(footnote.title).slice(0, 30));
		if (!name || /^\d+$/.test(name)) name = 'cite';
		let result = name;
		for (let n = 2; taken.has(result); n++) result = name + '-' + n;
		taken.add(result);
		return result;
	},

	/**
	 * Puts footnotes behind sentences of the page.
	 * @param {{ raw: string, nth: number, footnotes: { key: string, name: string, author: string,
	 *   date: string, title: string, wikitext: string }[] }[]} items key: the same for the same footnote
	 * @returns {{ text: string, done: Object[], cited: Object[], lost: Object[], count: number,
	 *   reflist: boolean, first: number }} done: items put in; cited: they have a footnote by
	 *   now; lost: not in the page any more; count: different footnotes added; reflist: a list
	 *   of footnotes was added; first: place of the first one in the new text (-1: none)
	 */
	insert(text, ctx, items) {
		const st = WV.supplementText;
		const now = new Map(this.sentences(text, ctx).map((s) => [s.nth + '\n' + s.raw, s]));
		const result = { text, done: [], cited: [], lost: [], count: 0, reflist: false, first: -1 };
		const places = [];
		items.forEach((item) => {
			const s = now.get(item.nth + '\n' + item.raw);
			if (!s) result.lost.push(item);
			else if (s.cited) result.cited.push(item);
			else {
				result.done.push(item);
				places.push({ at: s.at, footnotes: item.footnotes });
			}
		});
		if (!places.length) return result;
		places.sort((a, b) => a.at - b.at);

		// All get a name first: a footnote of the page that is used once more may need it
		const taken = new Set();
		const names = new Map();
		const pieces = places.map((p) => p.footnotes.map((f) => {
			if (names.has(f.key)) return '<ref name="' + names.get(f.key) + '" />';
			names.set(f.key, this.refName(f, taken));
			return '<ref name="' + names.get(f.key) + '">' + f.wikitext.replace(/^<ref>/, '');
		}).join(''));
		// Names the page has for other footnotes, and footnotes it has already
		const merged = st.mergeRefs(text, pieces, { lang: 'en' });
		// (mergeRefs also takes over contents from a translation: here the page's stay)
		const edits = merged.edits.filter((e) => e.text.endsWith(text.slice(e.start + 4, e.end)));
		const written = merged.pieces.join('');
		const once = (name) => written.split('<ref name="' + name + '"').length === 2;
		const tidy = (piece) => piece.replace(/<ref name="([^"]*)">/g, (tag, name) => (once(name) ? '<ref>' : tag));
		const changes = [...edits, ...places.map((p, i) => ({ start: p.at, end: p.at, text: tidy(merged.pieces[i]) }))]
			.sort((a, b) => a.start - b.start || a.end - b.end);
		let out = '';
		let pos = 0;
		changes.forEach((c) => {
			out += text.slice(pos, c.start);
			if (c.start === c.end && result.first === -1) result.first = out.length;
			out += c.text;
			pos = c.end;
		});
		out += text.slice(pos);
		result.count = names.size;
		result.text = this.addReflist(out, ctx);
		result.reflist = result.text !== out;
		return result;
	},

	/** {{각주}} where the footnotes are listed by custom, if the page has no such list */
	addReflist(text, ctx) {
		const st = WV.supplementText;
		const plain = text.replace(/<!--[\s\S]*?-->/g, '');
		if (/<references\b/i.test(plain) || /\{\{\s*(?:각주|[Rr]eflist)\b/.test(plain) || new RegExp(st.REFLIST.source, 'i').test(plain)) return text;
		const blocks = st.blocks(text, ctx);
		const own = blocks.findIndex((b) => b.kind === 'heading' && st.endSection(b.title) === 2);
		if (own !== -1) return text.slice(0, blocks[own].end) + '\n{{각주}}' + text.slice(blocks[own].end);
		// Before the sections that come behind it; else before what ends a page (navigation boxes, categories)
		let before = blocks.findIndex((b) => b.kind === 'heading' && b.level === 2 && st.endSection(b.title) > 2);
		if (before === -1) {
			before = blocks.length;
			while (before > 1 && ['cat', 'tpl'].includes(blocks[before - 1].kind)) before--;
		}
		const at = before < blocks.length ? blocks[before].start : text.length;
		const tail = text.slice(at);
		return text.slice(0, at).trimEnd() + '\n\n== 각주 ==\n{{각주}}\n' + (tail.trim() ? '\n' + tail : '');
	}
};
