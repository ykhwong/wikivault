// Tabs WikiVault cannot show: special pages (most send X-Frame-Options:
// DENY, design §7.1), local and cloud files that are no page files (.wiki).
// The tab keeps its URI (so it survives a reload in the URL hash) and offers to
// open the page on the wiki instead. Later steps register real tab types before
// this fallback (types are tried in order, and this one accepts anything).

WV.PlaceholderView = class {
	constructor(uri, parsed) {
		this.uri = uri;
		this.parsed = parsed;
		this.title = parsed ? WV.uri.label(uri) : String(uri);
	}

	render(panel, toolbar) {
		const p = this.parsed;
		const children = [WV.h('h2', null, this.title)];
		if (p && p.scheme === 'wiki') {
			const url = WV.wikiUrl(p.wiki, p.title);
			children.push(
				WV.h('p', null, '위키백과가 이 특수 문서를 다른 화면 안에 표시하지 못하게 막고 있습니다. 위키백과에서 열어 주세요.'),
				WV.h('p', null, WV.h('a', { href: url, target: '_blank', rel: 'noopener' }, url))
			);
			toolbar.appendChild(WV.h('a', {
				class: 'wv2-tab-action',
				href: url,
				target: '_blank',
				rel: 'noopener',
				title: '위키백과에서 열기'
			}, WV.icon('page'), '위키백과에서 열기'));
		} else if (p && (p.scheme === 'local' || p.scheme === 'cloud')) {
			children.push(WV.h('p', null, '위키 문서 파일(.wiki)이 아니어서 WikiVault에서 열 수 없습니다.'));
		} else {
			children.push(
				WV.h('p', null, '이 탭은 열 수 없습니다.'),
				WV.h('p', null, WV.h('code', null, String(this.uri)))
			);
		}
		panel.appendChild(WV.h('div', { class: 'wv2-placeholder' }, children));
	}
};

// Registered last (99-bootstrap.js), after every real type
WV.placeholderTabType = {
	test: () => true,
	create: (uri, parsed) => new WV.PlaceholderView(uri, parsed)
};
