// Supplementing a Korean page with the content of another Wikipedia's page, as pure
// functions (tested in frontend/tests/v2/supplement-text.test.js). Used by 59-supplement.js.
//
// The model never writes the Korean page itself. It gets the page cut into numbered blocks
// (numbered) and answers only with pieces to add, each naming the block it follows (parse).
// merge() puts them in. So everything that was in the page stays as it was written, except:
//   - footnotes: the content or the name of one that the translation has too (mergeRefs)
//   - categories written twice in the page: one of them stays
//
//   <addition after="P12">…wikitext…</addition>
//   <conflict at="P5">what the two pages say differently</conflict>   (shown to the user only)
//   <footnotes>…</footnotes>   from the server: footnotes that lost their content

WV.supplementText = {
	// Text in which markup means nothing
	OPAQUE: '<!--[\\s\\S]*?(?:-->|$)|<(nowiki|pre|syntaxhighlight|source|math|chem|score|timeline)\\b[^>]*?(?:\\/>|>[\\s\\S]*?<\\/\\1\\s*>)',
	// As in MediaWiki, the tag ends at the first ">" and the footnote at the first "</ref>"
	REF: '<ref(?=[\\s/>])(?:[^>]*\\/>|[^>]*>[\\s\\S]*?<\\/ref\\s*>)',
	FILE_LINK: /^\[\[\s*(?:파일|그림|File|Image)\s*:\s*([^|\]]+)/i,
	// Lists of footnotes: {{각주}}, {{Reflist}}, <references />
	REFLIST: /\{\{\s*(?:각주|각주[ _]목록|주석|[Rr]eflist|[Rr]eferences)\s*(?:\|[^{}]*)?\}\}|<references\b[^>]*\/>/g,
	SORTKEY: /\{\{\s*(?:기본정렬|DEFAULTSORT|DEFAULTSORTKEY|DEFAULTCATEGORYSORT)\s*:[^{}]*\}\}/gi,
	// Templates a page has once, whatever their parameters are
	SINGLE_TEMPLATE: /정보$|^정보상자|^infobox|^전거 통제$|^authority control$|^위키공용|^공용|^commons|^자매 프로젝트|^짧은 설명$|^short description$|^좌표$|^coord$|^토막글|토막글$|-stub$/i,
	SFN: /\{\{\s*(?:sfnp?|sfnmp?|harvnb|harvp?)\s*\|/i,
	// Sections at the end of a page in their usual order, other names for each
	END_SECTIONS: [
		['같이 보기', '함께 보기'],
		['내용주', '주해'],
		['각주', '주석', '출처', '참조'],
		['참고 문헌', '참고문헌', '참고 자료'],
		['외부 링크', '바깥 고리', '외부 연결']
	],

	// --- Reading wikitext ---

	/**
	 * Balanced constructs that must not be cut: templates, tables, links, tags, comments.
	 * An opening without its end protects nothing.
	 * @returns {{start: number, end: number, kind: string}[]} the outermost ones, in order
	 */
	ranges(text) {
		const token = new RegExp(this.OPAQUE + '|' + this.REF +
			'|\\{\\{|\\}\\}|(?<![^\\n])[ \\t:]*\\{\\||(?<![^\\n])[ \\t]*\\|\\}(?!\\})|\\[\\[|\\]\\]|<(\\/?)([a-z][a-z0-9]*)\\b[^<>]*?(\\/?)>', 'gi');
		const all = [];
		const stack = [];
		const close = (kind, end) => {
			for (let i = stack.length - 1; i >= 0; i--) {
				if (stack[i].kind !== kind) continue;
				all.push({ start: stack[i].start, end, kind });
				stack.length = i;
				return;
			}
		};
		let m;
		while ((m = token.exec(text)) !== null) {
			if (!m[0]) {
				token.lastIndex++;
				continue;
			}
			const t = m[0].trim();
			const end = m.index + m[0].length;
			if (/^(?:<!--|<ref[\s/>])/i.test(t) || m[1]) all.push({ start: m.index, end, kind: 'whole' });
			else if (t === '{{' || t === '[[') stack.push({ kind: t, start: m.index });
			else if (t === '}}') close('{{', end);
			else if (t === ']]') close('[[', end);
			else if (/\{\|$/.test(t)) stack.push({ kind: '{|', start: m.index });
			else if (t === '|}') close('{|', end);
			else if (m[3] && !m[4]) {
				if (m[2]) close('<' + m[3].toLowerCase(), end);
				else stack.push({ kind: '<' + m[3].toLowerCase(), start: m.index });
			}
		}
		all.sort((a, b) => a.start - b.start || b.end - a.end);
		const outer = [];
		all.forEach((r) => {
			if (!outer.length || r.start >= outer[outer.length - 1].end) outer.push(r);
		});
		return outer;
	},

	/** Lines that do not end inside a construct: [{ start, end }] without the line break */
	lines(text) {
		const ranges = this.ranges(text);
		const out = [];
		let start = 0;
		let r = 0;
		for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) {
			while (r < ranges.length && ranges[r].end <= at) r++;
			if (r < ranges.length && ranges[r].start <= at) continue;
			out.push({ start, end: at });
			start = at + 1;
		}
		out.push({ start, end: text.length });
		return out;
	},

	/** What a line is: 'heading', 'cat' (categories, sort key), 'tpl' (only templates) or 'text' */
	lineKind(line, ctx) {
		if (/^=+[^=\n].*=+\s*$/.test(line.replace(/<!--[\s\S]*?-->/g, ''))) return 'heading';
		const comments = line.replace(/<!--[\s\S]*?-->/g, '');
		let rest = comments.replace(this.SORTKEY, '');
		WV.categoryText.links(rest, ctx).reverse().forEach((l) => { rest = rest.slice(0, l.start) + rest.slice(l.end); });
		if (comments.trim() && !rest.trim()) return 'cat';
		if (/^\s*\{\{/.test(rest)) {
			let left = rest;
			this.ranges(rest).filter((r) => r.kind === '{{').reverse()
				.forEach((r) => { left = left.slice(0, r.start) + left.slice(r.end); });
			if (!left.trim()) return 'tpl';
		}
		return 'text';
	},

	/**
	 * The blocks of a text: headings, paragraphs, lists, tables, templates.
	 * @returns {{start: number, end: number, kind: string, level?: number, title?: string}[]}
	 */
	blocks(text, ctx) {
		const out = [];
		let open = null;
		this.lines(text).forEach(({ start, end }) => {
			const line = text.slice(start, end);
			if (!line.trim()) { open = null; return; }
			const kind = this.lineKind(line, ctx);
			const stop = start + line.trimEnd().length;
			if (open && kind !== 'heading' && open.kind === kind) {
				open.end = stop;
				return;
			}
			const block = { start, end: stop, kind };
			if (kind === 'heading') {
				const m = /^(=+)(.+?)(=+)\s*$/.exec(line.replace(/<!--[\s\S]*?-->/g, '').trim());
				block.level = Math.min(m[1].length, m[3].length, 6);
				block.title = WV.outlineParse.cleanText(m[2]);
			}
			out.push(block);
			open = kind === 'heading' ? null : block;
		});
		return out;
	},

	/** The page as the model gets it: <<P1>> before every block, without the footnotes */
	numbered(text, ctx) {
		return this.blocks(text, ctx).map((b, i) => {
			let piece = text.slice(b.start, b.end);
			this.refs(piece).reverse().forEach((r) => { piece = piece.slice(0, r.start) + piece.slice(r.end); });
			return '<<P' + (i + 1) + '>>\n' + piece;
		}).join('\n\n');
	},

	/**
	 * The model's answer. A last addition without its end (the answer was cut off) is left out.
	 * @returns {{additions: {after: number, text: string}[], conflicts: {at: number, text: string}[],
	 *   footnotes: string, none: boolean}} none: it says that there is nothing to add
	 */
	parse(answer) {
		const all = (tag, attr) => [...answer.matchAll(new RegExp(
			'<' + tag + '\\s+' + attr + '\\s*=\\s*["\']?\\s*P?(\\d+)\\s*["\']?\\s*>((?:(?!<' + tag + '\\s)[\\s\\S])*?)<\\/' + tag + '\\s*>', 'gi'))];
		return {
			additions: all('addition', 'after').map((m) => ({ after: Number(m[1]), text: m[2].trim() })).filter((a) => a.text),
			conflicts: all('conflict', 'at').map((m) => ({ at: Number(m[1]), text: m[2].replace(/\s+/g, ' ').trim() })).filter((c) => c.text),
			footnotes: [...answer.matchAll(/<footnotes>([\s\S]*?)<\/footnotes>/gi)].map((m) => m[1]).join('\n'),
			none: /<nothing\s*\/?>/i.test(answer)
		};
	},

	// --- Footnotes ---

	/** The <ref> tags of a text: [{ start, end, raw, open, inner: null when it has no content, name, group, key }] */
	refs(text) {
		const attribute = (open, name) => {
			const m = new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(open.replace(/\/?>$/, ' >'));
			return m ? (m[1] || m[2] || m[3] || '').replace(/[\s_]+/g, ' ').trim() : '';
		};
		return [...text.matchAll(new RegExp(this.OPAQUE + '|' + this.REF, 'gi'))].filter((m) => /^<ref[\s/>]/i.test(m[0])).map((m) => {
			const raw = m[0];
			const open = raw.slice(0, raw.indexOf('>') + 1);
			const inner = open.endsWith('/>') ? '' : raw.slice(open.length).replace(/<\/ref\s*>$/i, '');
			const name = attribute(open, 'name');
			const group = attribute(open, 'group');
			return {
				start: m.index, end: m.index + raw.length, raw, open,
				inner: inner.trim() ? inner : null, name, group, key: name ? group + '\n' + name : null
			};
		});
	},

	normalizeUrl(url) {
		let u = url.replace(/&amp;/g, '&').replace(/[.,;)]+$/, '');
		const archived = /^https?:\/\/web\.archive\.org\/(?:web\/)?\d+[a-z_]*\/(.+)$/i.exec(u);
		if (archived) u = archived[1];
		u = u.replace(/^(?:https?:)?\/\//i, '').replace(/^www\./i, '').replace(/#(?!!).*$/, '');
		const slash = u.search(/[/?]/);
		u = slash === -1 ? u.toLowerCase() : u.slice(0, slash).toLowerCase() + u.slice(slash);
		return u.replace(/([?&])utm_[a-z]+=[^&]*/gi, '$1').replace(/&{2,}/g, '&').replace(/\?&/, '?').replace(/[?&/]+$/, '');
	},

	/** What a footnote cites: { norm, dois, urls, isbns, pages } */
	citation(inner) {
		const text = inner.replace(/<!--[\s\S]*?-->/g, '');
		const params = [...text.matchAll(/\|\s*([^=|{}[\]]+?)\s*=\s*([^|{}]*)/g)].map((m) => [m[1].toLowerCase(), m[2].trim()]);
		const dois = new Set([...text.matchAll(/\b10\.\d{4,9}\/[^\s|}\]<>"]+/g)].map((m) => m[0].toLowerCase().replace(/[.,;)]+$/, '')));
		const urls = new Set();
		// (the address inside an archive's address is not a second one)
		for (const m of text.matchAll(/(\|\s*[^=|{}[\]]+?\s*=\s*)?(https?:\/\/[^\s|}\]<>"]+)/gi)) {
			if (/archive|보존|보관/i.test(m[1] || '') || /\/\/(?:archive\.(?:today|is|ph|org\/wayback)|(?:dx\.)?doi\.org\/)/i.test(m[2])) continue;
			urls.add(this.normalizeUrl(m[2]));
		}
		// ISBN-10 and ISBN-13 of one book have the same nine digits in the middle
		const isbns = new Set([...text.matchAll(/isbn(?:\s*=|\s*\||[\s:]*)\s*((?:97[89][- ]?)?(?:\d[- ]?){9}[\dXx])/gi)]
			.map((m) => m[1].replace(/[- ]/g, '')).map((n) => (n.length === 13 ? n.slice(3, 12) : n.slice(0, 9))));
		const named = params.filter(([k, v]) => v && /^(?:pages?|pp?|at|loc|쪽|페이지|위치)$/.test(k)).map(([, v]) => v);
		const loose = [...text.matchAll(/\bpp?\.\s*(\d+(?:\s*[-–—]\s*\d+)?)|(\d+(?:\s*[-–—]\s*\d+)?)\s*쪽/g)].map((m) => m[1] || m[2]);
		const pages = [...new Set((named.length ? named : loose)
			.map((p) => p.replace(/[–—]/g, '-').replace(/\bpp?\.|쪽|\s/g, '')))].sort().join(',');
		return { norm: text.replace(/[\s_]+/g, ' ').replace(/\s*([|=])\s*/g, '$1').trim(), dois, urls, isbns, pages };
	},

	/**
	 * Do two footnotes cite the same source? Only what can be compared counts (DOI, address,
	 * ISBN): when in doubt the answer is no, and both footnotes stay.
	 * strict: also the same pages (footnotes with different names)
	 */
	sameSource(a, b, strict = false) {
		if (a.norm === b.norm) return true;
		if (a.pages !== b.pages && (strict || (a.pages && b.pages))) return false;
		const same = (x, y) => x.size > 0 && x.size === y.size && [...x].every((v) => y.has(v));
		if (a.dois.size && b.dois.size) return same(a.dois, b.dois);
		if (a.isbns.size && b.isbns.size) return same(a.isbns, b.isbns);
		return same(a.urls, b.urls);
	},

	/**
	 * Makes the footnotes of the additions fit those of the page:
	 *   same name, same source            the translation's content, once
	 *   same name, another source         the addition's footnote gets a new name (":0" → "en-0")
	 *   another name (or none), same source   the page's footnote is used
	 *   a name whose content is missing   its content comes back; without any it is taken out
	 * @param {string} base the page
	 * @param {string[]} pieces the additions, in the order of the page
	 * @param {{definitions: string[], source: string, lang: string}} from where lost contents
	 *   are looked for: definitions first, then the untranslated source page
	 * @returns {{pieces: string[], edits: {start, end, text}[], stats: Object}} edits: of base
	 */
	mergeRefs(base, pieces, { definitions = [], source = '', lang = 'src' } = {}) {
		const stats = { replaced: 0, unified: 0, renamed: 0, untranslated: 0, dropped: 0 };
		const edits = new Map(); // the page's footnote → { start, end, text }
		const own = this.refs(base);
		const names = new Set(own.map((r) => r.name).filter(Boolean));
		const ownKeys = new Set(own.map((r) => r.key).filter(Boolean));
		const contents = own.filter((r) => r.inner !== null).map((r) => ({ ref: r, cite: this.citation(r.inner), name: r.name }));
		const byKey = new Map();
		contents.forEach((c) => { if (c.ref.key && !byKey.has(c.ref.key)) byKey.set(c.ref.key, c); });

		const collect = (texts) => {
			const map = new Map();
			texts.forEach((t) => this.refs(t).forEach((r) => { if (r.key && r.inner !== null && !map.has(r.key)) map.set(r.key, r.inner); }));
			return map;
		};
		const translated = collect([...pieces, ...definitions]);
		const untranslated = collect([source]);
		const used = pieces.map((p) => this.refs(p));
		used.flat().forEach((r) => { if (r.name && !ownKeys.has(r.key)) names.add(r.name); });

		const unique = (name) => {
			const stem = (lang + '-' + name.replace(/^:+/, '').replace(/["<>]/g, '')).trim();
			let result = stem;
			for (let n = 2; names.has(result); n++) result = stem + '-' + n;
			names.add(result);
			return result;
		};
		const tag = (name, group, inner) => '<ref' + (group ? ' group="' + group + '"' : '') + ' name="' + name + '"' +
			(inner === null ? ' />' : '>' + inner + '</ref>');
		/** The page's footnote, which gets a name if it has none */
		const nameOf = (c, wanted) => {
			if (!c.name) {
				c.name = wanted || unique('ref');
				names.add(c.name);
				const { start, end, raw } = c.ref;
				edits.set(c.ref, { start, end, text: '<ref name="' + c.name + '"' + raw.slice(4) });
			}
			return c.name;
		};
		const counterpart = (cite, group) => contents.find((c) => c.ref.group === group && this.sameSource(c.cite, cite, true));

		const plan = new Map(); // key of an addition's footnote → { name, inner: content still to be written, or null }
		const planFor = (r) => {
			if (plan.has(r.key)) return plan.get(r.key);
			let inner = translated.get(r.key);
			if (inner === undefined && untranslated.has(r.key)) {
				inner = untranslated.get(r.key);
				stats.untranslated++;
			}
			let result;
			if (inner === undefined) {
				stats.dropped++;
				result = null;
			} else {
				const cite = this.citation(inner);
				const ours = byKey.get(r.key);
				const other = ours && this.sameSource(ours.cite, cite) ? null : counterpart(cite, r.group);
				if (ours && !other && this.sameSource(ours.cite, cite)) {
					if (ours.cite.norm === cite.norm) {
						stats.unified++;
					} else {
						stats.replaced++;
						edits.set(ours.ref, { start: ours.ref.start, end: ours.ref.end, text: ours.ref.open + inner + '</ref>' });
					}
					result = { name: r.name, inner: null };
				} else if (other) {
					stats.unified++;
					result = { name: nameOf(other, ownKeys.has(r.key) ? '' : r.name), inner: null };
				} else if (ownKeys.has(r.key)) {
					stats.renamed++;
					result = { name: unique(r.name), inner };
				} else {
					result = { name: r.name, inner };
				}
			}
			plan.set(r.key, result);
			return result;
		};

		const out = pieces.map((piece, i) => {
			let text = '';
			let pos = 0;
			used[i].forEach((r) => {
				let written = r.raw;
				if (!r.key) {
					const other = r.inner !== null && counterpart(this.citation(r.inner), r.group);
					if (other) {
						stats.unified++;
						written = tag(nameOf(other, ''), r.group, null);
					}
				} else {
					const p = planFor(r);
					written = p ? tag(p.name, r.group, p.inner) : '';
					if (p) p.inner = null;
				}
				text += piece.slice(pos, r.start) + written;
				pos = r.end;
			});
			return text + piece.slice(pos);
		});
		return { pieces: out, edits: [...edits.values()], stats };
	},

	// --- What an addition may hold ---

	normalize(text) {
		let out = text.replace(/<!--[\s\S]*?-->/g, '');
		this.refs(out).reverse().forEach((r) => { out = out.slice(0, r.start) + out.slice(r.end); });
		return out.replace(/[\s_]+/g, ' ').trim();
	},

	/** What a list item links to, when it is only a link: '[[' + title, '{{' + template or an address; else null */
	itemKey(line) {
		const m = /^[*#:]+\s*(.*)$/.exec(line.trim());
		if (!m) return null;
		const page = /^\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]\s*$/.exec(m[1]);
		if (page) return '[[' + page[1].replace(/[\s_]+/g, ' ').trim();
		if (/^\{\{[^{}]*\}\}\s*$/.test(m[1])) {
			const name = this.templateName(m[1]);
			return this.SINGLE_TEMPLATE.test(name) ? '{{' + name.toLowerCase() : null;
		}
		const site = /^(?:\{\{[^{}]*\}\}\s*)*\[(https?:\/\/[^\s\]]+)/i.exec(m[1]);
		return site ? this.normalizeUrl(site[1]) : null;
	},

	templateName(text) {
		const m = /^\s*\{\{\s*([^|{}<>]+)/.exec(text);
		return m ? m[1].replace(/[\s_]+/g, ' ').trim().replace(/^(?:틀|template)\s*:\s*/i, '') : '';
	},

	/** What the page has already, for filter() */
	contentsOf(base, ctx) {
		const blocks = this.blocks(base, ctx);
		const templates = this.ranges(base).filter((r) => r.kind === '{{').map((r) => this.templateName(base.slice(r.start, r.end)));
		return {
			blocks: new Set(blocks.filter((b) => b.kind !== 'heading').map((b) => this.normalize(base.slice(b.start, b.end)))),
			items: new Set(base.split('\n').map((l) => this.itemKey(l)).filter(Boolean)),
			templates: new Set(templates.map((t) => t.toLowerCase())),
			infobox: templates.some((t) => /정보$|^정보상자|^infobox/i.test(t)),
			reflists: new Set((base.match(this.REFLIST) || []).map((t) => this.reflistGroup(t))),
			hasRefList: /<references\b/i.test(base) || /\{\{\s*(?:각주|[Rr]eflist)\b/.test(base),
			flat: base.replace(/_/g, ' ')
		};
	},

	reflistGroup(text) {
		const m = /group\s*=\s*["']?([^"'|}/>]+)/i.exec(text);
		return m ? m[1].trim() : '';
	},

	/** An addition without what the page has already, and without categories and sort keys */
	filter(text, has, ctx, cleanup = (t) => t) {
		let out = text;
		WV.categoryText.links(out, ctx).reverse().forEach((l) => { out = WV.categoryText.cut(out, l.start, l.end); });
		out = cleanup(out.replace(this.SORTKEY, ''));
		out = out.replace(this.REFLIST, (m) => {
			const group = this.reflistGroup(m);
			return has.reflists.has(group) || (!group && has.hasRefList) ? '' : m;
		});
		this.ranges(out).filter((r) => r.kind === '[[').reverse().forEach((r) => {
			const file = this.FILE_LINK.exec(out.slice(r.start, r.end));
			if (file && has.flat.includes(file[1].replace(/_/g, ' ').trim())) out = WV.categoryText.cut(out, r.start, r.end);
		});
		const keep = [];
		this.blocks(out, ctx).forEach((b) => {
			let piece = out.slice(b.start, b.end);
			if (b.kind !== 'heading' && has.blocks.has(this.normalize(piece))) return;
			if (b.kind === 'tpl') {
				piece = this.ranges(piece).filter((r) => r.kind === '{{').map((r) => piece.slice(r.start, r.end)).filter((t) => {
					const name = this.templateName(t);
					if (has.blocks.has(this.normalize(t))) return false;
					if (has.infobox && /정보$|^정보상자|^infobox/i.test(name)) return false;
					return !(this.SINGLE_TEMPLATE.test(name) && has.templates.has(name.toLowerCase()));
				}).join('\n');
			} else if (b.kind === 'text') {
				piece = this.lines(piece).map((l) => piece.slice(l.start, l.end))
					.filter((l) => { const key = this.itemKey(l); return !key || !has.items.has(key); }).join('\n');
			}
			if (piece.trim()) keep.push(piece.trimEnd());
		});
		return keep.join('\n\n');
	},

	// --- Where additions go ---

	/** A text as sections: { text: what is before the first heading, children: [{ level, title, heading, text, children }] } */
	tree(text, ctx) {
		const root = { level: 0, text: [], children: [] };
		const stack = [root];
		this.blocks(text, ctx).forEach((b) => {
			const piece = text.slice(b.start, b.end);
			if (b.kind !== 'heading') {
				stack[stack.length - 1].text.push(piece);
				return;
			}
			while (stack[stack.length - 1].level >= b.level) stack.pop();
			const node = { level: b.level, title: b.title, heading: piece, text: [], children: [] };
			stack[stack.length - 1].children.push(node);
			stack.push(node);
		});
		const finish = (node) => {
			node.text = node.text.join('\n\n');
			node.children.forEach(finish);
			node.children = node.children.filter((c) => c.text || c.children.length); // a heading alone adds nothing
		};
		finish(root);
		return root;
	},

	serialize(node) {
		return [node.heading, node.text, ...node.children.map((c) => this.serialize(c))].filter(Boolean).join('\n\n');
	},

	endSection(title) {
		return this.END_SECTIONS.findIndex((names) => names.includes(title));
	},

	sameTitle(a, b) {
		const norm = (s) => s.toLowerCase().replace(/[\s_]+/g, '');
		const end = this.endSection(a);
		return norm(a) === norm(b) || (end !== -1 && end === this.endSection(b));
	},

	/** Finds places among the blocks of the page; a place is the index of the block it is after (-1: the top) */
	placer(base, ctx) {
		const blocks = this.blocks(base, ctx);
		const heading = (i) => blocks[i].kind === 'heading';
		const next = (from, level) => { // the next heading of this level or a higher one
			for (let i = from; i < blocks.length; i++) if (heading(i) && blocks[i].level <= level) return i;
			return blocks.length;
		};
		const isEnd = (i) => heading(i) && blocks[i].level === 2 && this.endSection(blocks[i].title) !== -1;
		// The sections at the end: the first of them that only others of them follow
		let endFrom = blocks.length;
		for (let i = blocks.length - 1; i >= 0; i--) {
			if (!heading(i) || blocks[i].level > 2) continue;
			if (!isEnd(i)) break;
			endFrom = i;
		}
		// Categories and, after those sections, the templates before them (navigation boxes)
		let tail = blocks.length;
		while (tail > 0 && blocks[tail - 1].kind === 'cat') tail--;
		while (tail > endFrom + 1 && ['tpl', 'cat'].includes(blocks[tail - 1].kind) &&
			!new RegExp(this.REFLIST.source).test(base.slice(blocks[tail - 1].start, blocks[tail - 1].end))) tail--;
		const bodyEnd = Math.min(endFrom, tail);
		const inserts = [];
		const add = (after, text, level) => { if (text) inserts.push({ after: Math.min(after, tail - 1), text, level, order: inserts.length }); };

		const placeText = (k, text) => {
			let at = k;
			const first = next(0, 6);
			if (at < first) {
				// Not before the introduction: behind the templates and pictures on top
				const intro = blocks.findIndex((b, i) => i < first && b.kind === 'text' &&
					!/^\[\[\s*(?:파일|그림|File|Image)\s*:.*\]\]$/i.test(base.slice(b.start, b.end)));
				at = Math.max(at, intro === -1 ? first - 1 : intro);
			}
			// Nothing but footnotes goes into their section
			let section = at;
			while (section >= 0 && !(heading(section) && blocks[section].level <= 2)) section--;
			if (section >= endFrom && this.endSection(blocks[section].title) === 2) at = bodyEnd - 1;
			add(at, text, 0);
		};

		const placeSection = (k, node, from, to) => {
			// from, to: the section of the page it belongs in
			let same = -1;
			for (let i = Math.max(from, 0); i < to; i++) {
				if (heading(i) && blocks[i].level === node.level && this.sameTitle(blocks[i].title, node.title)) { same = i; break; }
			}
			if (same !== -1) {
				const end = next(same + 1, node.level);
				if (node.text) add(Math.min(next(same + 1, 6), end) - 1, node.text, 0);
				node.children.forEach((c) => placeSection(end - 1, c, same + 1, end));
				return;
			}
			const text = this.serialize(node);
			const kind = node.level === 2 ? this.endSection(node.title) : -1;
			if (kind !== -1) {
				let at = tail;
				for (let i = endFrom; i < tail; i++) if (isEnd(i) && this.endSection(blocks[i].title) > kind) { at = i; break; }
				add(at - 1, text, node.level);
				return;
			}
			// Behind the section it would otherwise cut in two
			let at = Math.min(next(Math.max(k, -1) + 1, node.level), to) - 1;
			if (node.level <= 2) at = Math.min(at, bodyEnd - 1);
			add(at, text, node.level);
		};

		return {
			count: blocks.length,
			place: (after, node) => {
				const k = after - 1;
				if (node.text) placeText(k, node.text);
				node.children.forEach((c) => {
					let from = Math.min(k, blocks.length - 1);
					while (from >= 0 && !(heading(from) && blocks[from].level < c.level)) from--;
					if (c.level <= 2) placeSection(k, c, 0, blocks.length);
					else placeSection(k, c, from + 1, from === -1 ? next(0, 6) : next(from + 1, blocks[from].level));
				});
			},
			// At one place: text first, then the deeper sections, so none ends up in another's
			inserts: () => inserts.sort((a, b) => a.after - b.after ||
				(a.level && b.level ? b.level - a.level : a.level - b.level) || a.order - b.order),
			blocks
		};
	},

	/** Puts the pieces (placer) and the edits of footnotes (mergeRefs) into the page */
	compose(base, blocks, inserts, edits) {
		const isItem = (line) => /^[*#:;]/.test(line);
		const changes = edits.map((e) => ({ ...e, insert: false }));
		for (let i = 0; i < inserts.length;) {
			const { after } = inserts[i];
			const block = blocks[after];
			let last = block ? base.slice(block.start, block.end) : '';
			let text = '';
			for (; i < inserts.length && inserts[i].after === after; i++) {
				const piece = inserts[i].text;
				const lastLine = last.slice(last.lastIndexOf('\n') + 1);
				// More items of a list stay in that list
				const list = isItem(piece) && isItem(lastLine) && piece[0] === lastLine[0];
				text += (last ? (list ? '\n' : '\n\n') : '') + piece;
				last = piece;
			}
			const at = block ? block.end : 0;
			const following = blocks[after + 1];
			if (following && !/\n[ \t]*\n/.test(base.slice(at, following.start))) text += block ? '\n' : '\n\n';
			changes.push({ start: at, end: at, text, insert: true });
		}
		changes.sort((a, b) => a.start - b.start || (a.insert ? -1 : 1));
		let out = '';
		let pos = 0;
		changes.forEach((c) => {
			out += base.slice(pos, c.start) + c.text;
			pos = c.end;
		});
		return out + base.slice(pos);
	},

	// --- Categories ---

	/**
	 * Adds categories the page does not have, however they are written there ([[Category:A|키]]),
	 * and takes out those written twice in it: one with a sort key stays, else the first.
	 * @param {string[]} names to add, with or without the namespace
	 * @param {string[]} present those the page is in already, also by its templates
	 * @returns {{text: string, added: string[], removed: number}}
	 */
	mergeCategories(text, names, present, ctx) {
		const ct = WV.categoryText;
		const links = ct.links(text, ctx);
		const stays = new Map();
		links.forEach((l) => {
			const other = stays.get(l.name);
			if (!other || (!other.key && l.key)) stays.set(l.name, l);
		});
		const twice = links.filter((l) => stays.get(l.name) !== l);
		twice.reverse().forEach((l) => { text = ct.cut(text, l.start, l.end); });
		const has = new Set([...stays.keys(), ...present.map((n) => ct.cleanName(n, ctx))]);
		const added = [];
		names.map((n) => ct.cleanName(n, ctx)).forEach((name) => {
			if (!name || has.has(name)) return;
			has.add(name);
			added.push(name);
			text = ct.insert(text, ct.link(name, '', ctx), ctx);
		});
		return { text, added, removed: twice.length };
	},

	/** Puts a template before the categories at the end */
	insertBeforeCategories(text, template, ctx) {
		const blocks = this.blocks(text, ctx);
		let i = blocks.length;
		while (i > 0 && blocks[i - 1].kind === 'cat') i--;
		const at = i < blocks.length ? blocks[i].start : text.length;
		const head = text.slice(0, at).trimEnd();
		return (head ? head + '\n\n' : '') + template + '\n' + (i < blocks.length ? '\n' + text.slice(at) : '');
	},

	/**
	 * The page with the additions of the model's answer.
	 * @param {Object} job base (the page's text), answer (parse()), source (text of the other
	 *   page), lang (its language), categories (Korean names of its categories), present
	 *   (categories the page is in), template (added before the categories, or null),
	 *   cleanup (for the additions), ctx (WV.categoryText.context of kowiki)
	 * @returns {{text: string, added: number, skipped: number, refs: Object, categories: string[],
	 *   removedCategories: number, sfn: boolean}} added: pieces put in; skipped: additions that
	 *   were not used (nothing new, or no such place)
	 */
	merge({ base, answer, source = '', lang, categories = [], present = [], template = null, cleanup, ctx }) {
		const placer = this.placer(base, ctx);
		const has = this.contentsOf(base, ctx);
		let skipped = 0;
		answer.additions.forEach((a) => {
			const node = a.after <= placer.count ? this.tree(this.filter(a.text, has, ctx, cleanup), ctx) : null;
			if (!node || (!node.text && !node.children.length)) skipped++;
			else placer.place(a.after, node);
		});
		const inserts = placer.inserts();
		const refs = this.mergeRefs(base, inserts.map((i) => i.text), {
			definitions: [...answer.additions.map((a) => a.text), answer.footnotes].map((t) => (cleanup ? cleanup(t) : t)), source, lang
		});
		inserts.forEach((insert, i) => { insert.text = refs.pieces[i]; });
		let text = this.compose(base, placer.blocks, inserts, refs.edits);
		if (template && inserts.length) text = this.insertBeforeCategories(text, template, ctx);
		const cats = this.mergeCategories(text, categories, present, ctx);
		return {
			text: cats.text, added: inserts.length, skipped, refs: refs.stats,
			categories: cats.added, removedCategories: cats.removed,
			sfn: inserts.some((i) => this.SFN.test(i.text))
		};
	}
};
