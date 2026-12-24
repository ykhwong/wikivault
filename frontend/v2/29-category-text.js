// Category links in wikitext, as pure functions (tested in
// frontend/tests/v2/category-text.test.js). Used by 52-category-edit.js.
// Follows commons:MediaWiki:Gadget-HotCat.js (find_category, change_category).
//
// ctx: how the wiki writes them (WV.categoryText.context builds it from a namespace table)
//   { ns: '분류', names: ['분류', 'category'], uncat?: RegExp }
//   uncat: the wiki's "needs categories" template, taken out when a category is added
// A change: { from, to, key, hidden } with category names without the namespace
//   { from: 'A', to: null }            take A out
//   { from: null, to: 'B', key: '' }   put B in
//   { from: 'A', to: 'B', key: 'k' }   B in the place of A
//   { from: 'A', to: 'A', key: 'k' }   another sort key

WV.categoryText = {
	// Spaces MediaWiki ignores around the parts of a link, and invisible direction marks
	BLANK: '[\\s_\\u200B\\u200E\\u200F\\u202A-\\u202E]*',
	// Where a link is no link: comments, and tags whose content is not parsed on this page
	UNPARSED: /<!--[\s\S]*?(?:-->|$)|<(nowiki|pre|syntaxhighlight|source|math|includeonly)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1\s*>)/gi,
	SUMMARY_MAX: 450, // MediaWiki keeps 500 characters

	/** @param {Object} table namespace table of the wiki (25-title-path.js) */
	context(table, uncat) {
		const names = [];
		table.byName.forEach((ns, name) => { if (ns.id === 14) names.push(name); });
		return { ns: table.byId.get(14).name, names, uncat: uncat || null };
	},

	/** A category name as MediaWiki normalizes it, without the namespace if it was typed too */
	cleanName(text, ctx) {
		const tidy = (s) => s.replace(/[\u200B\u200E\u200F\u202A-\u202E]/g, '').replace(/[\s_]+/g, ' ').trim();
		let name = tidy(String(text)).replace(/^:\s*/, '');
		const colon = name.indexOf(':');
		if (colon > 0 && ctx.names.includes(name.slice(0, colon).trim().toLowerCase())) name = name.slice(colon + 1).trim();
		if (!name) return '';
		const first = String.fromCodePoint(name.codePointAt(0));
		const upper = first.toUpperCase();
		return ([...upper].length === 1 ? upper : first) + name.slice(first.length); // (ß stays ß)
	},

	/** "이름|정렬 키" as typed; the key is kept as it is (a space is a usual one) */
	parseInput(text, ctx) {
		const bar = text.indexOf('|');
		return {
			name: this.cleanName(bar === -1 ? text : text.slice(0, bar), ctx),
			key: bar === -1 ? '' : text.slice(bar + 1)
		};
	},

	/** What a category name or a sort key cannot hold, or null */
	inputProblem({ name, key }) {
		if (/[[\]{}<>#]/.test(name)) return '분류 이름에는 [ ] { } < > # 문자를 쓸 수 없습니다.';
		if (/\[\[|\]\]|\n/.test(key)) return '정렬 키에는 [[ ]]를 쓸 수 없습니다.';
		return null;
	},

	/** The text with everything unparsed blanked out; positions stay the same */
	mask(text) {
		return text.replace(this.UNPARSED, (m) => ' '.repeat(m.length));
	},

	/**
	 * The category links written in the text itself, in order. [[:분류:X]] is an ordinary link.
	 * @returns {{start: number, end: number, name: string, key: string}[]}
	 */
	links(text, ctx) {
		const names = ctx.names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[ _]+')).join('|');
		const re = new RegExp('\\[\\[' + this.BLANK + '(?:' + names + ')' + this.BLANK +
			':([^\\[\\]{}<>|\\n]+)(\\|(?:(?!\\]\\]|\\[\\[)[\\s\\S])*)?\\]\\]', 'gi');
		const masked = this.mask(text);
		const found = [];
		let m;
		while ((m = re.exec(masked)) !== null) {
			const end = m.index + m[0].length;
			found.push({
				start: m.index,
				end,
				name: this.cleanName(m[1].replace(/&amp;/g, '&'), ctx),
				key: m[2] ? text.slice(end - 2 - m[2].length + 1, end - 2) : ''
			});
		}
		return found;
	},

	link(name, key, ctx) {
		return '[[' + ctx.ns + ':' + name + (key ? '|' + key : '') + ']]';
	},

	/** Cuts a piece out, with its line if nothing else is on it */
	cut(text, start, end) {
		const lineStart = start ? text.lastIndexOf('\n', start - 1) + 1 : 0;
		const next = text.indexOf('\n', end);
		const lineEnd = next === -1 ? text.length : next;
		const before = text.slice(lineStart, start);
		const after = text.slice(end, lineEnd);
		if (before.trim() || after.trim()) {
			// "A B C" without B is "A C"
			if (!after.trim()) start -= before.length - before.trimEnd().length;
			else if (!before || /\s$/.test(before)) end += after.length - after.trimStart().length;
			return text.slice(0, start) + text.slice(end);
		}
		if (next === -1) return text.slice(0, Math.max(0, lineStart - 1));
		const head = text.slice(0, lineStart);
		let tail = text.slice(next + 1);
		// Not two empty lines where there was one on either side
		if ((!head || head.endsWith('\n\n')) && tail.startsWith('\n')) tail = tail.slice(1);
		return head + tail;
	},

	/** Puts a link after the last category, else before old interlanguage links, else at the end */
	insert(text, link, ctx) {
		const links = this.links(text, ctx);
		if (links.length) {
			let at = links[links.length - 1].end;
			// Behind a comment on the same line, which is about the category before it
			const rest = /^(?:[ \t]*<!--(?:(?!-->)[^\n])*-->)*[ \t]*(?=\n|$)/.exec(text.slice(at));
			if (rest) at += rest[0].length;
			const tail = text.slice(at);
			return text.slice(0, at) + '\n' + link + (tail && !tail.startsWith('\n') ? '\n' : '') + tail;
		}
		const langs = /(?:^|\n)(?:\[\[\s*(?:[a-z]{2,3}(?:-[a-z]+)*|simple)\s*:[^\]\n]+\]\]\s*)+$/.exec(this.mask(text));
		const at = langs ? langs.index : text.length;
		const head = text.slice(0, at).trimEnd();
		const tail = text.slice(at).trim();
		return (head ? head + '\n\n' : '') + link + (tail ? '\n\n' + tail : '');
	},

	/** Order that lets every change work: A → B only after B itself was taken out or renamed */
	order(changes) {
		const left = changes.filter((c) => !c.to);
		const rest = changes.filter((c) => c.to);
		while (rest.length) {
			const i = rest.findIndex((c) => !rest.some((o) => o !== c && o.from && o.from === c.to));
			left.push(...rest.splice(Math.max(i, 0), 1));
		}
		return left;
	},

	/**
	 * Makes the changes.
	 * @returns {{text: string, uncat: boolean}|{error: 'missing'|'exists', name: string}}
	 *   uncat: the "needs categories" template was taken out; missing: that category is not
	 *   written in the text (a template puts it in); nothing is changed when one fails
	 */
	apply(text, changes, ctx) {
		let uncat = false;
		for (const c of this.order(changes)) {
			const links = this.links(text, ctx);
			const own = c.from ? links.filter((l) => l.name === c.from) : [];
			if (c.from && !own.length) return { error: 'missing', name: c.from };
			if (c.to && c.to !== c.from && links.some((l) => l.name === c.to)) return { error: 'exists', name: c.to };
			// From the end, so the positions before stay right
			own.reverse().forEach((l, i) => {
				if (c.to && i === own.length - 1) text = text.slice(0, l.start) + this.link(c.to, c.key, ctx) + text.slice(l.end);
				else text = this.cut(text, l.start, l.end);
			});
			if (c.to && !c.from) text = this.insert(text, this.link(c.to, c.key, ctx), ctx);
			if (c.to && c.to !== c.from && !c.hidden && ctx.uncat) {
				const m = new RegExp(ctx.uncat.source, ctx.uncat.flags.replace('g', '')).exec(this.mask(text));
				if (m) {
					text = this.cut(text, m.index, m.index + m[0].length);
					uncat = true;
				}
			}
		}
		return { text, uncat };
	},

	/**
	 * Edit summary: one change in words on kowiki (as its HotCat settings word it),
	 * else the gadget's signs, which every wiki understands: +[[…]], −[[…]], ±[[…]]→[[…]]
	 */
	summary(changes, ctx, { korean, uncat } = {}) {
		const cat = (name) => '[[' + ctx.ns + ':' + name + ']]';
		const separator = korean ? ', ' : '; ';
		const parts = [];
		if (korean && changes.length === 1) {
			const c = changes[0];
			if (c.from && c.from === c.to) {
				parts.push(cat(c.to) + '의 정렬 키를 바꿈: "' + c.key + '"');
			} else {
				if (c.from) parts.push(cat(c.from) + ' 삭제함');
				if (c.to) parts.push(cat(c.to) + ' 추가함');
			}
		} else {
			const removed = changes.filter((c) => !c.to);
			const added = changes.filter((c) => !c.from);
			const changed = changes.filter((c) => c.from && c.to);
			removed.forEach((c) => parts.push('−' + cat(c.from)));
			added.forEach((c) => parts.push('+' + cat(c.to)));
			changed.forEach((c) => parts.push('±' + cat(c.from) + (c.from === c.to ? ' ("' + c.key + '")' : '→' + cat(c.to))));
			if (parts.join(separator).length > this.SUMMARY_MAX) {
				parts.length = 0;
				[['−', removed], ['+', added], ['±', changed]].forEach(([sign, list]) => {
					if (list.length) parts.push(sign + ' ' + (korean ? list.length + '개의 분류' : list.length + ' categories'));
				});
			}
		}
		if (uncat) parts.push(korean ? '{{분류 필요}} 제거함' : '−{{uncategorized}}');
		return parts.join(separator);
	}
};
