// What a category page lists, as pure functions (tested in
// frontend/tests/v2/category-sort.test.js). Used by 52-category-list.js, which
// draws the members of a category page under its text in read mode (action=parse
// leaves them out: MediaWiki's CategoryViewer adds them, not the parser).
//   WV.categorySort.firstLetter(text, prefix, collation) -> heading of a member's group
//   WV.categorySort.groups(members, collation)         -> [{ letter, members }] in order
//   WV.categorySort.countText(kind, shown, total, notFirst, limit) -> the line under a section heading

WV.categorySort = {
	// Language::firstChar: a Hangul syllable is listed under its first consonant,
	// with the tense ones under the plain one (까 → ㄱ, 따 → ㄷ). Pairs of
	// [first syllable after the group, compatibility jamo of the group].
	HANGUL_GROUPS: [
		[0xB098, 'ㄱ'], [0xB2E4, 'ㄴ'], [0xB77C, 'ㄷ'], [0xB9C8, 'ㄹ'], [0xBC14, 'ㅁ'],
		[0xC0AC, 'ㅂ'], [0xC544, 'ㅅ'], [0xC790, 'ㅇ'], [0xCC28, 'ㅈ'], [0xCE74, 'ㅊ'],
		[0xD0C0, 'ㅋ'], [0xD30C, 'ㅌ'], [0xD558, 'ㅍ'], [0xD7A4, 'ㅎ']
	],

	hangulGroup(code) {
		if (code < 0xAC00 || code >= 0xD7A4) return null;
		const group = this.HANGUL_GROUPS.find(([end]) => code < end);
		return group ? group[1] : null;
	},

	/**
	 * Heading of the group a member is listed under. The sort key is the sort key
	 * prefix ([[분류:X|prefix]], {{DEFAULTSORT:}}) when there is one, else the title
	 * without the namespace. collation is siteinfo's categorycollation:
	 *   uppercase (kowiki)   first character, upper-cased; Hangul by first consonant
	 *   uca-* (enwiki …)     approximated: accents dropped (É → E), digits as "0-9"
	 *                        when the collation sorts numbers (-u-kn)
	 */
	firstLetter(text, prefix, collation) {
		const key = prefix ? prefix : String(text || '');
		if (!key) return ' ';
		const ch = String.fromCodePoint(key.codePointAt(0));
		const hangul = this.hangulGroup(ch.codePointAt(0));
		if (hangul) return hangul;
		const coll = String(collation || 'uppercase');
		if (coll === 'identity') return ch;
		if (coll === 'uppercase') return ch.toUpperCase();
		if (/^[0-9]$/.test(ch) && /-u-kn/.test(coll)) return '0-9';
		const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
		return (base || ch).toUpperCase();
	},

	/**
	 * Members (in the order the API lists them) grouped by first letter; a letter
	 * that comes back later (the approximation of a uca collation can do that) gets
	 * a group of its own again, as consecutive runs are what MediaWiki shows.
	 * @param {{title: string, text: string, prefix: string}[]} members
	 * @returns {{letter: string, members: Object[]}[]}
	 */
	groups(members, collation) {
		const groups = [];
		members.forEach((m) => {
			const letter = this.firstLetter(m.text, m.prefix, collation);
			const last = groups[groups.length - 1];
			if (last && last.letter === letter) last.members.push(m);
			else groups.push({ letter, members: [m] });
		});
		return groups;
	},

	NOUNS: { subcat: '하위 분류', page: '문서', file: '파일' },

	/**
	 * The line under a section heading, as kowiki's messages word it
	 * (category-subcat-count, category-article-count, category-file-count and their
	 * -limited forms), following CategoryViewer::getCountMessage: the stored count
	 * (total, from prop=categoryinfo) is used when it agrees with what was listed,
	 * else the number listed, else (a later page, count off) the limited form.
	 * @param {string} kind subcat | page | file
	 * @param {number} shown members listed on this page
	 * @param {number|null} total stored count of that kind
	 * @param {boolean} notFirst not the first page (came by 다음 페이지)
	 * @param {number} limit members per page
	 */
	countText(kind, shown, total, notFirst, limit) {
		const noun = this.NOUNS[kind];
		const num = (n) => Number(n).toLocaleString('ko-KR');
		let count = null;
		if (total === shown || ((shown === limit || notFirst) && total > shown)) count = total;
		else if (shown < limit && !notFirst) count = shown;
		if (count === null) {
			if (shown === 1) return '이 분류에 ' + noun + (kind === 'file' ? '이' : '가') + ' 있습니다.';
			// kowiki's category-file-count-limited says "파일이 N개"
			return '이 분류에 ' + (kind === 'file' ? '파일이 ' + num(shown) + '개' : noun + ' ' + num(shown) + '개가') + ' 있습니다.';
		}
		if (count === 1) return '이 분류에는 ' + noun + ' 1개만이 속해 있습니다.';
		return '다음은 이 분류에 속하는 ' + noun + ' ' + num(count) + '개 가운데 ' + num(shown) + '개입니다.';
	},

	/** CategoryTree's "(164 C, 11 P)" after a subcategory, and its tooltip */
	treeCounts(info) {
		const c = (info && info.subcats) || 0;
		const p = (info && info.pages) || 0;
		const f = (info && info.files) || 0;
		const parts = [];
		if (c) parts.push(c + ' C');
		if (p) parts.push(p + ' P');
		if (f) parts.push(f + ' F');
		return {
			text: '(' + (parts.length ? parts.join(', ') : '비어 있음') + ')',
			title: '하위 분류 ' + c + '개, 문서 ' + p + '개, 파일 ' + f + '개를 포함하고 있습니다'
		};
	}
};
