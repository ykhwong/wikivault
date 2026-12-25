// Section headings for the outline (63-outline.js), as pure functions (tested in
// frontend/tests/v2/outline-parse.test.js).
//   WV.outlineParse.fromWikitext(text)  -> [{ level, text, line }] (line counted from 1)
//   WV.outlineParse.parents(items)      -> parent index of each item (-1: top level)
//   WV.outlineParse.chain(items, index) -> indexes from the top-level ancestor down to index
//   WV.outlineParse.siblings(items, index) -> indexes sharing index's parent
//   WV.outlineParse.matchHeading(wikiItems, shownItems, index) -> wikitext heading of a rendered one
//   WV.outlineParse.sectionText(text, items, k) -> wikitext of a section (for partial translation)
//   WV.outlineParse.leadText(text)      -> wikitext before the first heading (the same)
//   WV.outlineParse.findNumbered(items, target) -> index of the wiki's section number (edit links)
// Editing one section of a text (55-wiki-page.js):
//   splitSection(text, items, k)    -> { number, level, heading, before, text, after }
//   splitLead(text)                 -> the same of what is before the first heading, with lead: true
//   joinSection(section, text)      -> the whole text, with this text as the section's
//   resplitSection(section, text)   -> the same section of a newer whole text, or null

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
	},

	/**
	 * Wikitext before the first heading: the lead, with its infobox and hatnotes (the
	 * wiki's section 0). '' if there is none; the whole text if it has no headings.
	 */
	leadText(text) {
		const first = this.fromWikitext(text)[0];
		const lead = first ? String(text).split('\n').slice(0, first.line - 1).join('\n') : String(text || '');
		return lead.trim() ? lead.replace(/\s+$/, '') + '\n' : '';
	},

	/**
	 * The heading the wiki's section number (section=N of its edit links, counted from 1)
	 * stands for. The number decides, the level has to agree (the rendered text can differ:
	 * templates in the heading). transcluded: the wiki counted only what other pages get
	 * of this one (<noinclude>), so the name goes first.
	 * @param {{number: number, level: number, text: string, transcluded: boolean}} target
	 * @returns {number} index into items, -1 if not found
	 */
	findNumbered(items, target) {
		const k = target.number - 1;
		const agrees = !!items[k] && items[k].level === target.level;
		if (agrees && (!target.transcluded || items[k].text === target.text)) return k;
		const named = this.matchHeading(items, [target], 0);
		return named === -1 && agrees ? k : named;
	},

	/**
	 * Cuts a text into the k-th heading's section (subsections included, as in the wiki's
	 * section editing) and what is around it. Blank lines after the section belong to after.
	 * before + text + after is the text again; number: the wiki's section number.
	 */
	splitSection(text, items, k) {
		const lines = text.split('\n');
		const start = lines.slice(0, items[k].line - 1).reduce((sum, line) => sum + line.length + 1, 0);
		let end = text.length;
		const next = items.slice(k + 1).find((item) => item.level <= items[k].level);
		if (next) end = start + lines.slice(items[k].line - 1, next.line - 1).join('\n').length;
		const inner = text.slice(start, end).replace(/\s+$/, '');
		return {
			number: k + 1,
			level: items[k].level,
			heading: items[k].text,
			before: text.slice(0, start),
			text: inner,
			after: text.slice(start + inner.length)
		};
	},

	/** The lead (see leadText()) as a section to edit: the wiki's number 0, without a heading of its own */
	splitLead(text) {
		const first = this.fromWikitext(text)[0];
		const lead = first ? text.split('\n').slice(0, first.line - 1).join('\n') : text;
		const inner = lead.replace(/\s+$/, '');
		return { lead: true, number: 0, level: 0, heading: '도입부', before: '', text: inner, after: text.slice(inner.length) };
	},

	/** The whole text with the section replaced; an emptied section leaves no blank lines behind */
	joinSection(section, text) {
		const inner = text.replace(/\s+$/, '');
		// A lead written where there was none (any more): the first heading stays on its own line
		if (section.lead && inner && section.after && !section.after.startsWith('\n')) return inner + '\n\n' + section.after;
		return section.before + (inner ? inner + section.after : section.after.replace(/^\s*\n/, ''));
	},

	/**
	 * The same section in a text that was changed elsewhere (in the visual editor, by saving):
	 * what is between the unchanged surroundings, else the heading of that name.
	 * @returns {Object|null} as splitSection(); number: null when it does not start with a
	 *   heading any more. null: not found
	 */
	resplitSection(section, text) {
		const items = this.fromWikitext(text);
		const { before, after } = section;
		if (text.length >= before.length + after.length && text.startsWith(before) && text.endsWith(after)) {
			const inner = text.slice(before.length, text.length - after.length).replace(/\s+$/, '');
			if (section.lead) return Object.assign({}, section, { text: inner, after: text.slice(inner.length) });
			const k = items.findIndex((item) => item.line === before.split('\n').length);
			return {
				number: k === -1 ? null : k + 1,
				level: k === -1 ? section.level : items[k].level,
				heading: k === -1 ? section.heading : items[k].text,
				before,
				text: inner,
				after: text.slice(before.length + inner.length)
			};
		}
		if (section.lead) return this.splitLead(text);
		const same = (item) => item && item.level === section.level && item.text === section.heading;
		const found = items.filter(same);
		const k = same(items[section.number - 1]) ? section.number - 1
			: found.length === 1 ? items.indexOf(found[0]) : -1;
		return k === -1 ? null : this.splitSection(text, items, k);
	}
};
