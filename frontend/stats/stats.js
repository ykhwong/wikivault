/**
 * WikiVault statistics page (Special:BlankPage/WikiVault/Statistics)
 *
 * Served by the server at /api/stats/app.js as shared/auth.js + this file, and run
 * by gadget.js as new Function('WIKIVAULT_MAIN_URI', code)(MAIN_URI).
 * Plain modern JS: no build step.
 *
 * Views: login -> (no access | error) -> app with tabs, by key of the view
 *   번역
 *     dashboard  기간별 통계: KPIs, time series, heatmap, top users/titles (/api/stats/dashboard)
 *     live       실시간: active users + newest translations, polled (/api/stats/live, /api/stats/events)
 *   출처 찾기
 *     cite       searches, verdicts, saved footnotes (/api/stats/cite)
 *   권한 관리
 *     access     admin only: grant, change, revoke, history
 */

/* global WIKIVAULT_MAIN_URI, createWikiVaultAuth */

const STATS = {
	MAIN_URI: WIKIVAULT_MAIN_URI,
	API: '/api/stats',
	STORAGE_TZ: 'wikivault_stats_tz',
	TIMEZONES: {
		KST: { label: 'KST', offsetMinutes: 9 * 60 },
		UTC: { label: 'UTC', offsetMinutes: 0 }
	}
};

const statsAuth = createWikiVaultAuth(STATS.MAIN_URI);
const AUTH_STORAGE_KEY = 'wikivault_auth_session'; // as in shared/auth.js

const statsState = {
	me: null, // { username, role }
	signOuts: 0, // counted, so that an answer to a request from before a logout is dropped
	tab: 'dashboard',
	tz: 'KST'
};

//#region Helpers

const $root = $('<div>', { id: 'wikivault-stats' });

const el = (tag, attrs, children) => {
	const node = $('<' + tag + '>', attrs || {});
	(children || []).forEach((child) => {
		if (child === null || child === undefined || child === false) return;
		node.append(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
	});
	return node;
};

const userLink = (username) => el('a', {
	href: mw.util.getUrl('User:' + username),
	target: '_blank',
	rel: 'noopener'
}, [username]);

// Translated page titles as the server records them: English Wikipedia pages as they are
// ('Paris'), pages of other Wikipedias with their language code in front ('fr:Paris',
// 'zh-yue:香港'). English Wikipedia titles always start with a capital letter, so a
// lowercase prefix is always a language code.
const TITLE_LANG_RE = /^([a-z][a-z0-9-]*):(.+)$/;

const splitTitle = (raw) => {
	const m = String(raw).match(TITLE_LANG_RE);
	return m ? { lang: m[1], title: m[2] } : { lang: 'en', title: String(raw) };
};

// Korean name of a language code ('fr' → '프랑스어'), or the code when unknown
const langName = (code) => {
	try {
		const name = new Intl.DisplayNames(['ko'], { type: 'language' }).of(code);
		if (name && name.toLowerCase() !== code) return name;
	} catch (e) {
		// not a BCP 47 tag (zh-yue, zh-min-nan…)
	}
	return code;
};

// Language badge + title. inner(text) makes the title part (e.g. a filter link);
// the badge names the Wikipedia on hover.
const titleLabel = (raw, inner) => {
	const t = splitTitle(raw);
	const badge = el('span', {
		class: 'wvs-lang' + (t.lang === 'en' ? '' : ' wvs-lang-other'),
		title: langName(t.lang) + ' 위키백과 문서'
	}, [t.lang]);
	return el('span', { class: 'wvs-title' }, [badge, ' ', inner ? inner(t.title) : t.title]);
};

const loadTimezone = () => {
	try {
		const saved = localStorage.getItem(STATS.STORAGE_TZ);
		if (saved && STATS.TIMEZONES[saved]) return saved;
	} catch (e) {
		// ignore
	}
	return 'KST';
};

const saveTimezone = (tz) => {
	try {
		localStorage.setItem(STATS.STORAGE_TZ, tz);
	} catch (e) {
		// ignore
	}
};

const pad2 = (n) => String(n).padStart(2, '0');

// 'YYYY-MM-DD HH:mm:ss' in UTC (as the server returns it) -> same form in the chosen zone + label
const formatTs = (utcText) => {
	if (!utcText) return '';
	const ms = Date.parse(String(utcText).replace(' ', 'T') + 'Z');
	if (Number.isNaN(ms)) return String(utcText);
	const zone = STATS.TIMEZONES[statsState.tz];
	const d = new Date(ms + zone.offsetMinutes * 60 * 1000);
	return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + ' ' +
		pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds()) + ' ' + zone.label;
};

// Compact form for tables: 'MM-DD HH:mm'; the full time goes in the title attribute
const tsCell = (utcText) => {
	const full = formatTs(utcText);
	return el('td', { class: 'wvs-nowrap', title: full }, [full.slice(5, 16)]);
};

class StatsApiError extends Error {
	constructor(message, status, code) {
		super(message);
		this.status = status;
		this.code = code;
	}
}

// Forget the session and take the statistics off the screen: only the login view is left.
const signOut = () => {
	statsState.signOuts++;
	statsState.me = null;
	statsAuth.logout();
	stopLive();
	renderLogin();
};

// Call the stats API. A 401 drops the saved token and shows the login view.
const statsApi = (path, options) => {
	const opts = options || {};
	const signOuts = statsState.signOuts;
	const init = {
		method: opts.method || 'GET',
		headers: statsAuth.headers(opts.body ? { 'Content-Type': 'application/json' } : {}),
		body: opts.body ? JSON.stringify(opts.body) : undefined
	};
	return fetch(STATS.MAIN_URI + STATS.API + path, init).then((res) => res.json().catch(() => ({})).then((data) => {
		// Logged out meanwhile: the login view is shown already
		if (signOuts !== statsState.signOuts) throw new StatsApiError('로그아웃되었습니다.', 401, 'logged_out');
		if (res.ok) return data;
		if (res.status === 401) signOut();
		throw new StatsApiError(data.error || ('HTTP ' + res.status), res.status, data.code);
	}));
};

//#endregion


//#region Styles

const initStatsStyles = () => {
	mw.util.addCSS(`
		#wikivault-stats { max-width: 1200px; position: relative;
			--wvs-series-1: #257de0; --wvs-series-2: #f47230; --wvs-empty: var(--background-color-interactive-subtle, #f8f9fa); }
		html.skin-theme-clientpref-night #wikivault-stats { --wvs-series-1: #338ced; --wvs-series-2: #e76624; }
		@media (prefers-color-scheme: dark) {
			html.skin-theme-clientpref-os #wikivault-stats { --wvs-series-1: #338ced; --wvs-series-2: #e76624; }
		}
		#wikivault-stats .wvs-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin-bottom: 16px; }
		#wikivault-stats .wvs-spacer { flex: 1 1 auto; }
		#wikivault-stats .wvs-status { font-size: 90%; }
		#wikivault-stats .wvs-chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 4px 2px 10px; border: 1px solid var(--border-color-base, #a2a9b1); border-radius: 12px; font-size: 90%; }
		#wikivault-stats .wvs-chip button { border: 0; background: none; cursor: pointer; color: var(--color-subtle, #54595d); padding: 0 4px; font: inherit; }
		#wikivault-stats .wvs-dash-body { transition: opacity 0.15s; }
		#wikivault-stats .wvs-dash-body.is-loading { opacity: 0.5; }
		#wikivault-stats .wvs-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin-bottom: 16px; }
		#wikivault-stats .wvs-kpi { padding: 12px 16px; border: 1px solid var(--border-color-subtle, #c8ccd1); border-radius: 2px; }
		#wikivault-stats .wvs-kpi-label { color: var(--color-subtle, #54595d); font-size: 90%; }
		#wikivault-stats .wvs-kpi-value { font-size: 1.8em; font-weight: bold; line-height: 1.3; font-variant-numeric: tabular-nums; }
		#wikivault-stats .wvs-kpi-delta { font-size: 85%; }
		#wikivault-stats .wvs-card-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px; }
		#wikivault-stats .wvs-card-head h3 { margin: 0 0 8px; padding: 0; font-size: 1em; }
		#wikivault-stats .wvs-chart-wrap { overflow-x: auto; }
		#wikivault-stats svg.wvs-chart { display: block; max-width: 100%; height: auto; overflow: visible; }
		#wikivault-stats .wvs-grid { stroke: var(--border-color-subtle, #c8ccd1); stroke-width: 1; opacity: 0.6; }
		#wikivault-stats .wvs-axis { stroke: var(--border-color-base, #a2a9b1); stroke-width: 1; }
		#wikivault-stats .wvs-tick { fill: var(--color-subtle, #54595d); font-size: 11px; font-variant-numeric: tabular-nums; }
		#wikivault-stats .wvs-hit { fill: transparent; outline: none; }
		#wikivault-stats .wvs-hit:hover, #wikivault-stats .wvs-hit:focus { fill: var(--color-base, #202122); fill-opacity: 0.06; }
		#wikivault-stats .wvs-cell.is-empty { fill: var(--wvs-empty); }
		#wikivault-stats .wvs-cell:hover, #wikivault-stats .wvs-cell:focus { stroke: var(--color-base, #202122); stroke-width: 1.5; outline: none; }
		#wikivault-stats .wvs-legend { display: flex; gap: 12px; font-size: 90%; color: var(--color-subtle, #54595d); }
		#wikivault-stats .wvs-key { display: inline-block; width: 12px; height: 2px; margin-right: 6px; vertical-align: middle; }
		#wikivault-stats .wvs-key-box { width: 10px; height: 10px; border-radius: 2px; }
		#wikivault-stats .wvs-tooltip { position: absolute; z-index: 10; pointer-events: none; padding: 6px 10px; border-radius: 4px; font-size: 90%; white-space: nowrap;
			background: var(--background-color-base, #fff); color: var(--color-base, #202122); border: 1px solid var(--border-color-base, #a2a9b1); box-shadow: 0 2px 6px rgba(0,0,0,0.15); }
		#wikivault-stats .wvs-tooltip-head { color: var(--color-subtle, #54595d); margin-bottom: 2px; }
		#wikivault-stats .wvs-note { font-size: 85%; margin: 4px 0; }
		#wikivault-stats .wvs-table-view summary { cursor: pointer; color: var(--color-progressive, #36c); font-size: 90%; }
		#wikivault-stats .wvs-grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(420px, 1fr)); gap: 0 16px; }
		#wikivault-stats table.wvs-rank { width: 100%; }
		#wikivault-stats table.wvs-rank th, #wikivault-stats .wvs-nowrap, #wikivault-stats .wvs-num { white-space: nowrap; }
		#wikivault-stats table.wvs-rank td { vertical-align: middle; }
		#wikivault-stats .wvs-num { text-align: right; font-variant-numeric: tabular-nums; }
		#wikivault-stats .wvs-share { display: inline-block; width: 60px; min-width: 60px; height: 6px; background: var(--wvs-empty); border-radius: 3px; vertical-align: middle; overflow: hidden; }
		#wikivault-stats .wvs-share-bar { display: block; height: 100%; background: var(--wvs-series-1); }
		#wikivault-stats .wvs-ext { text-decoration: none; font-size: 85%; }
		#wikivault-stats .wvs-live-table td { vertical-align: top; }
		#wikivault-stats tr.wvs-new td { background: var(--background-color-progressive-subtle, #eaf3ff); transition: background 1s; }
		#wikivault-stats .wvs-lang { display: inline-block; min-width: 1.8em; padding: 0 4px; border-radius: 3px; font-size: 75%; text-align: center; vertical-align: 1px; cursor: help;
			border: 1px solid var(--border-color-base, #a2a9b1); color: var(--color-subtle, #54595d); }
		#wikivault-stats .wvs-lang-other { border-color: var(--border-color-progressive, #36c); background: var(--background-color-progressive-subtle, #eaf3ff); color: var(--color-progressive, #36c); font-weight: bold; }
		#wikivault-stats .wvs-tag { display: inline-block; padding: 0 6px; border-radius: 8px; font-size: 80%; border: 1px solid var(--border-color-base, #a2a9b1); color: var(--color-subtle, #54595d); }
		#wikivault-stats .wvs-new-badge { position: sticky; top: 8px; z-index: 5; display: block; margin: 0 auto 8px; padding: 4px 14px; border-radius: 14px; cursor: pointer; font: inherit;
			border: 1px solid var(--border-color-progressive, #36c); background: var(--background-color-progressive, #36c); color: var(--color-inverted, #fff); }
		#wikivault-stats .wvs-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin: 0 0 16px; padding-bottom: 8px; border-bottom: 1px solid var(--border-color-subtle, #c8ccd1); }
		#wikivault-stats .wvs-tabs { display: flex; gap: 4px; flex: 1 1 auto; }
		#wikivault-stats .wvs-tab { padding: 6px 12px; border: 1px solid transparent; border-radius: 2px; background: none; cursor: pointer; font: inherit; color: var(--color-base, #202122); }
		#wikivault-stats .wvs-tab:hover { background: var(--background-color-interactive-subtle, #f8f9fa); }
		#wikivault-stats .wvs-tab.is-active { border-color: var(--border-color-progressive, #36c); color: var(--color-progressive, #36c); font-weight: bold; }
		#wikivault-stats .wvs-views { display: flex; gap: 16px; margin: -8px 0 16px; padding: 0 12px; }
		#wikivault-stats .wvs-view { padding: 4px 0; border: 0; border-bottom: 2px solid transparent; background: none; cursor: pointer; font: inherit; color: var(--color-subtle, #54595d); }
		#wikivault-stats .wvs-view:hover { color: var(--color-base, #202122); border-bottom-color: var(--border-color-base, #a2a9b1); }
		#wikivault-stats .wvs-view.is-active { color: var(--color-progressive, #36c); border-bottom-color: var(--border-color-progressive, #36c); font-weight: bold; }
		#wikivault-stats .wvs-seg { display: inline-flex; border: 1px solid var(--border-color-base, #a2a9b1); border-radius: 2px; overflow: hidden; }
		#wikivault-stats .wvs-seg button { padding: 4px 10px; border: 0; background: var(--background-color-base, #fff); cursor: pointer; font: inherit; color: var(--color-base, #202122); }
		#wikivault-stats .wvs-seg button.is-active { background: var(--background-color-progressive, #36c); color: var(--color-inverted, #fff); }
		#wikivault-stats .wvs-user { color: var(--color-subtle, #54595d); font-size: 90%; }
		#wikivault-stats .wvs-panel { padding: 16px; border: 1px solid var(--border-color-subtle, #c8ccd1); border-radius: 2px; margin-bottom: 16px; }
		#wikivault-stats .wvs-muted { color: var(--color-subtle, #54595d); }
		#wikivault-stats .wvs-error { color: var(--color-error, #d33); }
		#wikivault-stats .wvs-form { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
		#wikivault-stats .wvs-form input, #wikivault-stats .wvs-form select { padding: 4px 6px; font: inherit; }
		#wikivault-stats .wvs-btn { padding: 4px 12px; font: inherit; cursor: pointer; border: 1px solid var(--border-color-base, #a2a9b1); border-radius: 2px; background: var(--background-color-interactive-subtle, #f8f9fa); color: var(--color-base, #202122); }
		#wikivault-stats .wvs-btn-primary { background: var(--background-color-progressive, #36c); border-color: var(--border-color-progressive, #36c); color: var(--color-inverted, #fff); }
		#wikivault-stats .wvs-btn-danger { color: var(--color-destructive, #d33); }
		#wikivault-stats .wvs-btn:disabled { opacity: 0.5; cursor: default; }
		#wikivault-stats table.wikitable { width: 100%; }
	`);
};

//#endregion


//#region Views: login / no access / error

const renderMessage = (children) => {
	$root.empty().append(el('div', { class: 'wvs-panel' }, children));
};

const renderLogin = () => {
	if (!mw.config.get('wgUserName')) {
		renderMessage([el('p', {}, ['WikiVault 통계를 보려면 먼저 위키백과에 로그인해 주세요.'])]);
		return;
	}
	const button = el('button', { class: 'wvs-btn wvs-btn-primary', type: 'button' }, ['WikiVault 로그인']);
	// ensureLogin must run inside the click handler, or the popup is blocked
	button.on('click', () => statsAuth.ensureLogin(boot));
	renderMessage([
		el('p', {}, ['WikiVault 통계를 보려면 WikiVault 계정 인증(OAuth)이 필요합니다.']),
		button
	]);
};

const renderNoAccess = (username) => {
	renderMessage([
		el('p', {}, [username + ' 님은 WikiVault 통계 열람 권한이 없습니다.']),
		el('p', { class: 'wvs-muted' }, ['권한이 필요하면 WikiVault 관리자에게 요청해 주세요.'])
	]);
};

const renderError = (message) => {
	const retry = el('button', { class: 'wvs-btn', type: 'button' }, ['다시 시도']).on('click', boot);
	renderMessage([el('p', { class: 'wvs-error' }, [message]), retry]);
};

//#endregion


//#region App shell (tabs, timezone)

// Two levels: a tab names the subject, its views the ways to look at it. The second row
// is shown only for a tab with more than one view. statsState.tab is the key of a view;
// the keys are in shared links (#tab=dashboard, #tab=live): keep them.
const TABS = [
	{
		label: '번역',
		role: 'viewer',
		views: [
			{ key: 'dashboard', label: '기간별 통계', render: (panel) => dashboard.render(panel) },
			{ key: 'live', label: '실시간', render: (panel) => renderLive(panel) }
		]
	},
	{ label: '출처 찾기', role: 'viewer', views: [{ key: 'cite', render: (panel) => citeReport.render(panel) }] },
	{ label: '권한 관리', role: 'admin', views: [{ key: 'access', render: (panel) => renderAccess(panel) }] }
];

const visibleTabs = () => TABS.filter((t) => t.role === 'viewer' || statsState.me.role === 'admin');

// The URL hash keeps the open tab and its filters, so a reload or a
// shared link shows the same view: #tab=dashboard&range=30d&unit=day&user=...
const readHash = () => new URLSearchParams(window.location.hash.replace(/^#/, ''));

const writeHash = () => {
	const params = new URLSearchParams();
	params.set('tab', statsState.tab);
	if (REPORTS[statsState.tab]) REPORTS[statsState.tab].hashParams(params);
	if (statsState.tab === 'live') liveHashParams(params);
	history.replaceState(null, '', '#' + params.toString());
};

// key: of the view that the button opens
const tabButton = (cls, label, active, key) => el('button', {
	class: cls + (active ? ' is-active' : ''),
	type: 'button',
	role: 'tab',
	'aria-selected': String(active)
}, [label]).on('click', () => {
	statsState.tab = key;
	writeHash();
	renderApp();
});

const renderApp = () => {
	stopLive();
	const tabs = visibleTabs();
	const tabOf = (key) => tabs.find((t) => t.views.some((v) => v.key === key));
	if (!tabOf(statsState.tab)) statsState.tab = tabs[0].views[0].key;
	const tab = tabOf(statsState.tab);
	const view = tab.views.find((v) => v.key === statsState.tab);

	// A tab opens its first view
	const tabBar = el('div', { class: 'wvs-tabs', role: 'tablist' },
		tabs.map((t) => tabButton('wvs-tab', t.label, t === tab, t.views[0].key)));
	const viewBar = tab.views.length > 1 ? el('div', { class: 'wvs-views', role: 'tablist', 'aria-label': tab.label + ' 보기' },
		tab.views.map((v) => tabButton('wvs-view', v.label, v === view, v.key))) : null;

	const tzToggle = el('span', { class: 'wvs-seg', title: '시간대' }, Object.keys(STATS.TIMEZONES).map((tz) =>
		el('button', { type: 'button', class: tz === statsState.tz ? 'is-active' : '' }, [STATS.TIMEZONES[tz].label])
			.on('click', () => {
				if (statsState.tz === tz) return;
				statsState.tz = tz;
				saveTimezone(tz);
				renderApp();
			})
	));

	const who = el('span', { class: 'wvs-user' }, [
		statsState.me.username + ' (' + (statsState.me.role === 'admin' ? '관리자' : '열람자') + ')'
	]);

	const panel = el('div', { class: 'wvs-content' });
	hideTooltip();
	$root.empty().append(el('div', { class: 'wvs-bar' }, [tabBar, tzToggle, who]), viewBar, panel, $tooltip);
	view.render(panel);
};

//#endregion


//#region Tabs: dashboard and 출처 찾기 (reports)

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일']; // Monday first, as the server sends
const RANGE_PRESETS = [
	{ key: '7d', label: '7일', days: 7 },
	{ key: '30d', label: '30일', days: 30 },
	{ key: '90d', label: '90일', days: 90 },
	{ key: 'year', label: '올해' },
	{ key: 'all', label: '전체' },
	{ key: 'custom', label: '기간 지정' }
];
const UNIT_OPTIONS = [
	{ key: 'day', label: '일' },
	{ key: 'week', label: '주' },
	{ key: 'month', label: '월' }
];

// Today's date in the chosen zone, as wall-clock ms at midnight (read as UTC)
const zoneToday = () => {
	const wall = Date.now() + STATS.TIMEZONES[statsState.tz].offsetMinutes * 60 * 1000;
	return wall - (wall % DAY_MS);
};

const isoDate = (ms) => new Date(ms).toISOString().slice(0, 10);

const fmtNum = (n) => Number(n).toLocaleString('ko-KR');

const fmtBucket = (bucket, unit, long) => {
	const [y, m, day] = bucket.split('-');
	if (unit === 'month') return long ? y + '년 ' + Number(m) + '월' : y + '-' + m;
	if (unit === 'week') return long ? bucket + ' 주' : m + '-' + day;
	if (!long) return m + '-' + day;
	const wd = (new Date(bucket + 'T00:00:00Z').getUTCDay() + 6) % 7;
	return bucket + ' (' + WEEKDAYS[wd] + ')';
};

// Night mode of the skin (Vector 2022 / Minerva): explicit, or following the OS
const isDarkMode = () => {
	const cls = document.documentElement.classList;
	if (cls.contains('skin-theme-clientpref-night')) return true;
	return cls.contains('skin-theme-clientpref-os') && window.matchMedia &&
		window.matchMedia('(prefers-color-scheme: dark)').matches;
};

// Sequential blue ramp (light: pale -> dark; dark mode: dark -> pale, so "zero" sits near the surface)
const SEQ_RAMP = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'];
const seqColor = (value, max) => {
	if (!value || !max) return null;
	const ramp = isDarkMode() ? SEQ_RAMP.slice().reverse() : SEQ_RAMP;
	const i = Math.min(ramp.length - 1, Math.floor((value / max) * ramp.length));
	return ramp[i];
};

//#region Tooltip

const $tooltip = $('<div>', { class: 'wvs-tooltip', role: 'tooltip' }).hide();

// rows: [{ value, label, color? }] - value leads, label follows
const showTooltip = (event, heading, rows) => {
	$tooltip.empty().append(el('div', { class: 'wvs-tooltip-head' }, [heading]));
	rows.forEach((r) => {
		$tooltip.append(el('div', { class: 'wvs-tooltip-row' }, [
			r.color ? el('span', { class: 'wvs-key', style: 'background:' + r.color }) : null,
			el('strong', {}, [r.value]),
			el('span', { class: 'wvs-muted' }, [' ' + r.label])
		]));
	});
	const rootOffset = $root.offset();
	let x;
	let y;
	if (event.type === 'focus' || event.type === 'focusin') {
		const rect = event.currentTarget.getBoundingClientRect();
		x = rect.left + rect.width / 2 + window.scrollX - rootOffset.left;
		y = rect.top + window.scrollY - rootOffset.top;
	} else {
		x = event.pageX - rootOffset.left;
		y = event.pageY - rootOffset.top;
	}
	$tooltip.show();
	const w = $tooltip.outerWidth();
	const maxX = $root.width() - w - 4;
	$tooltip.css({ left: Math.max(4, Math.min(maxX, x + 12)) + 'px', top: (y - $tooltip.outerHeight() - 10) + 'px' });
};

const hideTooltip = () => $tooltip.hide();

// Hover + keyboard focus on one SVG hit target
const bindTooltip = (node, heading, rows) => {
	node.setAttribute('tabindex', '0');
	node.setAttribute('aria-label', heading + ': ' + rows.map((r) => r.label + ' ' + r.value).join(', '));
	$(node)
		.on('pointermove focus', (e) => showTooltip(e, heading, rows))
		.on('pointerleave blur', hideTooltip);
};

//#endregion

//#region SVG helpers

const SVG_NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs) => {
	const node = document.createElementNS(SVG_NS, tag);
	Object.keys(attrs || {}).forEach((k) => node.setAttribute(k, attrs[k]));
	return node;
};

const svgText = (attrs, text) => {
	const node = svgEl('text', attrs);
	node.textContent = text;
	return node;
};

// Column with a 4px rounded top and a square base
const columnPath = (x, yTop, w, h) => {
	if (h <= 0) return '';
	const r = Math.min(4, w / 2, h);
	return 'M' + x + ',' + (yTop + h) + 'V' + (yTop + r) + 'Q' + x + ',' + yTop + ' ' + (x + r) + ',' + yTop +
		'H' + (x + w - r) + 'Q' + (x + w) + ',' + yTop + ' ' + (x + w) + ',' + (yTop + r) + 'V' + (yTop + h) + 'Z';
};

// 0 and up to 4 "nice" gridline values covering max
const niceTicks = (max) => {
	if (max <= 0) return [0, 1];
	const rough = max / 4;
	const pow = Math.pow(10, Math.floor(Math.log10(rough)));
	const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough);
	const ticks = [];
	for (let v = 0; v < max + step; v += step) ticks.push(v);
	return ticks;
};

/**
 * Column chart over buckets; one series or a stack.
 * series: [{ key, label, color }] bottom to top. Each bucket row has row[key].
 */
const columnChart = (rows, series, unit, totalLabel) => {
	const width = Math.max(320, Math.floor($root.width() || 800));
	const height = 220;
	const m = { top: 12, right: 8, bottom: 24, left: 44 };
	const plotW = width - m.left - m.right;
	const plotH = height - m.top - m.bottom;
	const totals = rows.map((r) => series.reduce((sum, s) => sum + r[s.key], 0));
	const ticks = niceTicks(Math.max(0, ...totals));
	const top = ticks[ticks.length - 1];
	const y = (v) => m.top + plotH - (v / top) * plotH;

	const svg = svgEl('svg', { width, height, viewBox: '0 0 ' + width + ' ' + height, class: 'wvs-chart', role: 'img' });
	ticks.forEach((t) => {
		svg.appendChild(svgEl('line', { x1: m.left, x2: width - m.right, y1: y(t), y2: y(t), class: t === 0 ? 'wvs-axis' : 'wvs-grid' }));
		svg.appendChild(svgText({ x: m.left - 6, y: y(t) + 4, 'text-anchor': 'end', class: 'wvs-tick' }, fmtNum(t)));
	});

	const band = plotW / Math.max(1, rows.length);
	const barW = Math.max(1, Math.min(24, band - 2));
	const labelEvery = Math.max(1, Math.ceil(48 / band));
	rows.forEach((row, i) => {
		const x = m.left + i * band + (band - barW) / 2;
		let base = 0;
		series.forEach((s, si) => {
			const v = row[s.key];
			if (!v) return;
			const yTop = y(base + v);
			// 2px surface gap between stacked segments
			const h = y(base) - yTop - (si > 0 && base > 0 ? 2 : 0);
			const isTop = series.slice(si + 1).every((n) => !row[n.key]);
			svg.appendChild(svgEl('path', {
				d: isTop ? columnPath(x, yTop, barW, h) : 'M' + x + ',' + yTop + 'h' + barW + 'v' + h + 'h-' + barW + 'Z',
				fill: s.color,
				class: 'wvs-mark'
			}));
			base += v;
		});
		if (i % labelEvery === 0) {
			svg.appendChild(svgText({ x: x + barW / 2, y: height - 6, 'text-anchor': 'middle', class: 'wvs-tick' }, fmtBucket(row.bucket, unit, false)));
		}
		// Hit target: the whole band, full height
		const hit = svgEl('rect', { x: m.left + i * band, y: m.top, width: band, height: plotH, class: 'wvs-hit' });
		const tipRows = series.slice().reverse().map((s) => ({ value: fmtNum(row[s.key]), label: s.label, color: series.length > 1 ? s.color : null }));
		if (series.length > 1) tipRows.push({ value: fmtNum(totals[i]), label: totalLabel });
		bindTooltip(hit, fmtBucket(row.bucket, unit, true), tipRows);
		svg.appendChild(hit);
	});
	return svg;
};

const heatmapChart = (grid) => {
	const max = Math.max(0, ...grid.map((r) => Math.max(...r)));
	const cell = Math.max(14, Math.min(28, Math.floor(((($root.width() || 800) - 40) / 24) - 2)));
	const m = { top: 18, left: 28 };
	const width = m.left + 24 * (cell + 2);
	const height = m.top + 7 * (cell + 2);
	const svg = svgEl('svg', { width, height, viewBox: '0 0 ' + width + ' ' + height, class: 'wvs-chart', role: 'img' });
	for (let h = 0; h < 24; h += 3) {
		svg.appendChild(svgText({ x: m.left + h * (cell + 2) + cell / 2, y: 12, 'text-anchor': 'middle', class: 'wvs-tick' }, String(h)));
	}
	grid.forEach((row, wd) => {
		svg.appendChild(svgText({ x: m.left - 8, y: m.top + wd * (cell + 2) + cell / 2 + 4, 'text-anchor': 'end', class: 'wvs-tick' }, WEEKDAYS[wd]));
		row.forEach((v, h) => {
			const color = seqColor(v, max);
			const rect = svgEl('rect', {
				x: m.left + h * (cell + 2),
				y: m.top + wd * (cell + 2),
				width: cell,
				height: cell,
				rx: 2,
				class: 'wvs-cell' + (color ? '' : ' is-empty')
			});
			if (color) rect.setAttribute('fill', color);
			bindTooltip(rect, WEEKDAYS[wd] + '요일 ' + h + '시', [{ value: fmtNum(v), label: '건' }]);
			svg.appendChild(rect);
		});
	});
	return svg;
};

//#endregion

//#region Report: filters, loading

const kpiTile = (label, value, deltaNode) => el('div', { class: 'wvs-kpi' }, [
	el('div', { class: 'wvs-kpi-label' }, [label]),
	el('div', { class: 'wvs-kpi-value' }, [value]),
	deltaNode || null
]);

const segmented = (options, current, onPick, label) => el('span', { class: 'wvs-seg', role: 'group', 'aria-label': label },
	options.map((o) => el('button', { type: 'button', class: o.key === current ? 'is-active' : '', 'aria-pressed': String(o.key === current) }, [o.label])
		.on('click', () => onPick(o.key))));

/**
 * A tab with a report for a period: the filters above it, loading, and the URL hash.
 * path: of the statistics API, which takes from, to, tz, unit, user and title.
 * draw(data, report): fills the report from the answer. titleChip(title): the title filter's text.
 */
const createReport = ({ path, draw, titleChip }) => {
	const filters = {
		range: '30d',
		from: null, // custom range only, 'YYYY-MM-DD'
		to: null,
		unit: 'day',
		user: null,
		title: null
	};
	let ui = null; // { controls, body, status }
	// Last response and the request that is in flight (older responses are ignored)
	let last = null;
	let requestId = 0;

	const readHash = (hash) => {
		if (RANGE_PRESETS.some((r) => r.key === hash.get('range'))) filters.range = hash.get('range');
		if (UNIT_OPTIONS.some((u) => u.key === hash.get('unit'))) filters.unit = hash.get('unit');
		const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
		if (filters.range === 'custom') {
			if (isDate(hash.get('from')) && isDate(hash.get('to'))) {
				filters.from = hash.get('from');
				filters.to = hash.get('to');
			} else {
				filters.range = '30d';
			}
		}
		filters.user = hash.get('user') || null;
		filters.title = hash.get('title') || null;
	};

	const hashParams = (params) => {
		params.set('range', filters.range);
		params.set('unit', filters.unit);
		if (filters.range === 'custom') {
			params.set('from', filters.from);
			params.set('to', filters.to);
		}
		if (filters.user) params.set('user', filters.user);
		if (filters.title) params.set('title', filters.title);
	};

	// { from, to } local dates for the API, or {} for all time
	const dates = () => {
		const today = zoneToday();
		if (filters.range === 'all') return {};
		if (filters.range === 'custom') return { from: filters.from, to: filters.to };
		if (filters.range === 'year') {
			const y = new Date(today).getUTCFullYear();
			return { from: y + '-01-01', to: isoDate(today) };
		}
		const preset = RANGE_PRESETS.find((r) => r.key === filters.range);
		return { from: isoDate(today - (preset.days - 1) * DAY_MS), to: isoDate(today) };
	};

	const load = () => {
		const params = new URLSearchParams(Object.assign({ tz: statsState.tz, unit: filters.unit }, dates()));
		if (filters.user) params.set('user', filters.user);
		if (filters.title) params.set('title', filters.title);
		const id = ++requestId;
		// Refetch keeps the frame: the old render stays, dimmed
		ui.body.addClass('is-loading');
		ui.status.removeClass('wvs-error').text('불러오는 중…');
		statsApi(path + '?' + params.toString()).then((data) => {
			if (id !== requestId) return;
			last = data;
			draw(data, report);
			const t = new Date(data.generatedAt);
			ui.status.text('갱신 ' + formatTs(t.toISOString().slice(0, 19).replace('T', ' ')).slice(11));
		}).catch((err) => {
			if (id !== requestId) return;
			ui.status.addClass('wvs-error').text('불러오지 못했습니다: ' + err.message);
		}).then(() => {
			if (id === requestId) ui.body.removeClass('is-loading');
		});
	};

	const set = (changes) => {
		Object.assign(filters, changes);
		writeHash();
		load();
		renderControls();
	};

	const renderControls = () => {
		const rangeSeg = segmented(RANGE_PRESETS, filters.range, (key) => {
			if (key === 'custom') {
				const r = dates();
				const today = isoDate(zoneToday());
				set({ range: 'custom', from: r.from || isoDate(zoneToday() - 29 * DAY_MS), to: r.to || today });
				return;
			}
			// A day per column over all time is usually too many columns
			set({ range: key, unit: key === 'all' && filters.unit === 'day' ? 'week' : filters.unit });
		}, '기간');

		let custom = null;
		if (filters.range === 'custom') {
			const fromInput = el('input', { type: 'date', value: filters.from, 'aria-label': '시작일' });
			const toInput = el('input', { type: 'date', value: filters.to, 'aria-label': '종료일' });
			const apply = el('button', { type: 'button', class: 'wvs-btn' }, ['적용']).on('click', () => {
				const from = fromInput.val();
				const to = toInput.val();
				if (!from || !to || from > to) {
					mw.notify('시작일이 종료일보다 늦을 수 없습니다.', { type: 'error' });
					return;
				}
				set({ from, to });
			});
			custom = el('span', { class: 'wvs-form' }, [fromInput, '~', toInput, apply]);
		}

		const unitSeg = segmented(UNIT_OPTIONS, filters.unit, (key) => set({ unit: key }), '단위');

		// display: what to show for the value (default: the value itself)
		const chip = (label, value, key, display) => (value ? el('span', { class: 'wvs-chip' }, [
			label + ': ',
			el('strong', {}, [display || value]),
			el('button', { type: 'button', 'aria-label': label + ' 필터 해제', title: '필터 해제' }, ['✕'])
				.on('click', () => set({ [key]: null }))
		]) : null);

		const refresh = el('button', { type: 'button', class: 'wvs-btn' }, ['새로고침']).on('click', load);

		ui.controls.empty().append(
			rangeSeg, custom, unitSeg,
			chip('사용자', filters.user, 'user'),
			chip('문서', filters.title, 'title', filters.title && titleChip ? titleChip(filters.title) : null),
			el('span', { class: 'wvs-spacer' }), ui.status, refresh
		);
	};

	const render = (panel) => {
		ui = {
			controls: el('div', { class: 'wvs-controls' }),
			status: el('span', { class: 'wvs-muted wvs-status' }),
			body: el('div', { class: 'wvs-dash-body' })
		};
		panel.append(ui.controls, ui.body);
		renderControls();
		if (last && last.params.tz === statsState.tz) draw(last, report);
		load();
	};

	const report = {
		readHash,
		hashParams,
		render,
		set,
		body: () => ui.body,
		// Charts at the new width (data is kept)
		redraw: () => { if (ui && last && $.contains(document, ui.body[0])) draw(last, report); }
	};
	return report;
};

const card = (title, children, extra) => el('section', { class: 'wvs-panel' }, [
	el('div', { class: 'wvs-card-head' }, [el('h3', {}, [title]), extra || null])
].concat(children));

const legend = (items) => el('div', { class: 'wvs-legend' }, items.map((i) =>
	el('span', {}, [el('span', { class: 'wvs-key wvs-key-box', style: 'background:' + i.color }), i.label])));

//#endregion

//#region Dashboard

const seriesColors = () => {
	const css = getComputedStyle($root[0]);
	return [css.getPropertyValue('--wvs-series-1').trim() || '#257de0', css.getPropertyValue('--wvs-series-2').trim() || '#f47230'];
};

const UNIT_LABELS = { day: '일별', week: '주별', month: '월별' };

// Change against the previous period of the same length (none for "all time")
const deltaOf = (data) => (value, prev) => (data.previous && prev !== null && prev !== undefined ? deltaLine(value, prev, '이전 기간 대비') : null);

const chartBox = (chart) => el('div', { class: 'wvs-chart-wrap' }, [chart]);

// The numbers of a time chart. columns: [{ label, value(row) }]
const seriesTable = (rows, unit, columns) => el('details', { class: 'wvs-table-view' }, [
	el('summary', {}, ['표로 보기']),
	el('table', { class: 'wikitable' }, [
		el('thead', {}, [el('tr', {}, ['기간'].concat(columns.map((c) => c.label)).map((h) => el('th', {}, [h])))]),
		el('tbody', {}, rows.map((r) => el('tr', {}, [el('td', {}, [fmtBucket(r.bucket, unit, true)])]
			.concat(columns.map((c) => el('td', {}, [fmtNum(c.value(r))]))))))
	])
]);

const drawDashboard = (data, report) => {
	const s = data.summary;
	const p = data.previous;
	const avg = s.users ? s.requests / s.users : 0;
	const prevAvg = p ? (p.users ? p.requests / p.users : 0) : null;
	const unit = data.params.unit;
	const [c1, c2] = seriesColors();
	const delta = deltaOf(data);
	const kpis = el('div', { class: 'wvs-kpis' }, [
		kpiTile('번역 요청', fmtNum(s.requests), delta(s.requests, p && p.requests)),
		kpiTile('사용자', fmtNum(s.users), delta(s.users, p && p.users)),
		kpiTile('고유 문서', fmtNum(s.titles), delta(s.titles, p && p.titles)),
		kpiTile('1인당 평균 요청', avg.toFixed(1), delta(avg, prevAvg)),
		kpiTile('지금 활성 (최근 ' + data.activeNow.minutes + '분)', fmtNum(data.activeNow.users) + '명')
	]);

	const rows = data.timeseries.map((r) => Object.assign({}, r, { returning: r.users - r.newUsers }));
	const unitLabel = UNIT_LABELS[unit];
	const empty = !s.requests;
	report.body().empty().append(
		kpis,
		empty ? el('div', { class: 'wvs-panel wvs-muted' }, ['이 기간에 기록된 번역 요청이 없습니다.']) : [
			card(unitLabel + ' 번역 요청', [chartBox(columnChart(rows, [{ key: 'requests', label: '요청', color: c1 }], unit))]),
			card(unitLabel + ' 활성 사용자', [
				chartBox(columnChart(rows, [
					{ key: 'returning', label: '재방문', color: c1 },
					{ key: 'newUsers', label: '신규', color: c2 }
				], unit, '활성 사용자')),
				el('p', { class: 'wvs-muted wvs-note' }, ['신규: 그 기간에 처음으로 번역을 요청한 사용자']),
				seriesTable(rows, unit, [
					{ label: '요청', value: (r) => r.requests },
					{ label: '활성 사용자', value: (r) => r.users },
					{ label: '신규', value: (r) => r.newUsers },
					{ label: '재방문', value: (r) => r.returning }
				])
			], legend([{ label: '재방문', color: c1 }, { label: '신규', color: c2 }])),
			card('요일 × 시간 (' + STATS.TIMEZONES[statsState.tz].label + ')', [chartBox(heatmapChart(data.heatmap))]),
			el('div', { class: 'wvs-grid2' }, [
				card('상위 사용자', [topUsersTable(data.topUsers, s.requests, report)]),
				card('상위 문서', [topTitlesTable(data.topTitles, report)])
			])
		]
	);
};

const deltaLine = (value, prev, prevLabel) => {
	let text;
	if (prev === 0) {
		text = value === 0 ? '변화 없음' : '이전 기간 0';
	} else {
		const pct = ((value - prev) / prev) * 100;
		const sign = pct > 0 ? '▲ ' : pct < 0 ? '▼ ' : '';
		text = sign + Math.abs(pct).toFixed(Math.abs(pct) < 10 ? 1 : 0) + '%';
	}
	return el('div', { class: 'wvs-kpi-delta' }, [text + ' ', el('span', { class: 'wvs-muted' }, [prevLabel])]);
};

const filterLink = (text, onClick, title) => el('a', { href: '#', title: title || '이 값으로 필터' }, [text]).on('click', (e) => {
	e.preventDefault();
	onClick();
});

// A user name that filters the report, and the link to the user page
const userFilterCell = (username, report) => el('td', { class: 'wvs-nowrap' }, [
	filterLink(username, () => report.set({ user: username })),
	' ',
	el('a', { href: mw.util.getUrl('User:' + username), target: '_blank', rel: 'noopener', class: 'wvs-ext', title: '사용자 문서' }, ['↗'])
]);

// width: of the bar (0 to 1); share: the number beside it
const shareCell = (width, share) => el('td', { class: 'wvs-nowrap' }, [el('span', { class: 'wvs-share' }, [
	el('span', { class: 'wvs-share-bar', style: 'width:' + (width * 100).toFixed(1) + '%' })
]), ' ' + (share * 100).toFixed(1) + '%']);

const topUsersTable = (users, total, report) => {
	if (!users.length) return el('p', { class: 'wvs-muted' }, ['없음']);
	return el('table', { class: 'wikitable wvs-rank' }, [
		el('thead', {}, [el('tr', {}, ['#', '사용자', '요청', '비율', '문서', '최근'].map((h) => el('th', {}, [h])))]),
		el('tbody', {}, users.map((u, i) => {
			const share = total ? u.requests / total : 0;
			// Bar length relative to the top user, so the rows compare; the label is the share of all requests
			const barWidth = users[0].requests ? u.requests / users[0].requests : 0;
			return el('tr', {}, [
				el('td', {}, [i + 1]),
				userFilterCell(u.username, report),
				el('td', { class: 'wvs-num' }, [fmtNum(u.requests)]),
				shareCell(barWidth, share),
				el('td', { class: 'wvs-num' }, [fmtNum(u.titles)]),
				tsCell(u.lastTs)
			]);
		}))
	]);
};

const topTitlesTable = (titles, report) => {
	if (!titles.length) return el('p', { class: 'wvs-muted' }, ['없음']);
	return el('table', { class: 'wikitable wvs-rank' }, [
		el('thead', {}, [el('tr', {}, ['#', '문서', '요청', '사용자', '최근'].map((h) => el('th', {}, [h])))]),
		el('tbody', {}, titles.map((t, i) => el('tr', {}, [
			el('td', {}, [i + 1]),
			el('td', {}, [t.title === null
				? el('span', { class: 'wvs-muted' }, ['(제목 없음)'])
				// The filter keeps the recorded title (with its language code)
				: titleLabel(t.title, (shown) => filterLink(shown, () => report.set({ title: t.title })))]),
			el('td', { class: 'wvs-num' }, [fmtNum(t.requests)]),
			el('td', { class: 'wvs-num' }, [fmtNum(t.users)]),
			tsCell(t.lastTs)
		])))
	]);
};

const dashboard = createReport({ path: '/dashboard', draw: drawDashboard, titleChip: (title) => titleLabel(title) });

//#endregion

//#region 출처 찾기

// How far a search got (status of cite_events)
const CITE_STATUSES = [
	{ key: 'ok', label: '정밀 확인까지 완료' },
	{ key: 'partial', label: '일부 문장만 정밀 확인' },
	{ key: 'quick_only', label: '빠른 확인만 완료' },
	{ key: 'failed', label: '실패 (AI 응답 없음)' }
];
// The same words as in the tab of v2 (WV.cite.VERDICTS)
const CITE_VERDICTS = [
	{ key: 'match', label: '내용 일치' },
	{ key: 'partial', label: '일부만 일치' },
	{ key: 'conflict', label: '내용이 다름' },
	{ key: 'none', label: '찾지 못함' }
];

const fmtSeconds = (ms) => (ms / 1000).toFixed(1) + '초';

// Parts of a whole, in a fixed order. rows: [{ key, label }]
const partsTable = (heads, rows, counts) => {
	const total = rows.reduce((sum, r) => sum + counts[r.key], 0);
	return el('table', { class: 'wikitable wvs-rank' }, [
		el('thead', {}, [el('tr', {}, heads.map((h) => el('th', {}, [h])))]),
		el('tbody', {}, rows.map((r) => {
			const share = total ? counts[r.key] / total : 0;
			return el('tr', {}, [el('td', {}, [r.label]), el('td', { class: 'wvs-num' }, [fmtNum(counts[r.key])]), shareCell(share, share)]);
		}))
	]);
};

const citeRankTable = (heads, rows, nameCell, others) => {
	if (!rows.length) return el('p', { class: 'wvs-muted' }, ['없음']);
	return el('table', { class: 'wikitable wvs-rank' }, [
		el('thead', {}, [el('tr', {}, ['#'].concat(heads, '최근').map((h) => el('th', {}, [h])))]),
		el('tbody', {}, rows.map((r, i) => el('tr', {}, [
			el('td', {}, [i + 1]),
			nameCell(r),
			el('td', { class: 'wvs-num' }, [fmtNum(r.searches)]),
			el('td', { class: 'wvs-num' }, [fmtNum(r.savedRefs)]),
			el('td', { class: 'wvs-num' }, [fmtNum(others(r))]),
			tsCell(r.lastTs)
		])))
	]);
};

const drawCite = (data, report) => {
	const s = data.summary;
	const p = data.previous;
	const unit = data.params.unit;
	const [c1] = seriesColors();
	const delta = deltaOf(data);
	const adoptedShare = (x) => (x.searches ? (x.adopted / x.searches) * 100 : 0);
	const kpis = el('div', { class: 'wvs-kpis' }, [
		kpiTile('검색', fmtNum(s.searches), delta(s.searches, p && p.searches)),
		kpiTile('사용자', fmtNum(s.users), delta(s.users, p && p.users)),
		kpiTile('고유 문서', fmtNum(s.titles), delta(s.titles, p && p.titles)),
		kpiTile('저장된 각주', fmtNum(s.savedRefs), delta(s.savedRefs, p && p.savedRefs)),
		kpiTile('각주 저장률', s.searches ? adoptedShare(s).toFixed(1) + '%' : '—',
			s.searches ? el('div', { class: 'wvs-kpi-delta wvs-muted' }, [fmtNum(s.searches) + '건 중 ' + fmtNum(s.adopted) + '건']) : null),
		kpiTile('평균 소요 시간', s.durationMs === null ? '—' : fmtSeconds(s.durationMs),
			s.durationMs === null ? null : delta(s.durationMs, p && p.durationMs))
	]);

	if (!s.searches && !s.savedRefs) {
		report.body().empty().append(kpis, el('div', { class: 'wvs-panel wvs-muted' }, ['이 기간에 기록된 출처 찾기가 없습니다.']));
		return;
	}
	const rows = data.timeseries;
	report.body().empty().append(
		kpis,
		card(UNIT_LABELS[unit] + ' 검색', [
			chartBox(columnChart(rows, [{ key: 'searches', label: '검색', color: c1 }], unit)),
			seriesTable(rows, unit, [
				{ label: '검색', value: (r) => r.searches },
				{ label: '사용자', value: (r) => r.users },
				{ label: '저장된 각주', value: (r) => r.savedRefs }
			])
		]),
		card(UNIT_LABELS[unit] + ' 저장된 각주', [
			chartBox(columnChart(rows, [{ key: 'savedRefs', label: '저장된 각주', color: c1 }], unit)),
			el('p', { class: 'wvs-muted wvs-note' }, ['문서를 저장한 날짜를 기준으로 셉니다. 검색한 날과 다를 수 있습니다.'])
		]),
		el('div', { class: 'wvs-grid2' }, [
			card('문장별 판정', [
				partsTable(['판정', '문장', '비율'], CITE_VERDICTS, s.verdicts),
				el('p', { class: 'wvs-muted wvs-note' }, ['실패한 검색을 뺀 문장 ' + fmtNum(s.sentences) + '개 기준. 확인하지 못한 문장은 \'찾지 못함\'에 들어갑니다.'])
			]),
			card('검색 결과', [
				partsTable(['결과', '검색', '비율'], CITE_STATUSES, s.statuses),
				el('p', { class: 'wvs-muted wvs-note' }, ['AI 토큰: 입력 ' + fmtNum(s.tokens.in) + ' · 출력 ' + fmtNum(s.tokens.out)])
			])
		]),
		el('div', { class: 'wvs-grid2' }, [
			card('상위 사용자', [citeRankTable(['사용자', '검색', '저장된 각주', '문서'], data.topUsers,
				(u) => userFilterCell(u.username, report), (u) => u.titles)]),
			card('상위 문서', [citeRankTable(['문서', '검색', '저장된 각주', '사용자'], data.topTitles,
				(t) => el('td', {}, [
					filterLink(t.title, () => report.set({ title: t.title })), ' ',
					el('a', { href: mw.util.getUrl(t.title), target: '_blank', rel: 'noopener', class: 'wvs-ext', title: '문서 열기' }, ['↗'])
				]), (t) => t.users)])
		])
	);
};

const citeReport = createReport({ path: '/cite', draw: drawCite });

//#endregion

// By key of their tab
const REPORTS = { dashboard, cite: citeReport };

let reportResizeTimer = null;
$(window).on('resize', () => {
	clearTimeout(reportResizeTimer);
	reportResizeTimer = setTimeout(() => {
		if (REPORTS[statsState.tab]) REPORTS[statsState.tab].redraw();
	}, 200);
});

//#endregion


//#region Tab: live

// Polls /api/stats/live every LIVE_POLL_MS while the tab is open, visible and not paused.
// Events are followed by id (see statsLiveService.js on the server).
const LIVE_POLL_MS = 5000;
const LIVE_RETRY_MS = 15000;
const LIVE_MAX_ROWS = 1000; // oldest rows are dropped past this while tracking
const LIVE_DELAY_MS = 60 * 1000; // a row this much older than the row before it is marked "late"
const LIVE_LIMITS = [10, 50, 100];
const LIVE_WINDOWS = [
	{ key: 15, label: '15분' },
	{ key: 60, label: '1시간' },
	{ key: 1440, label: '24시간' }
];
const STATUS_LABELS = { requested: '요청' };

statsState.live = { limit: 10, window: 15, user: null, paused: false };

// One run per render of the tab; a newer run makes the older one stop
let liveRun = null;

const readLiveHash = (hash) => {
	const l = statsState.live;
	const limit = Number(hash.get('limit'));
	if (LIVE_LIMITS.includes(limit)) l.limit = limit;
	const windowMin = Number(hash.get('window'));
	if (LIVE_WINDOWS.some((w) => w.key === windowMin)) l.window = windowMin;
	l.user = hash.get('user') || null;
};

const liveHashParams = (params) => {
	const l = statsState.live;
	params.set('limit', String(l.limit));
	params.set('window', String(l.window));
	if (l.user) params.set('user', l.user);
};

const stopLive = () => {
	if (liveRun) clearTimeout(liveRun.timer);
	liveRun = null;
};

const liveTime = (iso) => formatTs(iso.slice(0, 19).replace('T', ' ')).slice(11);

const renderLive = (panel) => {
	stopLive();
	const run = {
		timer: null,
		maxId: null, // newest id shown; null until the first answer
		minId: null,
		hasOlder: false,
		unseen: 0,
		lastCheck: null,
		error: null,
		ui: {}
	};
	liveRun = run;
	const ui = run.ui;

	// --- active users ---
	ui.activeCount = el('span', { class: 'wvs-muted' });
	ui.activeBox = el('div', {}, [el('p', { class: 'wvs-muted' }, ['불러오는 중…'])]);
	const windowSeg = () => segmented(LIVE_WINDOWS, statsState.live.window, (key) => {
		statsState.live.window = key;
		writeHash();
		ui.windowSlot.empty().append(windowSeg());
		pollLive(run);
	}, '활성 기준 시간');
	ui.windowSlot = el('span', {}, [windowSeg()]);

	// --- events ---
	ui.toggle = el('button', { type: 'button', class: 'wvs-btn' }).on('click', () => {
		statsState.live.paused = !statsState.live.paused;
		if (statsState.live.paused) clearTimeout(run.timer);
		else pollLive(run);
		updateLiveStatus(run);
	});
	const limitSeg = segmented(LIVE_LIMITS.map((n) => ({ key: n, label: n + '건' })), statsState.live.limit, (key) => {
		statsState.live.limit = key;
		writeHash();
		renderApp();
	}, '처음 표시할 건수');
	const userChip = statsState.live.user ? el('span', { class: 'wvs-chip' }, [
		'사용자: ',
		el('strong', {}, [statsState.live.user]),
		el('button', { type: 'button', 'aria-label': '사용자 필터 해제', title: '필터 해제' }, ['✕']).on('click', () => setLiveUser(null))
	]) : null;
	ui.status = el('span', { class: 'wvs-muted wvs-status', 'aria-live': 'polite' });
	ui.badge = el('button', { type: 'button', class: 'wvs-new-badge' }).hide().on('click', () => {
		const top = ui.table[0].getBoundingClientRect().top + window.scrollY - 60;
		window.scrollTo({ top, behavior: 'smooth' });
		run.unseen = 0;
		ui.badge.hide();
	});
	ui.tbody = el('tbody');
	ui.table = el('table', { class: 'wikitable wvs-rank wvs-live-table' }, [
		el('thead', {}, [el('tr', {}, ['ID', '시각', '사용자', '문서', '상태'].map((h) => el('th', {}, [h])))]),
		ui.tbody
	]);
	ui.empty = el('p', { class: 'wvs-muted' }, ['불러오는 중…']);
	ui.older = el('button', { type: 'button', class: 'wvs-btn' }).hide().on('click', () => loadOlder(run));

	panel.append(
		card('활성 사용자', [ui.activeCount, ui.activeBox], ui.windowSlot),
		card('최근 번역 요청', [
			el('div', { class: 'wvs-controls' }, [ui.toggle, limitSeg, userChip, el('span', { class: 'wvs-spacer' }), ui.status]),
			ui.badge,
			ui.empty,
			ui.table,
			ui.older
		])
	);
	updateLiveStatus(run);
	pollLive(run);
};

const setLiveUser = (user) => {
	statsState.live.user = user;
	writeHash();
	renderApp();
};

const updateLiveStatus = (run) => {
	const ui = run.ui;
	const paused = statsState.live.paused;
	ui.toggle.text(paused ? '▶ 추적 재개' : '⏸ 일시정지').attr('aria-pressed', String(paused));
	let text;
	if (run.error) text = '확인 실패: ' + run.error + ' (잠시 후 다시 시도)';
	else if (paused) text = '일시정지됨';
	else if (document.hidden) text = '탭이 숨겨져 있어 멈춤';
	else text = (LIVE_POLL_MS / 1000) + '초마다 확인';
	if (run.lastCheck) text += ' · 마지막 확인 ' + liveTime(run.lastCheck);
	ui.status.toggleClass('wvs-error', Boolean(run.error)).text(text);
};

const isCurrentRun = (run) => run === liveRun && statsState.tab === 'live' && $.contains(document, run.ui.tbody[0]);

const scheduleLive = (run, ms) => {
	clearTimeout(run.timer);
	run.timer = setTimeout(() => pollLive(run), ms);
};

function pollLive(run) {
	if (!isCurrentRun(run)) return;
	clearTimeout(run.timer);
	if (statsState.live.paused || document.hidden) {
		updateLiveStatus(run);
		return;
	}
	// One request at a time, or two answers could add the same rows twice
	if (run.inFlight) {
		run.again = true;
		return;
	}
	const l = statsState.live;
	const params = new URLSearchParams({ limit: String(l.limit), window: String(l.window) });
	if (l.user) params.set('user', l.user);
	if (run.maxId !== null) params.set('after_id', run.maxId);
	const first = run.maxId === null;
	run.inFlight = true;
	statsApi('/live?' + params.toString()).then((data) => {
		if (!isCurrentRun(run)) return;
		run.error = null;
		run.lastCheck = data.serverTime;
		renderActiveUsers(run, data.active);
		if (first) {
			addEvents(run, data.events, 'bottom');
			run.hasOlder = data.hasMore;
		} else if (data.events.length) {
			addEvents(run, data.events, 'top');
		}
		if (data.events.length) run.maxId = data.events[0].id;
		else if (first) run.maxId = '0';
		updateOlderButton(run);
		updateLiveStatus(run);
		// More waiting (a burst, or the page was hidden for a while): fetch the rest now
		scheduleLive(run, data.hasMore && !first ? 0 : LIVE_POLL_MS);
	}).catch((err) => {
		if (!isCurrentRun(run)) return;
		if (err.status === 401) return; // login view is shown
		run.error = err.message;
		updateLiveStatus(run);
		scheduleLive(run, LIVE_RETRY_MS);
	}).then(() => {
		run.inFlight = false;
		if (run.again) {
			run.again = false;
			pollLive(run);
		}
	});
}

const loadOlder = (run) => {
	const l = statsState.live;
	const params = new URLSearchParams({ before_id: run.minId, limit: String(l.limit) });
	if (l.user) params.set('user', l.user);
	run.ui.older.prop('disabled', true);
	statsApi('/events?' + params.toString()).then((data) => {
		if (!isCurrentRun(run)) return;
		addEvents(run, data.events, 'bottom');
		run.hasOlder = data.hasMore;
	}).catch((err) => {
		mw.notify(err.message, { type: 'error' });
	}).then(() => {
		if (isCurrentRun(run)) {
			run.ui.older.prop('disabled', false);
			updateOlderButton(run);
		}
	});
};

const updateOlderButton = (run) => {
	run.ui.older.toggle(run.hasOlder && run.minId !== null).text('이전 ' + statsState.live.limit + '건 더 보기');
};

const eventRow = (e, isNew) => {
	const row = el('tr', { class: isNew ? 'wvs-new' : '', 'data-id': e.id, 'data-ts': e.ts }, [
		el('td', { class: 'wvs-num wvs-muted' }, [e.id]),
		el('td', { class: 'wvs-nowrap', title: formatTs(e.ts) }, [formatTs(e.ts).slice(5, 19), el('span', { class: 'wvs-late' })]),
		el('td', { class: 'wvs-nowrap' }, [filterLink(e.username, () => setLiveUser(e.username), '이 사용자만 보기')]),
		el('td', {}, [e.title === null ? el('span', { class: 'wvs-muted' }, ['(제목 없음)']) : titleLabel(e.title)]),
		el('td', { class: 'wvs-nowrap' }, [STATUS_LABELS[e.status] || e.status || '—'])
	]);
	return row;
};

// events: newest first. where: 'top' (new ones) or 'bottom' (first load / older ones)
const addEvents = (run, events, where) => {
	const ui = run.ui;
	if (!events.length) {
		if (!ui.tbody.children().length) ui.empty.text('기록된 번역 요청이 없습니다.').show();
		return;
	}
	ui.empty.hide();
	const rows = events.map((e) => eventRow(e, where === 'top'));
	if (where === 'top') {
		// Keep what the reader is looking at in place when they have scrolled into the table
		const anchor = ui.tbody.children().first()[0];
		const before = anchor ? anchor.getBoundingClientRect().top : 0;
		const scrolledIn = anchor && before < 0;
		ui.tbody.prepend(rows);
		if (scrolledIn) {
			window.scrollBy(0, anchor.getBoundingClientRect().top - before);
			run.unseen += events.length;
		}
		// Past the cap, drop the oldest rows; they can be loaded again with "load older"
		const extra = ui.tbody.children().length - LIVE_MAX_ROWS;
		if (extra > 0) {
			ui.tbody.children().slice(-extra).remove();
			run.hasOlder = true;
		}
		setTimeout(() => rows.forEach((r) => r.removeClass('wvs-new')), 3000);
	} else {
		ui.tbody.append(rows);
	}
	const all = ui.tbody.children();
	run.minId = all.last().attr('data-id');
	markLateRows(ui.tbody);
	updateBadge(run);
};

// A row whose time is well before the row above it (an older id) was written late,
// usually from the spool after a DB outage.
const markLateRows = (tbody) => {
	const rows = tbody.children().toArray();
	rows.forEach((tr, i) => {
		const late = $(tr).find('.wvs-late').empty();
		const older = rows[i + 1];
		if (!older) return;
		const t = Date.parse(tr.getAttribute('data-ts').replace(' ', 'T') + 'Z');
		const tOlder = Date.parse(older.getAttribute('data-ts').replace(' ', 'T') + 'Z');
		if (t < tOlder - LIVE_DELAY_MS) {
			late.append(' ', el('span', { class: 'wvs-tag', title: 'DB 장애 등으로 늦게 기록된 요청입니다. 시각은 실제 요청 시각입니다.' }, ['지연 기록']));
		}
	});
};

const updateBadge = (run) => {
	const ui = run.ui;
	const first = ui.tbody.children().first()[0];
	if (!first || first.getBoundingClientRect().top >= 0) run.unseen = 0;
	ui.badge.toggle(run.unseen > 0).text('새 요청 ' + run.unseen + '건 ↑');
};

const renderActiveUsers = (run, active) => {
	const ui = run.ui;
	ui.activeCount.text(active.users.length + '명 (최근 ' + LIVE_WINDOWS.find((w) => w.key === active.minutes).label + ')');
	if (!active.users.length) {
		ui.activeBox.empty().append(el('p', { class: 'wvs-muted' }, ['이 시간 동안 번역을 요청한 사용자가 없습니다.']));
		return;
	}
	ui.activeBox.empty().append(el('table', { class: 'wikitable wvs-rank' }, [
		el('thead', {}, [el('tr', {}, ['사용자', '마지막 요청', '요청 수', '마지막 문서'].map((h) => el('th', {}, [h])))]),
		el('tbody', {}, active.users.map((u) => el('tr', {}, [
			el('td', { class: 'wvs-nowrap' }, [
				filterLink(u.username, () => setLiveUser(u.username), '이 사용자만 보기'),
				' ',
				el('a', { href: mw.util.getUrl('User:' + u.username), target: '_blank', rel: 'noopener', class: 'wvs-ext', title: '사용자 문서' }, ['↗'])
			]),
			tsCell(u.lastTs),
			el('td', { class: 'wvs-num' }, [fmtNum(u.requests)]),
			el('td', {}, [u.lastTitle === null ? el('span', { class: 'wvs-muted' }, ['(제목 없음)']) : titleLabel(u.lastTitle)])
		])))
	]));
};

// Hidden tab: stop asking; visible again: catch up at once
document.addEventListener('visibilitychange', () => {
	if (!liveRun) return;
	if (document.hidden) {
		clearTimeout(liveRun.timer);
		if (isCurrentRun(liveRun)) updateLiveStatus(liveRun);
	} else {
		pollLive(liveRun);
	}
});

$(window).on('scroll', () => {
	if (liveRun && liveRun.unseen && isCurrentRun(liveRun)) updateBadge(liveRun);
});

//#endregion


//#region Tab: access (admin)

const ROLE_LABELS = { viewer: '열람자', admin: '관리자' };
const ACTION_LABELS = { grant: '부여', change: '변경', revoke: '회수' };

const renderAccess = (panel) => {
	const status = el('p', { class: 'wvs-muted' }, ['불러오는 중…']);
	const listBox = el('div');
	const logBox = el('div');

	const usernameInput = el('input', { type: 'text', placeholder: '사용자 이름', 'aria-label': '사용자 이름' });
	const roleSelect = el('select', { 'aria-label': '역할' }, [
		el('option', { value: 'viewer' }, ['열람자']),
		el('option', { value: 'admin' }, ['관리자'])
	]);
	const grantButton = el('button', { class: 'wvs-btn wvs-btn-primary', type: 'submit' }, ['권한 부여 / 변경']);
	const formMessage = el('span');
	const form = el('form', { class: 'wvs-form' }, [usernameInput, roleSelect, grantButton, formMessage]);

	panel.append(
		el('div', { class: 'wvs-panel' }, [el('h3', {}, ['권한 부여']), form]),
		el('div', { class: 'wvs-panel' }, [el('h3', {}, ['권한이 있는 사용자']), status, listBox]),
		el('div', { class: 'wvs-panel' }, [el('h3', {}, ['변경 기록']), logBox])
	);

	const load = () => statsApi('/access?logLimit=50').then((data) => {
		status.remove();
		listBox.empty().append(renderAccessTable(data.users, load));
		logBox.empty().append(renderAccessLog(data.log));
	}).catch((err) => {
		status.addClass('wvs-error').text('불러오지 못했습니다: ' + err.message);
	});

	form.on('submit', (e) => {
		e.preventDefault();
		const username = String(usernameInput.val() || '').trim();
		if (!username) return;
		grantButton.prop('disabled', true);
		formMessage.removeClass('wvs-error').text('');
		statsApi('/access', { method: 'POST', body: { username, role: roleSelect.val() } }).then((r) => {
			formMessage.text(r.username + ': ' + ROLE_LABELS[r.role] + ' ' + ACTION_LABELS[r.action] + ' 완료');
			usernameInput.val('');
			return load();
		}).catch((err) => {
			formMessage.addClass('wvs-error').text(err.message);
		}).then(() => grantButton.prop('disabled', false));
	});

	load();
};

const renderAccessTable = (users, reload) => {
	const rows = users.map((u) => {
		let action;
		if (u.source === 'config') {
			action = el('span', { class: 'wvs-muted' }, ['서버 설정(STATS_ADMINS)']);
		} else if (u.username === statsState.me.username) {
			action = el('span', { class: 'wvs-muted' }, ['본인']);
		} else {
			action = el('button', { class: 'wvs-btn wvs-btn-danger', type: 'button' }, ['회수']).on('click', function () {
				if (!window.confirm(u.username + ' 님의 통계 권한을 회수할까요?')) return;
				$(this).prop('disabled', true);
				statsApi('/access/revoke', { method: 'POST', body: { sub: u.sub } })
					.then(reload)
					.catch((err) => {
						mw.notify(err.message, { type: 'error' });
						$(this).prop('disabled', false);
					});
			});
		}
		return el('tr', {}, [
			el('td', {}, [userLink(u.username)]),
			el('td', {}, [ROLE_LABELS[u.role] || u.role]),
			el('td', {}, [u.grantedBy || '—']),
			el('td', {}, [u.grantedAt ? formatTs(u.grantedAt) : '—']),
			el('td', {}, [action])
		]);
	});
	return el('table', { class: 'wikitable' }, [
		el('thead', {}, [el('tr', {}, ['사용자', '역할', '부여자', '부여 시각', ''].map((h) => el('th', {}, [h])))]),
		el('tbody', {}, rows)
	]);
};

const renderAccessLog = (log) => {
	if (!log.length) return el('p', { class: 'wvs-muted' }, ['기록이 없습니다.']);
	return el('table', { class: 'wikitable' }, [
		el('thead', {}, [el('tr', {}, ['시각', '처리자', '작업', '대상', '역할'].map((h) => el('th', {}, [h])))]),
		el('tbody', {}, log.map((r) => el('tr', {}, [
			el('td', {}, [formatTs(r.ts)]),
			el('td', {}, [r.actor]),
			el('td', {}, [ACTION_LABELS[r.action] || r.action]),
			el('td', {}, [r.username]),
			el('td', {}, [ROLE_LABELS[r.role] || r.role || '—'])
		])))
	]);
};

//#endregion


//#region Bootstrap

// Decide which view to show: login, no access, error, or the app.
function boot() {
	renderMessage([el('p', { class: 'wvs-muted' }, ['확인하는 중…'])]);
	statsAuth.whenVerified().then((hasSession) => {
		if (!hasSession) {
			renderLogin();
			return;
		}
		statsApi('/me').then((me) => {
			if (!me.role) {
				renderNoAccess(me.username);
				return;
			}
			statsState.me = me;
			renderApp();
		}).catch((err) => {
			if (err.status === 401) return; // login view already shown
			renderError('통계 서버에 연결하지 못했습니다: ' + err.message);
		});
	});
}

// Logged out or in somewhere else: by the account button of v2, which shows this page in a
// frame, or in another browser tab. What is on the screen has to go with the session.
// (key null: everything was cleared)
const followLogin = () => window.addEventListener('storage', (e) => {
	if (e.key !== AUTH_STORAGE_KEY && e.key !== null) return;
	if (localStorage.getItem(AUTH_STORAGE_KEY) === null) signOut();
	else if (!statsState.me) boot();
});

mw.loader.using(['mediawiki.util', 'mediawiki.api']).then(() => {
	document.title = 'WikiVault 통계 - ' + mw.config.get('wgSiteName');
	$('#firstHeading, .mw-first-heading').first().text('WikiVault 통계');
	statsState.tz = loadTimezone();
	const hash = readHash();
	statsState.tab = hash.get('tab') || statsState.tab;
	// Filters in the hash belong to the tab named there
	if (REPORTS[statsState.tab]) REPORTS[statsState.tab].readHash(hash);
	if (statsState.tab === 'live') readLiveHash(hash);
	initStatsStyles();
	$('#mw-content-text').empty().append($root);
	followLogin();
	boot();
});

//#endregion
