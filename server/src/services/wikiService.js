const axios = require("axios");
const CONFIG = require('../config');

// Requests to the Wikipedia API: descriptive User-Agent (Wikimedia policy) and a timeout
const wikiApi = axios.create({
  headers: { 'User-Agent': CONFIG.API.WIKI_USER_AGENT },
  timeout: 30000
});
const { serverLogger } = require('../config/logger');

// Every function that reads a page takes the api.php URL of the wiki it is on
// (the source Wikipedia of a translation); it defaults to English Wikipedia.

// Hosts a translation may be read from: <code>.wikipedia.org (no mobile hosts, no other
// projects). The host comes from the client, so it is checked before any request is made.
const WIKIPEDIA_HOST_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.wikipedia\.org$/;

function isWikipediaHost(host) {
  return typeof host === 'string' && WIKIPEDIA_HOST_RE.test(host) && host !== 'ko.wikipedia.org';
}

function apiUrlForHost(host) {
  return 'https://' + host + '/w/api.php';
}

// One API request sent as POST, for parameters too long for a URL (50 titles in Cyrillic or Japanese)
async function postWikiApi(apiUrl, params) {
  const body = new URLSearchParams({ format: 'json', formatversion: 2, ...params });
  const res = await wikiApi.post(apiUrl, body, { timeout: 10000 });
  return res.data;
}

// Local names and aliases of the Media (-2), File (6) and Category (14) namespaces of a wiki,
// e.g. dewiki: file ['Datei', 'File', 'Bild', 'Image'], category ['Kategorie', 'Category'].
// Kept a day per wiki; English names only when siteinfo cannot be read.
const namespaceCache = new Map();
const NAMESPACE_CACHE_MS = 24 * 60 * 60 * 1000;

async function fetchNamespaceNames(apiUrl = CONFIG.API.WIKI_URL) {
  const cached = namespaceCache.get(apiUrl);
  if (cached && Date.now() - cached.time < NAMESPACE_CACHE_MS) return cached.names;
  const names = { media: ['Media'], file: ['File', 'Image'], category: ['Category'] };
  try {
    const res = await wikiApi.get(apiUrl, {
      params: { action: 'query', meta: 'siteinfo', siprop: 'namespaces|namespacealiases', format: 'json', formatversion: 2 }
    });
    const q = res.data.query || {};
    const add = (id, name) => {
      const list = id === -2 ? names.media : id === 6 ? names.file : id === 14 ? names.category : null;
      if (list && name && !list.includes(name)) list.push(name);
    };
    Object.values(q.namespaces || {}).forEach(ns => {
      add(ns.id, ns.name);
      add(ns.id, ns.canonical);
    });
    (q.namespacealiases || []).forEach(a => add(a.id, a.alias));
    namespaceCache.set(apiUrl, { time: Date.now(), names });
  } catch (e) {
    serverLogger.error(`Error fetching namespaces of ${apiUrl}:`, { message: e.message, code: e.code });
  }
  return names;
}

// Magic words for the options of images (img_thumbnail…) of a wiki: [{ name, aliases }],
// e.g. dewiki's 'mini' and 'hochkant'. Kept a day per wiki; [] when they cannot be read.
const fileWordCache = new Map();

async function fetchFileWords(apiUrl = CONFIG.API.WIKI_URL) {
  const cached = fileWordCache.get(apiUrl);
  if (cached && Date.now() - cached.time < NAMESPACE_CACHE_MS) return cached.words;
  try {
    const { query } = await postWikiApi(apiUrl, { action: 'query', meta: 'siteinfo', siprop: 'magicwords' });
    const words = query.magicwords.filter(w => w.name.startsWith('img_'));
    fileWordCache.set(apiUrl, { time: Date.now(), words });
    return words;
  } catch (e) {
    serverLogger.error(`Error fetching magic words of ${apiUrl}:`, { message: e.message, code: e.code });
    return [];
  }
}

async function fetchTemplateLinksForPage(pageTitle, namespace = 10, apiUrl = CONFIG.API.WIKI_URL) {
  try {
    let titles = [], cont = null;
    do {
      const params = {
        action: "query",
        titles: pageTitle,
        prop: "templates",
        tlnamespace: namespace,
        tllimit: "max",
        format: "json",
        ...(cont && { tlcontinue: cont })
      };
      const res = await wikiApi.get(apiUrl, { params });
      const pages = res.data.query.pages;
      for (const pid in pages) {
        if (pages[pid].templates)
          titles.push(...pages[pid].templates.map(l => l.title));
      }
      cont = res.data.continue?.tlcontinue;
    } while (cont);
    return titles;
  } catch (e) {
    serverLogger.error(`Error fetching template links for ${pageTitle}:`, e);
    return [];
  }
}

async function fetchLinksForPage(pageTitle, namespace = 0, apiUrl = CONFIG.API.WIKI_URL) {
  try {
    let titles = [], cont = null;
    do {
      const params = {
        action: "query",
        titles: pageTitle,
        prop: "links",
        plnamespace: namespace,
        pllimit: "max",
        format: "json",
        ...(cont && { plcontinue: cont })
      };
      const res = await wikiApi.get(apiUrl, { params });
      const pages = res.data.query.pages;
      if (namespace === 10)
        require('fs').writeFileSync('./debug2.info', JSON.stringify(pages));
      for (const pid in pages) {
        if (pages[pid].links)
          titles.push(...pages[pid].links.map(l => l.title));
      }
      cont = res.data.continue?.plcontinue;
    } while (cont);
    return titles;
  } catch (e) {
    serverLogger.error(`Error fetching links for ${pageTitle}:`, e);
    return [];
  }
}

async function fetchLangLinksForBatch(titleBatch) {
  try {
    let data = {}, cont = null;
    do {
      const params = {
        action: "query",
        prop: "langlinks",
        titles: titleBatch.join("|"),
        lllimit: "max",
        format: "json",
        ...(cont && { llcontinue: cont })
      };
      const res = await wikiApi.get(CONFIG.API.WIKI_URL, { params });
      const pages = res.data.query.pages;
      for (const pid in pages) {
        const t = pages[pid].title;
        if (!data[t]) data[t] = {};
        if (pages[pid].langlinks) {
          pages[pid].langlinks.forEach(l => {
            data[t][l.lang] = true;
          });
        }
      }
      cont = res.data.continue?.llcontinue;
    } while (cont);
    return data;
  } catch (e) {
    serverLogger.error('Error fetching language links:', e);
    return {};
  }
}

async function fetchLangLinksForBatch2(titleBatch, redirects = false, lllang, apiUrl = CONFIG.API.WIKI_URL) {
  try {
    let data          = {};    // Actual page name → { lang: translated name }
    let cont          = null;
    const redirectMap = {};    // Redirect (from → to)
    const normalizedMap = {};  // Normalization (from → to)

    do {
      const params = {
        action: "query",
        prop:   "langlinks",
        titles: titleBatch.join("|"),
        lllimit: "max",
        format:  "json",
        ...(redirects && { redirects: true }),
        ...(lllang    && { lllang }),
        ...(cont      && { llcontinue: cont })
      };

      const res = await wikiApi.get(apiUrl, { params });
      const q   = res.data.query;

      // 1) normalized processing
      if (q.normalized) {
        q.normalized.forEach(n => {
          normalizedMap[n.from] = n.to;
        });
      }

      // 2) redirects processing
      if (q.redirects) {
        q.redirects.forEach(r => {
          redirectMap[r.from] = r.to;
        });
      }

      // 3) pages → accumulate data
      for (const pid in q.pages) {
        const pg = q.pages[pid];
        const title = pg.title; // Actual page name
        if (!data[title]) data[title] = {};
        if (pg.langlinks) {
          pg.langlinks.forEach(l => {
            data[title][l.lang] = l["*"];
          });
        }
      }

      cont = res.data.continue?.llcontinue;
    } while (cont);

    // 4) Result mapping: input(orig) → actual page(resolved) → langlinks
    const result = {};
    for (const orig of titleBatch) {
      const resolved = redirectMap[orig] 
                     || normalizedMap[orig] 
                     || orig;
      if (data[resolved] && data[resolved].ko) {
        // The desired format is { inputTitle: { ko: "translation" } },
        // but in fetchKo* functions, it's used as "orig → data[resolved].ko" string
        result[orig] = { ko: data[resolved].ko };
      }
    }

    return result;

  } catch (e) {
    serverLogger.error('Error fetching language links:', e);
    return {};
  }
}

let cachedSuggestedPages = null;
function getCachedSuggestedPages() {
  return cachedSuggestedPages;
}

async function fetchSuggestedPages() {
  try {
    const pagesToFetch = ["Main Page", "Portal:Current events"];
    const unique = new Set();
    for (const p of pagesToFetch) {
      const links = await fetchLinksForPage(p);
      links.forEach(t => unique.add(t));
    }
    const all = Array.from(unique);
    const bothJaZh = [], eitherJaZh = [], multiLang = [];
    for (let i = 0; i < all.length; i += CONFIG.REQUEST.MAX_BATCH_SIZE) {
      const batch = all.slice(i, i + CONFIG.REQUEST.MAX_BATCH_SIZE);
      const langData = await fetchLangLinksForBatch(batch);
      for (const title in langData) {
        const langs = langData[title];
        const hasJa = !!langs.ja, hasZh = !!langs.zh, hasKo = !!langs.ko;
        const cnt = Object.keys(langs).length;
        if (!hasKo) {
          if (hasJa && hasZh) bothJaZh.push(title);
          else if (hasJa || hasZh) eitherJaZh.push(title);
          else if (cnt >= 15) multiLang.push(title);
        }
      }
    }
    cachedSuggestedPages = {
      bothJaZh,
      eitherJaZh: eitherJaZh.filter(t => !bothJaZh.includes(t)),
      multiLang: multiLang.filter(t =>
        !bothJaZh.includes(t) && !eitherJaZh.includes(t)
      )
    };
  } catch (e) {
    serverLogger.error('Error in fetchSuggestedPages:', e);
  }
}

async function fetchKoLinks(pageTitle, apiUrl = CONFIG.API.WIKI_URL) {
  try {
    let titles = [];
    const pagesToFetch = [pageTitle];
    const unique = new Set();
    for (const p of pagesToFetch) {
      const links = await fetchLinksForPage(p, 0, apiUrl);
      links.forEach(t => unique.add(t));
    }
    const all = Array.from(unique);
    for (let i = 0; i < all.length; i += CONFIG.REQUEST.MAX_BATCH_SIZE) {
      const batch = all.slice(i, i + CONFIG.REQUEST.MAX_BATCH_SIZE);
      // Korean links only (lllang="ko"): all languages would take many more requests
      const langData = await fetchLangLinksForBatch2(batch, false, "ko", apiUrl);
      for (const title in langData) {
        const langs = langData[title];
        if (langs.ko) {
          titles.push(title + ' → ' + langs.ko);
        }
      }
    }
    return titles;
  } catch (e) {
    serverLogger.error('Error in fetchKoLinks:', e);
    return [];
  }
}

async function fetchKoTemplateLinks(pageTitle, apiUrl = CONFIG.API.WIKI_URL) {
  try {
    let titles = [];
    const pagesToFetch = [pageTitle];
    const unique = new Set();
    for (const p of pagesToFetch) {
      const links = await fetchTemplateLinksForPage(p, 10, apiUrl);
      links.forEach(t => unique.add(t));
    }
    const all = Array.from(unique);
    for (let i = 0; i < all.length; i += CONFIG.REQUEST.MAX_BATCH_SIZE) {
      const batch = all.slice(i, i + CONFIG.REQUEST.MAX_BATCH_SIZE);
      // Changed fetchLangLinksForBatch2 call (redirects=true, lllang="ko")
      const langData = await fetchLangLinksForBatch2(batch, true, "ko", apiUrl);
      for (const title in langData) {
        const langs = langData[title];
        if (langs.ko) {
          const langKo = langs.ko.replace(/^틀:/, '');
          // Drop the namespace prefix, whatever the source wiki calls it (Template:, Vorlage:, Modèle:…):
          // every title here is in the template namespace (tlnamespace=10)
          const newTitle = title.replace(/^[^:]+:/, '');
          titles.push(newTitle + '\t' + langKo);
        }
      }
    }
    return titles;
  } catch (e) {
    serverLogger.error('Error in fetchKoTemplateLinks:', e);
    return [];
  }
}

module.exports = {
  fetchTemplateLinksForPage,
  fetchLinksForPage,
  fetchLangLinksForBatch,
  fetchLangLinksForBatch2,
  fetchSuggestedPages,
  fetchKoLinks,
  fetchKoTemplateLinks,
  getCachedSuggestedPages,
  fetchNamespaceNames,
  fetchFileWords,
  postWikiApi,
  isWikipediaHost,
  apiUrlForHost
};
