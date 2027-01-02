// What the 역사 tab (57-history.js) works out from lists of revisions: the days they are
// grouped by, the years and months of the 개요, which revisions can be undone together.
//
// Pure functions: nothing here touches mw, the DOM or the network, so
// frontend/tests/v2/history.test.js runs this file under Node as it is.
// Revisions are entries of prop=revisions (formatversion=2), newest first. Days, months
// and years are those of the browser's time zone, as everywhere in v2.

WV.historyText = {
	/**
	 * A day for a heading, in parts: the weekday is drawn apart, in brackets and with
	 * its color (ko-KR leaves the brackets out when the month is written '12월').
	 * @returns {{text: string, weekday: string, dow: number}} dow: 0 Sunday … 6 Saturday
	 */
	day(iso) {
		const d = new Date(iso);
		return {
			text: d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일',
			weekday: '일월화수목금토'[d.getDay()],
			dow: d.getDay()
		};
	},

	/**
	 * A user's name for the list. IPv6 addresses differ at their ends, so those are cut in
	 * the middle: '2001:4430…CB1E'. Other names are cut by the width of their column.
	 */
	shortName(name) {
		const groups = String(name || '').split(':');
		if (name.length <= 18 || groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/i.test(g))) return name;
		return groups[0] + ':' + groups[1] + '…' + groups[7];
	},

	// A row shows one tag: what became of the edit tells more than what it was made with
	TAGS_FIRST: ['mw-reverted', 'mw-undo', 'mw-rollback', 'mw-manual-revert', 'mw-blank', 'mw-replace'],
	TAGS_LAST: ['visualeditor', 'visualeditor-wikitext', 'visualeditor-switched', 'wikieditor', 'discussiontools-source', 'discussiontools-visual',
		'mobile edit', 'mobile web edit', 'mobile app edit', 'android app edit', 'ios app edit', 'advanced mobile edit'],

	/** Names of tags, the most telling first; otherwise as the wiki orders them */
	sortTags(tags) {
		const rank = (tag) => {
			const first = this.TAGS_FIRST.indexOf(tag);
			return first !== -1 ? first - this.TAGS_FIRST.length : this.TAGS_LAST.includes(tag) ? 1 : 0;
		};
		return tags.slice().sort((a, b) => rank(a) - rank(b));
	},

	/** '2026-12' */
	monthKey(iso) {
		const d = new Date(iso);
		return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
	},

	/** '2026' or '2026-12' -> [its first millisecond, its last one] */
	span(key) {
		const [year, month] = key.split('-').map(Number);
		return month
			? [new Date(year, month - 1, 1).getTime(), new Date(year, month, 1).getTime() - 1]
			: [new Date(year, 0, 1).getTime(), new Date(year + 1, 0, 1).getTime() - 1];
	},

	/** '2026-12-31' (of a date box) -> the last second of that day, null when it is no day */
	endOfDay(value) {
		const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(value || '');
		if (!m) return null;
		const end = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1).getTime() - 1000;
		return Number.isNaN(end) ? null : new Date(end).toISOString();
	},

	/** The offset of an action=history link ('20261212082750' or '20261212082750|42979293'), or null */
	offsetTime(offset) {
		const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(?:\||$)/.exec(offset || '');
		return m ? m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':' + m[6] + 'Z' : null;
	},

	/** For sort(): newest first, as the wiki orders them */
	newestFirst(a, b) {
		return a.timestamp === b.timestamp ? b.revid - a.revid : a.timestamp < b.timestamp ? 1 : -1;
	},

	/**
	 * The revisions an undo of all of revs takes back, or null when they cannot be undone
	 * in one edit: they must follow each other without a gap, and the one that made the
	 * page cannot be undone.
	 * @returns {{to: number, from: number, count: number, newest: Object, oldest: Object}|null}
	 *   from: the revision the text goes back to
	 */
	undoRange(revs) {
		if (!revs.length) return null;
		const list = revs.slice().sort(this.newestFirst);
		const oldest = list[list.length - 1];
		if (!oldest.parentid || list.some((r) => r.texthidden)) return null;
		for (let i = 0; i < list.length - 1; i++) {
			if (list[i].parentid !== list[i + 1].revid) return null;
		}
		return { to: list[0].revid, from: oldest.parentid, count: list.length, newest: list[0], oldest };
	},

	TEMP_ACCOUNT_DAYS: 90, // how long a temporary account lives on Wikimedia's wikis

	/**
	 * Can the author of a revision be thanked for it? As the wiki decides it (the Thanks
	 * extension): bots can, IPs, oneself and expired temporary accounts cannot.
	 * @param {string} me the user's own name
	 * @param {boolean} temp made by a temporary account
	 */
	canThank(rev, me, temp, now = Date.now()) {
		if (!rev.user || rev.anon || rev.userhidden || rev.texthidden || rev.user === me) return false;
		// (one that made an edit this long ago has expired for certain)
		return !temp || now - Date.parse(rev.timestamp) < this.TEMP_ACCOUNT_DAYS * 24 * 60 * 60 * 1000;
	},

	/** Edit summary for undoing several revisions at once (for one, the wiki has its own) */
	rangeSummary(range, korean) {
		const diff = range.from + '/' + range.to;
		return korean
			? '[[특수:차이/' + diff + '|' + range.oldest.revid + '–' + range.to + '판]]의 편집 ' + range.count + '개를 되돌림'
			: 'Undid ' + range.count + ' revisions ([[Special:Diff/' + diff + '|' + range.oldest.revid + '–' + range.to + ']])';
	},

	/**
	 * The two revisions 비교 compares: one chosen revision with the current one (the
	 * current one itself with the one before it), two with each other.
	 * @returns {{from: number, to: number}|null}
	 */
	comparePair(revs, latestId) {
		const list = revs.slice().sort(this.newestFirst);
		if (list.length === 2) return { from: list[1].revid, to: list[0].revid };
		if (list.length !== 1) return null;
		const [rev] = list;
		if (rev.revid !== latestId) return { from: rev.revid, to: latestId };
		return rev.parentid ? { from: rev.parentid, to: rev.revid } : null;
	},

	/**
	 * Change tags that can be put on or taken off the chosen revisions by hand.
	 * @param {Object} tags name -> { manual, software, active }
	 * @returns {{add: string[], remove: string[]}}
	 *   add: not yet on all of them; remove: on some of them (the software's own stay)
	 */
	tagChoices(revs, tags) {
		const on = new Map();
		revs.forEach((r) => (r.tags || []).forEach((t) => on.set(t, (on.get(t) || 0) + 1)));
		return {
			add: Object.keys(tags).filter((t) => tags[t].manual && tags[t].active && (on.get(t) || 0) < revs.length),
			remove: Array.from(on.keys()).filter((t) => tags[t] && !tags[t].software)
		};
	},

	/**
	 * The request for the IP addresses behind edits of temporary accounts
	 * (rest.php/checkuser/v0/batch-temporaryaccount): { name: { revIds, … } }
	 */
	ipRequest(revs) {
		const users = {};
		revs.forEach((r) => {
			if (!r.user) return;
			if (!users[r.user]) users[r.user] = { revIds: [], logIds: [], lastUsedIp: false };
			users[r.user].revIds.push(String(r.revid));
		});
		return users;
	},

	/** Its answer for revs: Map revid -> IP, null where the wiki no longer has it */
	ipAnswer(revs, answer) {
		const result = new Map();
		revs.forEach((r) => {
			const of = answer && answer[r.user];
			result.set(r.revid, (of && of.revIps && of.revIps[r.revid]) || null);
		});
		return result;
	}
};

/**
 * What is known of a page's history so far, for the 개요: stretches without a gap in
 * them, joined when they meet. A month's number of edits is told only when the whole
 * month lies in one stretch.
 */
WV.HistoryIndex = class {
	constructor() {
		this.stretches = []; // [{ revs: newest first, until: ms; nothing is missing from the last revision to until }]
		this.latestId = null;
		this.first = null;   // { revid, timestamp }: the revision that made the page
	}

	/**
	 * @param {Object[]} revs one after the other in the history, newest first
	 * @param {number} [until] known: no newer revision up to this time (ms)
	 */
	add(revs, until = 0) {
		if (!revs.length) return;
		const time = (r) => Date.parse(r.timestamp);
		let joined = { revs: revs.slice(), until: Math.max(until, time(revs[0])) };
		const apart = [];
		this.stretches.forEach((s) => {
			const ids = new Set(joined.revs.map((r) => r.revid));
			const meets = s.revs.some((r) => ids.has(r.revid)) ||
				s.revs[s.revs.length - 1].parentid === joined.revs[0].revid ||
				joined.revs[joined.revs.length - 1].parentid === s.revs[0].revid;
			if (!meets) {
				apart.push(s);
				return;
			}
			joined = {
				revs: joined.revs.concat(s.revs.filter((r) => !ids.has(r.revid))).sort(WV.historyText.newestFirst),
				until: Math.max(joined.until, s.until)
			};
		});
		this.stretches = apart.concat(joined);
	}

	/** Is every revision between the two times (ms) known? */
	covers([from, to]) {
		return this.stretches.some((s) => {
			const last = s.revs[s.revs.length - 1];
			const toTheEnd = s.until >= to || s.revs[0].revid === this.latestId;
			const toTheStart = Date.parse(last.timestamp) < from || (!!this.first && last.revid === this.first.revid);
			return toTheEnd && toTheStart;
		});
	}

	/** All revisions of the page are known */
	get complete() {
		return !!this.first && this.stretches.some((s) =>
			s.revs[0].revid === this.latestId && s.revs[s.revs.length - 1].revid === this.first.revid);
	}

	/**
	 * The lines of the 개요, newest first: every year from the last edit to the first one
	 * that may have edits, and under it the months known to have some.
	 * @returns {{level: number, text: string, key: string, count: number|null}[]}
	 */
	items() {
		const counts = new Map(); // month -> number of edits known
		this.stretches.forEach((s) => s.revs.forEach((r) => {
			const key = WV.historyText.monthKey(r.timestamp);
			counts.set(key, (counts.get(key) || 0) + 1);
		}));
		const months = Array.from(counts.keys()).sort().reverse();
		if (!months.length) return [];
		const newest = Number(months[0].slice(0, 4));
		const oldest = this.first ? new Date(this.first.timestamp).getFullYear() : Number(months[months.length - 1].slice(0, 4));
		const items = [];
		for (let year = newest; year >= oldest; year--) {
			const inYear = months.filter((m) => m.startsWith(year + '-'));
			const known = this.covers(WV.historyText.span(String(year)));
			if (known && !inYear.length) continue; // no edits that year
			items.push({
				level: 2, text: year + '년', key: String(year),
				count: known ? inYear.reduce((sum, m) => sum + counts.get(m), 0) : null
			});
			inYear.forEach((m) => items.push({
				level: 3, text: Number(m.slice(5)) + '월', key: m,
				count: this.covers(WV.historyText.span(m)) ? counts.get(m) : null
			}));
		}
		return items;
	}
};
