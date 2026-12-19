// Rendered HTML of wiki pages (action=parse).
//   WV.wikiHtml        renders a page (or a preview) into an element; used by the
//                      wiki page tab (54-wiki-page.js) and the preview tab
//   WV.PreviewView     the explorer's preview tab (wv://preview), reused for every
//                      selection, shown in italics, never kept in the URL hash
// Parsed HTML comes from the wiki itself (already sanitized by MediaWiki). Links in it
// are relative to that wiki; they are made absolute, and wiki links open as tabs.

WV.wikiHtml = {
	/**
	 * Renders a page into container. Returns the parse result (null if missing).
	 * Later calls on the same container win over slower earlier ones.
	 */
	async render(container, wiki, title) {
		const token = (container.wv2RenderToken || 0) + 1;
		container.wv2RenderToken = token;
		container.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' }, '불러오는 중…'));
		let result;
		try {
			result = await WV.spaces.wiki(wiki).parse(WV.uri.wiki(wiki, title));
		} catch (e) {
			if (container.wv2RenderToken !== token) return null;
			console.warn('WikiVault v2: parse failed', wiki, title, e);
			container.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' }, '문서를 불러오지 못했습니다. (' + String(e) + ')'));
			return null;
		}
		if (container.wv2RenderToken !== token) return null;
		if (!result) {
			container.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' }, '이 문서는 아직 없습니다.'));
			return null;
		}
		this.show(container, wiki, result);
		return result;
	},

	/** Puts parsed HTML ({displayTitle, html} from action=parse) into container */
	show(container, wiki, result) {
		const lang = wiki.replace(/wiki$/, '');
		const heading = WV.h('h1', { class: 'wv2-wiki-title' });
		heading.innerHTML = result.displayTitle; // displaytitle HTML from the wiki
		const body = WV.h('div', { class: 'mw-body-content', lang, dir: 'ltr' });
		body.innerHTML = result.html;
		this.fixLinks(body, wiki);
		container.replaceChildren(WV.h('div', { class: 'wv2-wiki-html' }, heading, body));
	},

	// Absolute URLs for another wiki's links; wiki links open as tabs
	fixLinks(body, wiki) {
		const host = WV.wiki.host(wiki);
		const origin = 'https://' + host;
		body.querySelectorAll('a[href]').forEach((a) => {
			const href = a.getAttribute('href');
			if (href.startsWith('/') && !href.startsWith('//')) a.setAttribute('href', origin + href);
		});
		body.querySelectorAll('img[src^="/"]:not([src^="//"])').forEach((img) => {
			img.setAttribute('src', origin + img.getAttribute('src'));
		});
		body.addEventListener('click', (e) => {
			const a = e.target.closest('a[href]');
			if (!a || e.defaultPrevented || e.button !== 0) return;
			const href = a.getAttribute('href');
			if (href.startsWith('#')) return; // in-page anchor
			const title = this.titleFromUrl(a.href, host);
			if (title !== null && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
				e.preventDefault();
				WV.tabs.open(WV.uri.wiki(wiki, title));
			} else if (!a.target) {
				a.target = '_blank';
				a.rel = 'noopener';
			}
		});
	},

	// Title of a plain page link (/wiki/X, or a red link) on that host, else null
	titleFromUrl(url, host) {
		let u;
		try {
			u = new URL(url);
		} catch (e) {
			return null;
		}
		if (u.host !== host) return null;
		let title = null;
		if (u.pathname.startsWith('/wiki/') && !u.search) {
			title = decodeURIComponent(u.pathname.slice(6));
		} else if (u.pathname === '/w/index.php' && u.searchParams.get('redlink') === '1') {
			title = u.searchParams.get('title');
		}
		if (!title) return null;
		title = title.replace(/_/g, ' ');
		// Special pages cannot be framed or edited: leave them to the browser
		if (/^(Special|특수|특수기능):/i.test(title)) return null;
		return title;
	}
};

WV.PREVIEW_URI = WV.uri.internal('preview');

WV.PreviewView = class {
	constructor(ctx) {
		this.ctx = ctx;
		this.title = '미리 보기';
		this.italic = true;     // shown in italics, like VS Code's preview editor
		this.persist = false;   // not saved in the URL hash
		this.current = null;
	}

	render(panel) {
		this.content = WV.h('div', { class: 'wv2-wiki-page' },
			WV.h('div', { class: 'wv2-wiki-status' }, '탐색기에서 문서를 고르면 여기에 미리 보기가 나옵니다.'));
		panel.appendChild(this.content);
	}

	show(wiki, title) {
		if (this.current && this.current.wiki === wiki && this.current.title === title) return;
		this.current = { wiki, title };
		this.renderToken = (this.renderToken || 0) + 1;
		this.ctx.setTitle('미리 보기: ' + title);
		this.breadcrumb = WV.uri.label(WV.uri.wiki(wiki, title));
		WV.tabs.refreshBreadcrumb();
		WV.wikiHtml.render(this.content, wiki, title);
	}

	/** A local or cloud page file, rendered with kowiki's parser */
	async showFile(uri) {
		if (this.current && this.current.uri === uri) return;
		this.current = { uri };
		const token = (this.renderToken || 0) + 1;
		this.renderToken = token;
		this.ctx.setTitle('미리 보기: ' + WV.uri.label(uri).replace(/^\[\w+\] /, ''));
		this.breadcrumb = WV.uri.label(uri);
		WV.tabs.refreshBreadcrumb();
		this.content.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' }, '불러오는 중…'));
		const space = WV.spaces.forUri(uri);
		try {
			const doc = await space.read(uri);
			if (token !== this.renderToken) return;
			if (!doc.exists) {
				this.content.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' }, '파일이 없습니다.'));
				return;
			}
			const result = await space.preview(uri, doc.text);
			if (token !== this.renderToken) return;
			WV.wikiHtml.show(this.content, WV.CONST.HOME_WIKI, result);
		} catch (e) {
			if (token !== this.renderToken) return;
			this.content.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' }, '미리 보기를 만들지 못했습니다. (' + ((e && e.message) || e) + ')'));
		}
	}
};

WV.previewTabType = {
	test: (parsed) => !!parsed && parsed.scheme === 'wv' && parsed.name === 'preview',
	create: (uri, parsed, ctx) => new WV.PreviewView(ctx)
};

/**
 * Shows a page in the preview tab, opening that tab if needed, without taking
 * the focus away from the explorer.
 */
WV.showPreview = (wiki, title) => {
	const tab = WV.tabs.open(WV.PREVIEW_URI);
	if (tab) tab.view.show(wiki, title);
};

/** The same for a local or cloud page file */
WV.showFilePreview = (uri) => {
	const tab = WV.tabs.open(WV.PREVIEW_URI);
	if (tab) tab.view.showFile(uri);
};
