// What the 최근 바뀜 sidebar shows (64-recent-changes.js; its tab: 29-changes-filter.js): merging polls, one row per page,
// the most viewed articles without the pages that are no articles; also for the tab with
// all of those (56-top-viewed.js).
//
// Pure functions: nothing here touches mw, the DOM or the network, so
// frontend/tests/v2/recent-changes.test.js runs this file under Node as it is.
// Changes are entries of list=recentchanges (formatversion=2).

WV.recentChanges = (() => {
	const LIST_NAMES = ['최근바뀜', 'recentchanges'];
	const LOG_LABELS = {
		delete: '삭제', move: '이동', block: '차단', protect: '보호', upload: '올리기',
		newusers: '가입', rights: '권한', renameuser: '이름 변경', merge: '병합'
	};

	const normalize = (name) => String(name).replace(/_/g, ' ').trim().toLowerCase();

	/** 특수:최근바뀜 itself: no subpage and no query (those ask for something the sidebar cannot show) */
	function isListTitle(title) {
		const match = /^(?:Special|특수|특수기능):([^?/]+)\??$/i.exec(String(title));
		return !!match && LIST_NAMES.includes(match[1].replace(/_/g, ' ').trim().toLowerCase());
	}

	/** Known changes and newly fetched ones, each once, newest first, at most max */
	function merge(known, fetched, max) {
		const byId = new Map();
		known.concat(fetched).forEach((c) => byId.set(c.rcid, c));
		return Array.from(byId.values())
			.sort((a, b) => (a.timestamp < b.timestamp ? 1 : a.timestamp > b.timestamp ? -1 : b.rcid - a.rcid))
			.slice(0, max);
	}

	/**
	 * One row per edited page, at the place of its newest edit; every log entry is a row.
	 * Edits of the page's Wikidata item (type external) are a row of their own.
	 * from / to: the revisions a diff of all the row's edits compares (from is 0 when
	 * there is nothing to compare: a page just created, a log entry).
	 * @param {Object[]} changes newest first
	 */
	function group(changes) {
		const rows = [];
		const pages = new Map();
		changes.forEach((c) => {
			if (!c.title) return; // hidden by an administrator
			if (c.type === 'log') {
				rows.push({ key: 'log:' + c.rcid, title: c.title, log: c.logtype || '', changes: [c] });
				return;
			}
			const wikidata = c.type === 'external';
			const key = (wikidata ? 'wikidata:' : 'page:') + c.title;
			const known = pages.get(key);
			if (known) {
				known.changes.push(c);
				return;
			}
			const row = { key, title: c.title, log: null, wikidata, changes: [c] };
			pages.set(key, row);
			rows.push(row);
		});
		rows.forEach((row) => {
			const newest = row.changes[0];
			const oldest = row.changes[row.changes.length - 1];
			row.id = newest.rcid;
			row.time = newest.timestamp;
			row.wikidata = !!row.wikidata;
			row.comment = cleanComment(newest.comment, row.wikidata);
			row.users = Array.from(new Set(row.changes.map((c) => (c.user || '(숨겨진 사용자)').replace(/^wikidata>/, ''))));
			// Revisions and sizes of a Wikidata edit are those of the page, which did not change
			const edits = row.log === null && !row.wikidata;
			row.isNew = edits && row.changes.some((c) => c.type === 'new');
			row.to = edits ? newest.revid || 0 : 0;
			row.from = edits ? oldest.old_revid || (row.changes.length > 1 ? oldest.revid : 0) || 0 : 0;
			row.delta = edits && typeof newest.newlen === 'number'
				? newest.newlen - (oldest.oldlen || 0)
				: null;
		});
		return rows;
	}

	/**
	 * The summary as plain text: links as their text, the section mark as "→section".
	 * On Wikidata that mark is a code for the kind of edit ("wbeditentity-update:0|"): left out.
	 */
	function cleanComment(comment, wikidata) {
		return String(comment || '')
			.replace(/\/\*\s*(.*?)\s*\*\/\s*/g, (m, section) => (wikidata ? '' : '→' + section + ' '))
			.replace(/\[\[:?(?:[^[\]|]*\|)?([^[\]|]+)\]\]/g, '$1')
			.trim();
	}

	const logLabel = (type) => LOG_LABELS[type] || '기록';

	/** Tooltip of a row; time: the row's time as shown to the user */
	function describe(row, time) {
		const count = row.changes.length;
		const kind = row.log !== null
			? '기록: ' + logLabel(row.log)
			: [row.wikidata ? '위키데이터 편집' : '', row.isNew ? '새 문서' : '', count > 1 ? (row.wikidata ? '' : '편집 ') + count + '회' : ''].filter(Boolean).join(', ');
		return [
			row.title,
			time + (kind ? ' · ' + kind : ''),
			'사용자: ' + row.users.join(', '),
			row.comment ? '요약: ' + row.comment : ''
		].filter(Boolean).join('\n');
	}

	/** Days the most viewed articles are asked for, newest first: the last full day (UTC), and the one before */
	function topDates(now) {
		const day = 24 * 60 * 60 * 1000;
		return [1, 2].map((n) => new Date(now - n * day).toISOString().slice(0, 10));
	}

	/** Months the most viewed articles are asked for, newest first: the last full month (UTC), and the one before */
	function topMonths(now) {
		const month = new Date(now).toISOString().slice(0, 7);
		return [-1, -2].map((n) => shiftDate(month, n));
	}

	/** The day ('YYYY-MM-DD') or month ('YYYY-MM') n days or months later */
	function shiftDate(date, n) {
		const [year, month, day] = date.split('-').map(Number);
		return day
			? new Date(Date.UTC(year, month - 1, day + n)).toISOString().slice(0, 10)
			: new Date(Date.UTC(year, month - 1 + n, 1)).toISOString().slice(0, 7);
	}

	/**
	 * A day or month of the pageviews API as Korean time. It counts by UTC days, so its day runs
	 * from 9시 to 9시 of the next day in Korea (KST is always UTC+9): not one day of the calendar.
	 * @param {string} date 'YYYY-MM-DD', a UTC day, or 'YYYY-MM', a month of them
	 */
	function topPeriod(date) {
		const [start, end] = [date, shiftDate(date, 1)].map((d) => {
			const [, month, day] = d.split('-').map(Number);
			return { month, day: day || 1 };
		});
		return start.month + '월 ' + start.day + '일 9시~'
			+ (end.month === start.month ? '' : end.month + '월 ') + end.day + '일 9시 KST';
	}

	/**
	 * Lists of the pageviews API (one per access method) as one: views added up, most viewed
	 * first. Each list ends at about 1,000 pages, so a page that is in one of them only has
	 * the views of that one.
	 * @param {Object[][]} lists [[{ article, views }]]
	 */
	function mergeTop(lists) {
		if (lists.length === 1) return lists[0];
		const views = new Map();
		lists.flat().forEach((a) => views.set(a.article, (views.get(a.article) || 0) + a.views));
		return Array.from(views, ([article, sum]) => ({ article, views: sum })).sort((a, b) => b.views - a.views);
	}

	/**
	 * The first articles of the pageviews API's list, without pages of other namespaces
	 * (the main page, 특수:검색, files) and broken titles (requests that were not UTF-8).
	 * @param {Object[]} articles [{ article, views }]
	 * @param {Object} siteinfo { namespaces, namespacealiases }
	 * @returns {{title: string, views: number}[]}
	 */
	function topArticles(articles, siteinfo, limit) {
		const prefixes = new Set();
		Object.values(siteinfo.namespaces || {}).forEach((ns) => {
			if (ns.id === 0) return;
			[ns.name, ns.canonical].filter(Boolean).forEach((name) => prefixes.add(normalize(name)));
		});
		(siteinfo.namespacealiases || []).forEach((a) => {
			if (a.id !== 0) prefixes.add(normalize(a.alias));
		});
		return articles
			.filter(({ article }) => {
				if (!article || article === '-' || article.includes('\uFFFD')) return false;
				const colon = article.indexOf(':');
				return colon < 1 || !prefixes.has(normalize(article.slice(0, colon)));
			})
			.slice(0, limit)
			.map(({ article, views }) => ({ title: article.replace(/_/g, ' '), views }));
	}

	return { isListTitle, merge, group, cleanComment, logLabel, describe, topDates, topMonths, shiftDate, topPeriod, mergeTop, topArticles };
})();
