// 바로 가기 (70-shortcuts.js): reads the table of links kowiki keeps for 특수:최근바뀜
// (미디어위키:Recentchangestext, there folded under "다른 검토 도구") from its HTML.
//
// Pure functions: nothing here touches mw, the page or the network, so
// frontend/tests/v2/shortcuts.test.js runs this file under Node as it is. Of the elements
// only childNodes, nodeType, nodeName, nodeValue and getAttribute are used.
//
// A section, one row of the table: { parts, items }
//   parts: the heading, items: [{ parts, items }], the list; an item's own items are the
//   list inside it ("후보 (알찬 글 · 좋은 글)").
//   part: { text, href? } — "질문방", "(", "제53주", ")": text with and without a link

WV.shortcutsText = (() => {
	const ELEMENT = 1;
	const TEXT = 3;
	const SKIPPED = ['STYLE', 'SCRIPT', 'LINK'];
	const DAY_ZONE_MS = 9 * 60 * 60 * 1000; // the wiki's own time, KST: its links to this month and week change then

	const name = (node) => String(node.nodeName).toUpperCase();

	/** All elements with this name under node, in order; not looked for inside one that was found */
	function find(node, wanted) {
		return Array.from(node.childNodes).flatMap((child) => {
			if (child.nodeType !== ELEMENT) return [];
			return name(child) === wanted ? [child] : find(child, wanted);
		});
	}

	function text(node) {
		if (node.nodeType === TEXT) return node.nodeValue;
		if (node.nodeType !== ELEMENT || SKIPPED.includes(name(node))) return '';
		return Array.from(node.childNodes).map(text).join('');
	}

	/** Address of a link, or null for what is none of the web */
	function address(href, base) {
		try {
			const url = new URL(href, base);
			return /^https?:$/.test(url.protocol) ? url.href : null;
		} catch (e) {
			return null;
		}
	}

	/** The text and links of an element without the lists in it */
	function partsOf(node, base) {
		const parts = [];
		const add = (value, href) => {
			const last = parts[parts.length - 1];
			if (!href && last && !last.href) last.text += value;
			else if (value) parts.push(href ? { text: value, href } : { text: value });
		};
		const walk = (el) => Array.from(el.childNodes).forEach((child) => {
			if (child.nodeType === TEXT) add(child.nodeValue.replace(/\s+/g, ' '));
			if (child.nodeType !== ELEMENT || SKIPPED.concat('UL', 'OL').includes(name(child))) return;
			const href = name(child) === 'A' && child.getAttribute('href') ? address(child.getAttribute('href'), base) : null;
			if (href) add(text(child).replace(/\s+/g, ' ').trim(), href);
			else walk(child);
		});
		walk(node);
		if (parts.length && !parts[0].href) parts[0].text = parts[0].text.trimStart();
		if (parts.length && !parts[parts.length - 1].href) parts[parts.length - 1].text = parts[parts.length - 1].text.trimEnd();
		return parts.filter((part) => part.text);
	}

	const hasLink = (item) => item.parts.some((part) => part.href) || item.items.some(hasLink);

	function itemsOf(node, base) {
		return find(node, 'LI')
			.map((li) => ({ parts: partsOf(li, base), items: itemsOf(li, base) }))
			.filter(hasLink);
	}

	/**
	 * @param {Node} root what the HTML of the message was parsed into
	 * @param {string} base address of the wiki
	 * @returns {Object[]} the sections; none when the table is no longer what it was
	 */
	function parse(root, base) {
		return find(root, 'TR').map((row) => {
			const heading = find(row, 'TH')[0];
			const parts = heading ? partsOf(heading, base) : [];
			// "최근 바뀜 |": the line between heading and list
			const last = parts[parts.length - 1];
			if (last && !last.href) last.text = last.text.replace(/\s*[|:]\s*$/, '');
			return {
				parts: parts.filter((part) => part.text),
				items: find(row, 'TD').flatMap((cell) => itemsOf(cell, base))
			};
		}).filter((section) => section.parts.length && section.items.length);
	}

	const plain = (item) => item.parts.map((part) => part.text).join('');

	/**
	 * The links of a section one per line, for a menu: [{ label, href }]
	 * "질문방", "질문방 (제53주)"; under a word without a link "후보: 알찬 글"
	 */
	function lines(section) {
		const ofItem = (item, before) => {
			const links = item.parts.filter((part) => part.href);
			const own = links.map((part, i) => ({
				label: before + (i ? links[0].text + ' (' + part.text + ')' : part.text),
				href: part.href
			}));
			return own.concat(item.items.flatMap((inner) => ofItem(inner, links.length ? '' : plain(item) + ': ')));
		};
		return ofItem({ parts: section.parts, items: [] }, '').concat(section.items.flatMap((item) => ofItem(item, '')));
	}

	/** The day it is on the wiki, as a number: links read on another day are read again */
	const day = (ms) => Math.floor((ms + DAY_ZONE_MS) / (24 * 60 * 60 * 1000));

	return { parse, lines, plain, day };
})();
