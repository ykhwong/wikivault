// File description pages (파일: / File:) in read mode and the preview tab
// (WV.wikiHtml.render, 52-wiki-html.js).
// action=parse returns only the description page's own text. On the wiki, ImagePage adds
// the file itself above it (picture, player, "원본 파일" size line), and for a file kept
// on Wikimedia Commons (imagerepository 'shared') a notice and Commons' description page
// below it, also when the wiki has no page of that name (action=parse: missingtitle).
// Both are built here: prop=imageinfo of the page's wiki, action=parse on Commons.

WV.fileMedia = {
	FILE_NS: 6,
	// ImagePage's size on the wiki (the imagesize preference's default, 800×600)
	BOX: { width: 800, height: 600 },
	COMMONS_LOGO: 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/4a/Commons-logo.svg/40px-Commons-logo.svg.png',
	foreignApis: {},

	async isFile(wiki, title) {
		const table = await WV.wiki.table(wiki);
		return WV.titlePath.splitTitle(title, table).ns.id === this.FILE_NS;
	},

	/**
	 * What a file page shows besides its own text, or null when title is no file page.
	 * @returns {Promise<{title: string, repository: string, info: Object|null,
	 *   shared: {url: string, origin: string, html: string|null}|null}|null>}
	 *   repository: 'local', 'shared' (Commons) or '' (no such file); info: imageinfo
	 */
	async load(wiki, title) {
		if (!(await this.isFile(wiki, title))) return null;
		const res = await WV.wiki.call(WV.wiki.api(wiki).get({
			action: 'query',
			titles: title,
			prop: 'imageinfo',
			iiprop: 'url|size|mime|mediatype',
			iiurlwidth: this.BOX.width,
			iiurlheight: this.BOX.height,
			formatversion: 2
		}));
		const page = (res.query && res.query.pages && res.query.pages[0]) || {};
		const info = (page.imageinfo && page.imageinfo[0]) || null;
		const file = { title: page.title || title, repository: page.imagerepository || '', info, shared: null };
		if (file.repository === 'shared' && info && info.descriptionurl) {
			file.shared = await this.sharedDescription(wiki, info.descriptionurl);
		}
		return file;
	},

	/**
	 * The description page of a shared file on its repository (Commons), in the
	 * wiki's language as the wiki shows it (uselang). html null if it failed.
	 */
	async sharedDescription(wiki, url) {
		const u = new URL(url);
		const shared = { url, origin: u.origin, html: null };
		let page;
		try {
			page = decodeURIComponent(u.pathname.replace(/^\/wiki\//, ''));
		} catch (e) {
			return shared;
		}
		try {
			if (!this.foreignApis[u.origin]) {
				// Anonymous: a description page reads the same for everyone (parser cache)
				this.foreignApis[u.origin] = new mw.ForeignApi(u.origin + '/w/api.php', { anonymous: true });
			}
			const res = await WV.wiki.call(this.foreignApis[u.origin].get({
				action: 'parse',
				page,
				prop: 'text',
				uselang: wiki.replace(/wiki$/, ''),
				disableeditsection: 1,
				disabletoc: 1,
				disablelimitreport: 1,
				formatversion: 2
			}));
			shared.html = res.parse.text;
		} catch (e) {
			console.warn('WikiVault v2: shared file description failed', url, e);
		}
		return shared;
	},

	/** Puts the file above the page text (body: .mw-body-content) and Commons' description below it */
	decorate(body, wiki, file) {
		mw.loader.load('mediawiki.action.view.filepage'); // the wiki's own file page styles
		body.prepend(this.mediaBlock(file));
		if (file.shared) body.append(this.sharedBlock(wiki, file));
	},

	/** Language::formatSize as on kowiki: 바이트, KB without decimals, MB and up with two */
	formatSize(bytes) {
		const units = ['바이트', 'KB', 'MB', 'GB', 'TB'];
		let size = Number(bytes) || 0;
		let index = 0;
		while (size >= 1024 && index < units.length - 1) {
			size /= 1024;
			index++;
		}
		const digits = index > 1 ? 2 : 0;
		return size.toLocaleString('ko-KR', { maximumFractionDigits: digits }) + ' ' + units[index];
	},

	/** The file: picture (linked to the original), player, or nothing; then the 원본 파일 line */
	mediaBlock(file) {
		const i = file.info;
		if (!i) return WV.h('div', { class: 'wv2-file-media wv2-file-missing' }, '해당 이름으로 된 파일이 없습니다.');
		const num = (n) => Number(n).toLocaleString('ko-KR');
		let width = i.thumbwidth;
		let height = i.thumbheight;
		// A bitmap smaller than the box is shown at its own size (the API reports the
		// box size, unscaled); vector drawings (SVG) are drawn at the box size
		if (i.width && width > i.width && i.mediatype !== 'DRAWING') {
			width = i.width;
			height = i.height;
		}
		const scaled = !!i.width && width < i.width;
		let view = null;
		if (i.mediatype === 'VIDEO') {
			view = WV.h('video', { controls: true, preload: 'metadata', src: i.url, poster: i.thumburl || null, width: width || null, height: height || null });
		} else if (i.mediatype === 'AUDIO') {
			view = WV.h('audio', { controls: true, preload: 'metadata', src: i.url });
		} else if (i.thumburl) {
			view = WV.h('a', { href: i.url, class: 'wv2-file-link' },
				WV.h('img', { src: i.thumburl, width, height, alt: file.title, class: 'mw-file-element', decoding: 'async' }));
		}
		const sizeInfo = i.width && i.height && i.mediatype !== 'AUDIO'
			? num(i.width) + ' × ' + num(i.height) + ' 픽셀, 파일 크기: ' + this.formatSize(i.size) + ', MIME 종류: ' + i.mime
			: '파일 크기: ' + this.formatSize(i.size) + ', MIME 종류: ' + i.mime;
		return WV.h('div', { class: 'wv2-file-media' },
			view && WV.h('div', { class: 'fullImageLink' }, view,
				scaled && i.mediatype !== 'VIDEO' && WV.h('div', { class: 'mw-filepage-resolutioninfo' },
					'미리 보기 크기: ' + num(width) + ' × ' + num(height) + ' 픽셀')),
			WV.h('div', { class: 'fullMedia' },
				WV.h('bdi', { dir: 'ltr' }, WV.h('a', { href: i.url, class: 'internal' }, '원본 파일')),
				' ', WV.h('span', { class: 'fileInfo' }, '(' + sizeInfo + ')')));
	},

	/** "이 자료는 위키미디어 공용에 있습니다…" (kowiki's sharedupload-desc-here), then the description */
	sharedBlock(wiki, file) {
		const s = file.shared;
		const notice = WV.h('div', { class: 'wv2-file-shared-notice' },
			WV.h('img', { src: this.COMMONS_LOGO, width: 40, height: 40, alt: '' }),
			WV.h('div', null,
				'이 자료는 ', WV.h('a', { href: s.origin + '/wiki/' }, '위키미디어 공용'), '에 있습니다. 이 자료의 자세한 정보는 ',
				WV.h('a', { href: s.url }, WV.h('b', null, '공용의 자료 문서')), '를 참조해주세요.'));
		const description = WV.h('div', { class: 'wv2-file-shared-description' });
		if (s.html === null) {
			description.append(WV.h('p', { class: 'wv2-category-status' }, '공용의 설명 문서를 불러오지 못했습니다.'));
		} else {
			description.innerHTML = s.html; // parsed by Commons (sanitized by MediaWiki)
			// Links are relative to Commons: open them there (browser tabs), not on this wiki
			WV.wikiHtml.absolutize(description, s.origin);
		}
		return WV.h('div', { class: 'wv2-file-shared' }, notice, description);
	}
};
