// What 문서 정보 shows (64-page-info.js): addresses of the XTools API, and its answers as
// the lines of the list.
//
// Pure functions: nothing here touches mw, the DOM or the network, so
// frontend/tests/v2/page-info.test.js runs this file under Node as it is.
//
// info:  page/articleinfo { created_at, created_rev_id, creator, modified_at, modified_rev_id,
//        revisions, editors, watchers, pageviews, pageviews_offset, assessment? }
// prose: page/prose { characters, words, references, unique_references }

WV.pageInfo = (() => {
	const API = 'https://xtools.wmcloud.org/api/page/';
	const SITE = 'https://xtools.wmcloud.org/pageinfo/';
	const VIEWS = 'https://pageviews.wmcloud.org/';
	const NONE = '–';

	const number = (n) => Number(n).toLocaleString('ko-KR');
	const known = (n) => typeof n === 'number' && Number.isFinite(n);
	const path = (host, title) => host + '/' + encodeURIComponent(String(title).replace(/ /g, '_'));

	/** kind: 'articleinfo' | 'prose' */
	const apiUrl = (kind, host, title) => API + kind + '/' + path(host, title) + (kind === 'articleinfo' ? '?format=json' : '');

	/** All of XTools' statistics of the page */
	const fullUrl = (host, title) => SITE + path(host, title);

	const viewsUrl = (host, title, days) => VIEWS + '?' + new URLSearchParams({
		project: host, pages: String(title).replace(/ /g, '_'), range: 'latest-' + days
	});

	/** "방금", "5분 전", "3시간 전", "6일 전", "4개월 전", "2년 전" */
	function ago(timestamp, now) {
		const s = (now - Date.parse(timestamp)) / 1000;
		if (Number.isNaN(s)) return NONE;
		if (s < 60) return '방금';
		if (s < 3600) return Math.floor(s / 60) + '분 전';
		const days = Math.floor(s / 86400);
		if (days < 1) return Math.floor(s / 3600) + '시간 전';
		if (days < 30) return days + '일 전';
		if (days < 365) return Math.max(1, Math.floor(days / 30.44)) + '개월 전';
		return Math.max(1, Math.floor(days / 365.25)) + '년 전';
	}

	/** The day in the reader's time zone, 2006-06-30 */
	function day(timestamp) {
		const d = new Date(timestamp);
		if (Number.isNaN(d.getTime())) return NONE;
		return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
	}

	/** Date and time for tooltips */
	const full = (timestamp) => {
		const d = new Date(timestamp);
		return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('ko-KR');
	};

	/**
	 * XTools reads a copy of the wiki's database: right after an edit it may not know it yet.
	 * latest: { id, timestamp } of the revision the tab shows, if known.
	 */
	const isBehind = (info, latest) => !!(info && latest && latest.id > (info.modified_rev_id || 0));

	/**
	 * The lines of the list. The same lines whatever is missing (–), so that the list
	 * keeps its height. A part may have a link: { to: 'revision' | 'diff' | 'user' | 'history' | 'views', … }
	 * @param {Object|null} info
	 * @param {Object|null} prose
	 * @param {Object|null} latest see isBehind
	 * @param {number} now
	 * @returns {{key: string, label: string, title: string, parts: {text: string, link?: Object}[]}[]}
	 */
	function rows(info, prose, latest, now) {
		const i = info || {};
		const p = prose || {};
		const days = i.pageviews_offset || 30;
		const last = isBehind(info, latest) ? latest : { id: i.modified_rev_id, timestamp: i.modified_at };
		const none = [{ text: NONE }];
		return [
			{
				key: 'created', label: '최초 작성', title: i.created_at ? full(i.created_at) : '',
				parts: i.created_at ? [
					{ text: day(i.created_at), link: i.created_rev_id ? { to: 'revision', id: i.created_rev_id } : undefined },
					i.creator ? { text: i.creator, link: { to: 'user', name: i.creator } } : { text: '(숨겨진 사용자)' }
				] : none
			},
			{
				key: 'modified', label: '마지막 편집', title: last.timestamp ? full(last.timestamp) + '\n(누르면 차이를 엽니다)' : '',
				parts: last.timestamp ? [{ text: ago(last.timestamp, now), link: last.id ? { to: 'diff', id: last.id } : undefined }] : none
			},
			{
				key: 'edits', label: '편집', title: '',
				parts: known(i.revisions) ? [
					{ text: number(i.revisions) + '회', link: { to: 'history' } },
					...(known(i.editors) ? [{ text: '편집자 ' + number(i.editors) + '명' }] : [])
				] : none
			},
			{
				key: 'views', label: '조회수 (' + days + '일)', title: '',
				parts: known(i.pageviews) ? [{ text: number(i.pageviews), link: { to: 'views', days } }] : none
			},
			{
				key: 'watchers', label: '주시자',
				title: info && !known(i.watchers) ? '주시자가 적으면 위키백과가 정확한 수를 알려 주지 않습니다' : '',
				parts: known(i.watchers) ? [{ text: number(i.watchers) + '명' }] : info ? [{ text: '비공개 (적음)' }] : none
			},
			{
				key: 'prose', label: '본문', title: '표, 목록, 각주 등을 뺀 본문 문장의 분량',
				parts: known(p.characters) ? [
					{ text: number(p.characters) + '자' },
					...(known(p.words) ? [{ text: number(p.words) + '단어' }] : [])
				] : none
			},
			{
				key: 'references', label: '각주',
				title: known(p.unique_references) ? '같은 각주를 한 번만 세면 ' + number(p.unique_references) + '개' : '',
				parts: known(p.references) ? [{ text: number(p.references) + '개' }] : none
			}
		];
	}

	/** Quality class ("C", "FA"), or '' when the wiki or the page has none */
	function grade(info) {
		const value = info && info.assessment && info.assessment.value;
		return value && !/^(\?+|unknown)$/i.test(value) ? String(value) : '';
	}

	return { apiUrl, fullUrl, viewsUrl, ago, day, isBehind, rows, grade };
})();
