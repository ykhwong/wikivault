// Footnotes of a part of a page, as pure functions (tested in
// frontend/tests/v2/ref-text.test.js). Used by the partial translation (59-translate.js).
//   WV.refText.fill(part, page) -> { text, count }
//
// A part (a section, the lead) can use footnotes by name, <ref name="x"/>, whose content is
// elsewhere in the page: alone it shows an error for each. fill() gives them their content.

WV.refText = {
	// Tags of footnotes, and what hides them (comments, nowiki…). As in MediaWiki a tag ends
	// at the first ">" and a footnote at the first "</ref>"
	TOKEN: /<!--[\s\S]*?(?:-->|$)|<(nowiki|pre|math|chem|syntaxhighlight|source|score|timeline)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1\s*>)|<ref(?=[\s/>])(?:[^>]*\/>|[^>]*>[\s\S]*?<\/ref\s*>)/gi,

	attribute(tag, name) {
		const m = new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i')
			.exec(tag.replace(/\/?>$/, ' >'));
		return m ? (m[1] ?? m[2] ?? m[3]).trim() : '';
	},

	/** The named footnotes of a text, in order: [{ start, end, open, inner, group, name }]; inner '': only a use */
	named(text) {
		return [...String(text || '').matchAll(this.TOKEN)].filter((m) => /^<ref/i.test(m[0])).map((m) => {
			const open = m[0].slice(0, m[0].indexOf('>') + 1);
			return {
				start: m.index,
				end: m.index + m[0].length,
				open,
				inner: open.endsWith('/>') ? '' : m[0].slice(open.length).replace(/<\/ref\s*>$/i, '').trim(),
				group: this.attribute(open, 'group'),
				name: this.attribute(open, 'name')
			};
		}).filter((ref) => ref.name);
	},

	/**
	 * Gives the footnotes that part only names their content from the page, each at its
	 * first use. Those the page does not define either stay as they are.
	 * @returns {{text: string, count: number}} count: how many footnotes were filled
	 */
	fill(part, page) {
		const key = (ref, group = ref.group) => group + '\n' + ref.name;
		const refs = this.named(part);
		const done = new Set(refs.filter((ref) => ref.inner).map((ref) => key(ref)));
		if (refs.every((ref) => done.has(key(ref)))) return { text: part, count: 0 };
		const defined = new Map();
		this.named(page).forEach((ref) => {
			if (ref.inner && !defined.has(key(ref))) defined.set(key(ref), ref.inner);
		});
		let text = '';
		let pos = 0;
		let count = 0;
		refs.forEach((ref) => {
			if (done.has(key(ref))) return;
			// In <references group="x"> the definitions need not say their group
			const inner = defined.get(key(ref)) || defined.get(key(ref, ''));
			if (!inner) return;
			done.add(key(ref));
			count++;
			text += part.slice(pos, ref.start) + ref.open.replace(/\s*\/>$/, '>') + inner + '</ref>';
			pos = ref.end;
		});
		return { text: text + part.slice(pos), count };
	}
};
