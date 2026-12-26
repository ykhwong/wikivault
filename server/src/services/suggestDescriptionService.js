const CONFIG = require('../config');
const { serverLogger } = require('../config/logger');
const { postWikiApi, apiUrlForHost } = require('./wikiService');
const { translateStrings } = require('./fastTranslateService');
const { escapeHtml, decodeHtml } = require('../utils/machineTranslation');

// One line in Korean on what each suggested page (wikiService.js) is about, for the cards of
// v2's welcome tab: Wikidata's Korean description, else the English Wikipedia's short
// description through the machine translation (Google). Those pages have no Korean article,
// so Wikidata seldom has one either.
//
// Brought up to date with the suggestions, never when somebody asks: all new descriptions go
// to Google in one request (up to 100, translateStrings), and none when there is nothing new.
// Whatever fails is left out until the next time; the suggestions do not depend on it.

const WIKIDATA_API = apiUrlForHost('www.wikidata.org');
const BATCH = CONFIG.REQUEST.MAX_BATCH_SIZE;

let descriptions = {};           // title → { en, ko?, machine? (ko is a machine translation) }
let translations = new Map();    // English description → Korean, of the pages suggested now

/** Asks for up to 50 at a time; a request that fails is only logged */
async function inBatches(list, what, ask) {
  for (let i = 0; i < list.length; i += BATCH) {
    try {
      await ask(list.slice(i, i + BATCH));
    } catch (err) {
      serverLogger.warn(`Suggested pages: ${what} could not be read`, { message: err.message, code: err.code });
    }
  }
}

/** What the translator answers is HTML; descriptions are phrases, without a full stop */
function cleanTranslation(html, english) {
  const text = decodeHtml(String(html).replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
  return /[.。]$/.test(english) ? text : text.replace(/[.。]$/, '');
}

/** Translates the descriptions not known yet, all at once */
async function translateNew(texts) {
  const missing = texts.filter((text) => !translations.has(text));
  if (missing.length) {
    try {
      const answer = await translateStrings(missing.map(escapeHtml), 'en');
      missing.forEach((text, i) => {
        const korean = cleanTranslation(answer[i], text);
        if (korean) translations.set(text, korean);
      });
    } catch (err) {
      serverLogger.warn('Suggested pages: descriptions could not be translated', { message: err.message, code: err.code });
    }
  }
  // Those of pages no longer suggested are let go
  const wanted = new Set(texts);
  translations = new Map([...translations].filter(([text]) => wanted.has(text)));
}

/**
 * Never throws.
 * @param {{ bothJaZh: string[], eitherJaZh: string[], multiLang: string[] }|null} pages
 */
async function describeSuggestedPages(pages) {
  if (!pages) return;
  const titles = [...new Set(Object.values(pages).flat())];
  const found = new Map(); // title → { en, item }
  await inBatches(titles, 'descriptions', async (batch) => {
    const { query } = await postWikiApi(CONFIG.API.WIKI_URL, {
      action: 'query', titles: batch.join('|'), prop: 'description|pageprops', ppprop: 'wikibase_item'
    });
    query.pages.forEach((p) => found.set(p.title, { en: p.description || '', item: p.pageprops?.wikibase_item }));
  });

  const korean = new Map(); // item → description
  await inBatches([...found.values()].map((p) => p.item).filter(Boolean), 'Korean descriptions', async (batch) => {
    const { entities } = await postWikiApi(WIKIDATA_API, {
      action: 'wbgetentities', ids: batch.join('|'), props: 'descriptions', languages: 'ko'
    });
    Object.entries(entities).forEach(([item, { descriptions: d }]) => {
      if (d?.ko?.value) korean.set(item, d.ko.value);
    });
  });

  const english = [...found.values()].filter((p) => p.en && !korean.has(p.item)).map((p) => p.en);
  await translateNew([...new Set(english)]);

  const next = {};
  titles.forEach((title) => {
    const page = found.get(title);
    if (!page) {
      if (descriptions[title]) next[title] = descriptions[title]; // not read this time
      return;
    }
    const own = korean.get(page.item);
    const translated = own ? undefined : translations.get(page.en);
    if (!page.en && !own) return;
    next[title] = { en: page.en, ...(own && { ko: own }), ...(translated && { ko: translated, machine: true }) };
  });
  descriptions = next;
}

/** @returns {Record<string, { en: string, ko?: string, machine?: true }>} by title */
function getDescriptions() {
  return descriptions;
}

module.exports = { describeSuggestedPages, getDescriptions };
