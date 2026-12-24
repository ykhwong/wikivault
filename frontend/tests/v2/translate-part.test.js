// Tests for the partial translation (a section, the lead) of frontend/v2/59-translate.js:
// what is sent, and what the new tab is called.
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8');

const VIEW = { wiki: 'enwiki', doc: { exists: true, title: 'Seoul', text: '', categories: [], revision: { id: 7 } } };
const PAGE = 'Lead<ref name="a"/>\n== History ==\nText<ref name="a">A</ref>';
const LEAD = { lead: true, heading: '도입부', text: 'Lead<ref name="a"/>\n', page: PAGE };
const HISTORY = { heading: 'History', text: '== History ==\nText<ref name="a">A</ref>\n', page: PAGE };

async function start(part, fillRefs) {
	const WV = {
		CONST: { WIKIS: { enwiki: { host: 'en.wikipedia.org', lang: 'en', label: '영어판' } } },
		wiki: { isHome: () => false }
	};
	new Function('WV', read('29-ref-text.js') + '\n' + read('59-translate.js'))(WV);
	const seen = {};
	WV.untitled = { open: async ({ meta, job }) => { seen.meta = meta; await job({}); } };
	Object.assign(WV.translate, {
		koreanTitle: async () => null,
		optionsDialog: async (wiki, title, koTitle, section) => {
			seen.missingRefs = section.missingRefs;
			return { koTitle: '', request: '', fillRefs, fast: false };
		},
		ensureLogin: async () => true,
		run: async (tab, job) => { seen.job = job; }
	});
	await WV.translate.start(VIEW, part);
	return seen;
}

test('the lead: named so, its source is the page itself', async () => {
	const { meta, job, missingRefs } = await start(LEAD, false);
	assert.equal(meta.label, '번역: Seoul § 도입부');
	assert.equal(meta.source.title, 'Seoul');
	assert.equal(job.section, true);
	assert.equal(job.text, LEAD.text); // not chosen: the footnotes stay as they are
	assert.equal(missingRefs, 1);
});

test('빠진 각주 채우기: the content from the rest of the page', async () => {
	assert.equal((await start(LEAD, true)).job.text, 'Lead<ref name="a">A</ref>\n');
});

test('a section: its source names it; no footnotes are missing', async () => {
	const { meta, job, missingRefs } = await start(HISTORY, false);
	assert.equal(meta.source.title, 'Seoul#History');
	assert.equal(job.text, HISTORY.text);
	assert.equal(missingRefs, 0);
});
