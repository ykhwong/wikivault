// Section headings for the outline (63-outline.js), as pure functions (tested in
// frontend/tests/v2/outline-parse.test.js).
//   WV.outlineParse.fromWikitext(text)  -> [{ level, text, line }] (line counted from 1)
//   WV.outlineParse.parents(items)      -> parent index of each item (-1: top level)
//   WV.outlineParse.chain(items, index) -> indexes from the top-level ancestor down to index
//   WV.outlineParse.siblings(items, index) -> indexes sharing index's parent
//   WV.outlineParse.matchHeading(wikiItems, shownItems, index) -> wikitext heading of a rendered one
//   WV.outlineParse.sectionText(text, items, k) -> wikitext of a section (for partial translation)

WV.outlineParse = {
	/**
	 * Headings of wikitext: lines like "== 역사 ==" (level = the shorter run of '=',
	 * at most 6). Lines inside comments, <nowiki>, <pre>, <syntaxhighlight>, <source>
	 * and <math> blocks are skipped. The text is cleaned of the commonest markup
	 * ([[link|label]], '''bold''', tags, comments) for display.
	 */
	fromWikitext(text) {
		const items = [];
		const lines = String(text || '').split('\n');
		let inComment = false;
		let block = null; // name of the open nowiki/pre/... tag
		const BLOCKS = ['nowiki', 'pre', 'syntaxhighlight', 'source', 'math'];
		lines.forEach((raw, i) => {
			// What is outside comments and blocks on this line decides
			let visible = '';
			let rest = raw;
			while (rest) {
				if (inComment) {
					const end = rest.indexOf('-->');
					if (end === -1) { rest = ''; break; }
					rest = rest.slice(end + 3);
					inComment = false;
					continue;
				}
				if (block) {
					const re = new RegExp('</' + block + '\\s*>', 'i');
					const m = re.exec(rest);
					if (!m) { rest = ''; break; }
					rest = rest.slice(m.index + m[0].length);
					block = null;
					continue;
				}
				const comment = rest.indexOf('<!--');
				const open = /<(nowiki|pre|syntaxhighlight|source|math)\b[^>]*?(\/?)>/i.exec(rest);
				const openAt = open ? open.index : -1;
				if (comment !== -1 && (openAt === -1 || comment < openAt)) {
					visible += rest.slice(0, comment);
					rest = rest.slice(comment + 4);
					inComment = true;
					continue;
				}
				if (open) {
					visible += rest.slice(0, openAt);
					rest = rest.slice(openAt + open[0].length);
					if (!open[2] && BLOCKS.includes(open[1].toLowerCase())) block = open[1].toLowerCase();
					visible += '\u0000'; // a block inside the line: not a plain heading line
					continue;
				}
				visible += rest;
				rest = '';
			}
			const m = /^(=+)(.+?)(=+)\s*$/.exec(visible);
			if (!m || visible.includes('\u0000')) return;
			const level = Math.min(m[1].length, m[3].length, 6);
			// Unequal runs: the extra '=' belong to the text (MediaWiki does the same)
			const inner = '='.repeat(m[1].length - level) + m[2] + '='.repeat(m[3].length - level);
			const label = this.cleanText(inner);
			if (!label) return;
			items.push({ level, text: label, line: i + 1 });
		});
		return items;
	},

	cleanText(text) {
		return String(text)
			.replace(/<!--[\s\S]*?-->/g, '')
			.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
			.replace(/\[(?:https?:)?\/\/[^\s\]]+\s+([^\]]*)\]/g, '$1')
			.replace(/'{2,}/g, '')
			.replace(/<[^>]+>/g, '')
			.replace(/&nbsp;/g, ' ')
			.replace(/\s+/g, ' ')
			.trim();
	},

	parents(items) {
		const result = [];
		const stack = []; // indexes of open ancestors
		items.forEach((item, i) => {
			while (stack.length && items[stack[stack.length - 1]].level >= item.level) stack.pop();
			result.push(stack.length ? stack[stack.length - 1] : -1);
			stack.push(i);
		});
		return result;
	},

	chain(items, index) {
		if (index < 0 || index >= items.length) return [];
		const parents = this.parents(items);
		const result = [];
		for (let i = index; i !== -1; i = parents[i]) result.unshift(i);
		return result;
	},

	siblings(items, index) {
		const parents = this.parents(items);
		const parent = index < 0 ? -1 : parents[index];
		return parents.map((p, i) => (p === parent ? i : -1)).filter((i) => i !== -1);
	},

	/**
	 * The heading of the wikitext (fromWikitext items) that a heading of the rendered
	 * page (shown items, index) comes from: the same level and text, counting repeats
	 * ("Notes" twice); else, when both have as many headings, the same position.
	 * @returns {number} index into wikiItems, -1 if not found (a heading made by a template)
	 */
	matchHeading(wikiItems, shownItems, index) {
		const norm = (s) => String(s).toLowerCase().replace(/[\s_]+/g, ' ').trim();
		const target = shownItems[index];
		if (!target) return -1;
		const key = (item) => item.level + '|' + norm(item.text);
		const nth = shownItems.slice(0, index).filter((it) => key(it) === key(target)).length;
		const same = wikiItems.map((it, i) => (key(it) === key(target) ? i : -1)).filter((i) => i !== -1);
		if (same[nth] !== undefined) return same[nth];
		if (wikiItems.length === shownItems.length) return index;
		return -1;
	},

	/**
	 * Wikitext of the k-th heading's section: from its heading line up to the next
	 * heading of the same or a higher level (subsections included, like MediaWiki's
	 * section editing).
	 */
	sectionText(text, items, k) {
		const lines = String(text || '').split('\n');
		const start = items[k].line - 1;
		let end = lines.length;
		for (let j = k + 1; j < items.length; j++) {
			if (items[j].level <= items[k].level) {
				end = items[j].line - 1;
				break;
			}
		}
		return lines.slice(start, end).join('\n').replace(/\s+$/, '') + '\n';
	}
};
