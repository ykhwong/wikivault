// Revisions and diffs drawn from the API.
//   WV.revisionDiff    the changes between two revisions (action=compare) as an element:
//                      펼치기 and the undo dialog of the 역사 tab (57-history.js)
//   WV.RevisionView    특수:차이/… and 특수:고유링크/… of other wikis, which cannot be framed
//                      here (another origin). kowiki's own are framed (56-special.js).

WV.revisionDiff = {
	/**
	 * @param {Object} params of action=compare: fromrev, torev (or torelative)
	 * @returns {Promise<{element: HTMLElement, info: Object}>} info: the rest of the answer
	 */
	async load(wiki, params) {
		mw.loader.load('mediawiki.diff.styles');
		// Side by side needs room
		const inline = WV.narrow.phone();
		const res = await WV.wiki.call(WV.wiki.api(wiki).get(Object.assign({
			action: 'compare',
			prop: 'diff|ids|title|user|timestamp|parsedcomment',
			difftype: inline ? 'inline' : 'table',
			formatversion: 2
		}, params)));
		const info = res.compare || {};
		return { element: this.draw(info.body, inline), info };
	},

	draw(body, inline) {
		if (!body) return WV.h('p', { class: 'wv2-hist-note' }, '두 판의 내용이 같습니다.');
		const table = WV.h('table', { class: 'diff diff-contentalign-left diff-editfont-monospace ' + (inline ? 'diff-type-inline' : 'diff-type-table') });
		// (diff HTML from the wiki itself)
		table.innerHTML = (inline ? '' : '<colgroup><col class="diff-marker"><col class="diff-content"><col class="diff-marker"><col class="diff-content"></colgroup>') +
			'<tbody>' + body + '</tbody>';
		return WV.h('div', { class: 'wv2-hist-diff' }, table);
	},

	/** Why a diff cannot be shown */
	error(e) {
		const text = { missingcontent: '숨겨진 판이라 내용을 볼 수 없습니다.', nosuchrevid: '그런 판이 없습니다.' }[e && e.code];
		return WV.h('p', { class: 'wv2-hist-note' }, text || '차이를 불러오지 못했습니다. (' + ((e && e.message) || e) + ')');
	}
};

WV.RevisionView = class {
	static accepts(wiki, parts) {
		if (WV.wiki.isHome(wiki)) return false;
		return parts.real === 'PermanentLink' ? /^\d+$/.test(parts.sub) : parts.real === 'Diff' && !!this.compareParams(parts.sub);
	}

	/** '1/2', '2', '2/prev', '2/cur' -> parameters of action=compare, or null */
	static compareParams(sub) {
		const m = /^(\d+)(?:\/(\d+|prev|next|cur))?$/.exec(sub);
		if (!m) return null;
		if (/^\d+$/.test(m[2] || '')) return { fromrev: m[1], torev: m[2] };
		return { fromrev: m[1], torelative: m[2] || 'prev' };
	}

	constructor(view, parts) {
		this.view = view;
		this.wiki = view.wiki;
		this.parts = parts;
	}

	render(panel) {
		this.page = WV.h('div', { class: 'wv2-wiki-page' }, WV.loading.bar());
		panel.append(WV.h('div', { class: 'wv2-special-body' }, this.page));
		this.page.addEventListener('click', (e) => WV.special.onLinkClick(e, this.wiki));
		const done = this.parts.real === 'Diff' ? this.showDiff() : this.showRevision();
		done.catch((e) => {
			console.warn('WikiVault v2: revision not shown', this.wiki, this.parts.sub, e);
			this.page.replaceChildren(WV.revisionDiff.error(e));
		});
	}

	link(text, real, sub) {
		const parts = { base: WV.special.title(this.wiki, real, sub), query: new URLSearchParams() };
		return WV.h('a', { href: WV.special.url(this.wiki, parts), dataset: { wv2Uri: WV.special.uri(this.wiki, real, sub) } }, text);
	}

	pageLink(title) {
		return WV.h('a', { href: WV.wikiUrl(this.wiki, title), dataset: { wv2Uri: WV.uri.wiki(this.wiki, title) } }, title);
	}

	when(iso) {
		return iso ? new Date(iso).toLocaleString('ko-KR', { dateStyle: 'long', timeStyle: 'short', hour12: false }) : '';
	}

	async showDiff() {
		const { element, info } = await WV.revisionDiff.load(this.wiki, WV.RevisionView.compareParams(this.parts.sub));
		const side = (which) => WV.h('div', null,
			info[which + 'revid'] ? this.link(this.when(info[which + 'timestamp']) + ' 판', 'PermanentLink', String(info[which + 'revid'])) : null,
			' ', info[which + 'user'] ? this.link(info[which + 'user'], 'Contributions', info[which + 'user']) : null, ' ',
			this.comment(info[which + 'parsedcomment']));
		const title = info.totitle || info.fromtitle || '';
		this.page.replaceChildren(
			WV.h('h1', { class: 'wv2-hist-title' }, '차이: ', this.pageLink(title), ' ', this.link('역사', 'History', title)),
			WV.h('div', { class: 'wv2-hist-sides' }, side('from'), side('to')),
			element);
	}

	comment(html) {
		if (!html) return null;
		const span = WV.h('span', { class: 'wv2-sp-comment' });
		span.innerHTML = '(' + html + ')'; // parsedcomment: HTML from the wiki
		WV.wikiHtml.absolutize(span, 'https://' + WV.wiki.host(this.wiki));
		return span;
	}

	async showRevision() {
		const api = WV.wiki.api(this.wiki);
		const revid = this.parts.sub;
		const [res, about] = await Promise.all([
			WV.wiki.call(api.get({
				action: 'parse', oldid: revid, prop: 'text|displaytitle|modules',
				disabletoc: 1, disableeditsection: 1, disablelimitreport: 1, formatversion: 2
			})),
			WV.wiki.call(api.get({
				action: 'query', revids: revid, prop: 'revisions|info', rvprop: 'ids|timestamp|user', formatversion: 2
			})).catch(() => null)
		]);
		const p = res.parse;
		const page = about && about.query && about.query.pages && about.query.pages[0];
		const rev = page && page.revisions && page.revisions[0];
		const body = WV.h('div');
		WV.wikiHtml.show(body, this.wiki, { title: p.title, displayTitle: p.displaytitle || p.title, html: p.text, moduleStyles: p.modulestyles || [] });
		this.page.replaceChildren(WV.h('div', { class: 'wv2-page-banner wv2-hist-old' }, WV.h('span', null,
			rev ? this.when(rev.timestamp) + (rev.user ? ', ' + rev.user : '') + '의 판입니다. ' : '옛 판입니다. ',
			rev && rev.parentid ? [this.link('이전 판과의 차이', 'Diff', rev.parentid + '/' + revid), ' · '] : null,
			page && page.lastrevid && String(page.lastrevid) !== revid ? [this.link('최신 판과의 차이', 'Diff', revid + '/' + page.lastrevid), ' · '] : null,
			this.link('역사', 'History', p.title), ' · ', this.pageLink(p.title))), body);
	}
};
