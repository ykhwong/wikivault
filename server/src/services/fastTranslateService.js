const axios = require('axios');
const { MachineTranslation, fileOptionReader } = require('../utils/machineTranslation');
const { convertRef, linkMap, RefRestorer } = require('../utils/refMarkers');

// Fast translation of wikitext with Google (GOOGLE_API_KEY). Unlike Gemini it knows only
// text and HTML, so utils/machineTranslation.js keeps the markup out of its way.

const URL = 'https://translate-pa.googleapis.com/v1/translateHtml';
// One request holds up to this much; a longer string gets a request of its own
const MAX_CHARS = 8000;
const MAX_STRINGS = 100;
const MAX_PARALLEL = 4;
const RETRY_DELAYS_MS = [1000, 3000];
// Wikipedias whose code is not that of their language at Google
const LANGUAGES = { simple: 'en', zh: 'zh-CN', 'zh-yue': 'yue', 'zh-classical': 'zh-TW', nb: 'no', 'be-tarask': 'be', he: 'iw' };

/** One request: strings (HTML) → their translations */
async function requestGoogle(strings, source, dest) {
  const { data } = await axios.post(URL, [[strings, source, dest], 'wt_lib'], {
    headers: {
      'Accept': '*/*',
      'Content-Type': 'application/json+protobuf',
      'X-Goog-API-Key': process.env.GOOGLE_API_KEY
    },
    timeout: 60000
  });
  return data[0];
}

function batches(strings) {
  const out = [];
  let size = Infinity;
  strings.forEach((s, i) => {
    if (size + s.length > MAX_CHARS || out[out.length - 1].length >= MAX_STRINGS) {
      out.push([]);
      size = 0;
    }
    out[out.length - 1].push(i);
    size += s.length;
  });
  return out;
}

/**
 * Translations of strings, in the same order. One that fails fails them all: a page with
 * parts in two languages is of no use.
 */
async function translateStrings(strings, source, {
  request = requestGoogle, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
} = {}) {
  const result = new Array(strings.length);
  let from = LANGUAGES[source] || source;
  const translate = async (batch) => {
    const texts = batch.map((i) => strings[i]);
    for (let attempt = 0; ; attempt++) {
      const used = from;
      try {
        const answer = await request(texts, used, 'ko');
        if (!Array.isArray(answer) || answer.length !== texts.length) throw new Error('Unexpected answer from Google Translate');
        batch.forEach((i, n) => { result[i] = answer[n]; });
        return;
      } catch (e) {
        const status = e.response?.status;
        if (status === 400 && used !== 'auto') {
          from = 'auto';   // a language that Google does not know by this code
          attempt--;
          continue;
        }
        if ((status && status !== 429 && status < 500) || attempt >= RETRY_DELAYS_MS.length) throw e;
        await sleep(RETRY_DELAYS_MS[attempt]);
      }
    }
  };
  const queue = batches(strings);
  await Promise.all(Array.from({ length: MAX_PARALLEL }, async () => {
    while (queue.length) {
      try {
        await translate(queue.shift());
      } catch (e) {
        queue.length = 0;
        throw e;
      }
    }
  }));
  return result;
}

/**
 * The Korean wikitext of a page.
 * source: what prepareSource() returned; lang: its language; fileWords: the wiki's magic
 * words for images (fetchFileWords)
 */
async function translateWikitext(source, lang, fileWords, options) {
  const page = new MachineTranslation(source.text, { links: source.koLinks, fileOption: fileOptionReader(fileWords) });
  const translated = page.render(await translateStrings(page.strings, lang, options));
  const links = linkMap(source.koLinks);
  const restorer = new RefRestorer(source.refs, (raw) => convertRef(raw, source.refTemplates, links));
  return restorer.push(translated) + restorer.end();
}

module.exports = { translateStrings, translateWikitext };
