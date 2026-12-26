// 제목 목록: the titles of search results, one per line, to copy (v1's /get command).
//   WV.titleList.button(source)  the toolbar button of a search tab: 특수:검색
//                                (56-special.js) and v2's own search tab (56-search.js)
// The dialog starts with the results the tab shows. 모두 가져오기 asks for all of them:
//   특수:검색       the same page again, 5,000 results at a time, so that every condition
//                   of the search (namespaces, order…) stays as it is
//   v2's search     list=search with the most results the user's rights allow (srlimit=max)
// Neither goes beyond the first 10,000 results: the search itself ends there.

WV.titleList = {
	/** The search gives no results from here on */
	MAX: 10000,
	/** The most results 특수:검색 shows on one page */
	PAGE_LIMIT: 5000,

	/**
	 * source(): what the tab shows, null while it is loading:
	 *   { titles: string[], total: number|null, more: boolean,
	 *     all(onProgress(titles), signal): Promise<string[]> }
	 * more: there are results the tab does not show
	 */
	button(source) {
		return WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action',
			title: '검색 결과의 문서 제목을 한 줄에 하나씩 모아 복사',
			onclick: () => {
				const found = source();
				if (!found) WV.notify('검색 결과를 아직 불러오는 중입니다.');
				else if (!found.titles.length && !found.more) WV.notify('검색 결과가 없습니다.');
				else this.open(found);
			}
		}, WV.icon('copy'), '제목 목록');
	},

	/** Each title once, in the order of the results */
	unique(titles) {
		return [...new Set(titles.filter(Boolean))];
	},

	// --- 특수:검색 ---

	/** The result titles in a 특수:검색 page (or a part of one); not those of sister projects */
	fromPage(root) {
		return this.unique([...root.querySelectorAll('.mw-search-result-heading a[data-serp-pos]')]
			.filter((a) => !a.classList.contains('extiw'))
			.map((a) => a.getAttribute('title')));
	},

	/** How many results the search has, as the page says; null when it does not */
	pageTotal(root) {
		const info = root.querySelector('[data-mw-num-results-total]');
		const total = info ? parseInt(info.getAttribute('data-mw-num-results-total'), 10) : NaN;
		return Number.isNaN(total) ? null : total;
	},

	/** The address of the same search with the results from offset on */
	pageUrl(url, offset) {
		const u = new URL(url, location.href);
		u.searchParams.set('limit', String(this.PAGE_LIMIT));
		u.searchParams.set('offset', String(offset));
		// Results, never straight to the page of that name ("가기")
		u.searchParams.set('fulltext', '1');
		u.searchParams.delete('go');
		return u.toString();
	},

	/** source() of a 특수:검색 page. root: its document or content; url: its address */
	pageSource(root, url) {
		const titles = this.fromPage(root);
		const total = this.pageTotal(root);
		return {
			titles,
			total,
			more: total !== null && titles.length < total,
			all: (onProgress, signal) => this.collect(async (offset) => {
				const res = await fetch(this.pageUrl(url, offset), { credentials: 'same-origin', signal });
				if (!res.ok) throw new Error('HTTP ' + res.status);
				const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
				const all = this.pageTotal(doc);
				const next = offset + this.PAGE_LIMIT;
				return { titles: this.fromPage(doc), next: all !== null && next < all ? next : null };
			}, onProgress)
		};
	},

	// --- list=search ---

	/** source() of v2's search tab. shown: { titles, total, more } */
	apiSource(wiki, query, shown) {
		return Object.assign({
			all: (onProgress, signal) => this.collect(async (offset) => {
				const res = await WV.wiki.call(WV.wiki.api(wiki).get({
					action: 'query',
					list: 'search',
					srsearch: query,
					srlimit: 'max',
					sroffset: offset,
					srprop: '',
					srinfo: '',
					formatversion: 2
				}));
				if (signal.aborted) throw new DOMException('', 'AbortError');
				return {
					titles: ((res.query && res.query.search) || []).map((r) => r.title),
					next: res.continue ? res.continue.sroffset : null
				};
			}, onProgress)
		}, shown);
	},

	/**
	 * Asks part by part. load(offset): { titles, next: offset|null }
	 * An error after the first part has the titles so far in error.titles.
	 */
	async collect(load, onProgress) {
		let titles = [];
		let offset = 0;
		while (offset !== null && offset < this.MAX) {
			let part;
			try {
				part = await load(offset);
			} catch (e) {
				if (titles.length) e.titles = titles;
				throw e;
			}
			titles = this.unique(titles.concat(part.titles));
			onProgress(titles);
			offset = part.next;
		}
		return titles;
	},

	// --- The dialog ---

	open(found) {
		const number = (n) => n.toLocaleString('ko-KR');
		const abort = new AbortController();
		let titles = found.titles;
		const text = WV.h('textarea', {
			class: 'wv2-title-list-text', readonly: true, rows: 14, spellcheck: 'false', 'aria-label': '문서 제목 목록'
		});
		const status = WV.h('span', { class: 'wv2-title-list-status', role: 'status' });
		const copy = WV.h('button', {
			type: 'button',
			class: 'wv2-button wv2-button-primary',
			onclick: () => WV.copyText(titles.join('\n'))
		}, '복사');
		const all = WV.h('button', {
			type: 'button',
			class: 'wv2-button',
			hidden: !found.more,
			title: found.total > this.MAX ? '위키백과 검색은 ' + number(this.MAX) + '건까지만 보여 줍니다' : null,
			onclick: () => fetchAll()
		}, '모두 가져오기');
		const show = (list, note) => {
			titles = list;
			text.value = list.join('\n');
			copy.disabled = !list.length;
			status.textContent = number(list.length) + '개' + (note ? ' · ' + note : '');
		};
		const ofAll = found.total !== null ? '전체 ' + number(found.total) + '건 중 지금 화면의 결과' : '지금 화면의 결과';
		const fetchAll = async () => {
			all.disabled = true;
			status.textContent = '가져오는 중… (결과가 많으면 수십 초 걸립니다)';
			try {
				const list = await found.all((part) => {
					if (!abort.signal.aborted) show(part, '가져오는 중…');
				}, abort.signal);
				if (abort.signal.aborted) return;
				show(list, found.total > this.MAX
					? '전체 ' + number(found.total) + '건 중 앞의 ' + number(this.MAX) + '건까지'
					: '모두 가져왔습니다');
				all.hidden = true;
			} catch (e) {
				if (abort.signal.aborted) return;
				console.warn('WikiVault v2: search titles failed', e);
				show(e.titles || titles, (e.titles ? '일부만 가져왔습니다' : '가져오지 못했습니다') + ' (' + ((e && e.message) || e) + ')');
				all.disabled = false;
			}
		};
		show(titles, found.more ? ofAll : '');
		const content = WV.h('div', { class: 'wv2-title-list' }, text,
			WV.h('div', { class: 'wv2-title-list-foot' }, status, all, copy));
		return WV.dialog.alert($(content), { title: '검색 결과 제목 목록', size: 'large', okLabel: '닫기' })
			.then(() => abort.abort());
	}
};
