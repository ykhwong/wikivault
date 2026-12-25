const { serverLogger } = require('../config/logger');
const CONFIG = require('../config');
const {
  removeTemplates,
  removeCategories,
  normalizeFileNamespace,
  removeItalicsPreserveBold,
  replaceTemplates,
  cleanupTemplates,
  templateMap
} = require('../utils/textProcessor');
const { extractRefs } = require('../utils/refMarkers');
const { fetchKoLinks, fetchKoTemplateLinks, fetchNamespaceNames, postWikiApi } = require('./wikiService');
const { MaintenanceTemplates } = require('./maintenanceTemplateService');
const { MissingTemplates } = require('./missingTemplateService');
const { MissingMedia } = require('./missingMediaService');

// What the AI translation and the fast translation do with a page before it is translated

const maintenanceTemplates = new MaintenanceTemplates({
  request: postWikiApi,
  onError: (message, e) => serverLogger.error(message, { message: e.message, code: e.code, status: e.response?.status })
});
const missingTemplates = new MissingTemplates({ wiki: maintenanceTemplates });
const missingMedia = new MissingMedia({ wiki: maintenanceTemplates });

/**
 * text: wikitext of the page (or a part of it) named title, on the wiki of apiUrl; lang: its
 * language ('en'). fitInfoboxes(text): async, the text with its infoboxes fitted, or null.
 * Returns { text: with markers for its footnotes, refs: extractRefs(), refTemplates: the Korean
 * names of templates for convertRef(), koLinks: lines of fetchKoLinks() }.
 */
async function prepareSource(text, { title, apiUrl, lang, removeMissingTemplates, removeMissingMedia, fitInfoboxes = null }) {
  // Maintenance templates are recognized on every Wikipedia (maintenanceTemplateService).
  // TEMPLATES_TO_CLEANUP is English Wikipedia's; other Wikipedias rely on the interlanguage
  // links of their templates (replaceTemplates below).
  const cleanupList = lang === 'en' ? CONFIG.TEMPLATES_TO_CLEANUP : [];
  const nsNames = await fetchNamespaceNames(apiUrl);
  text = removeTemplates(text, await maintenanceTemplates.decide(text, apiUrl, lang));
  // Before the templates, which may get names the source wiki does not know
  if (removeMissingMedia) text = await missingMedia.clean(text, apiUrl, nsNames);
  if (removeMissingTemplates) text = await missingTemplates.clean(text, apiUrl, templateMap([], cleanupList));
  if (fitInfoboxes) text = await fitInfoboxes(text);
  text = removeCategories(text, nsNames.category);
  text = text.replace(/\[\[\s*Image\s*:/ig, '[[File:');
  text = normalizeFileNamespace(text, nsNames.file);
  // Footnotes stay here, except those with sentences to translate: the translator gets markers,
  // and they are put back into its answer (refMarkers). Before the italics are removed, which
  // footnotes keep (book titles).
  const refs = extractRefs(text, lang);
  text = removeItalicsPreserveBold(refs.text);
  text = cleanupTemplates(text, cleanupList);
  const templates = await fetchKoTemplateLinks(title, apiUrl);
  if (templates.length) text = replaceTemplates(text, templates);
  const koLinks = await fetchKoLinks(title, apiUrl);
  return { text, refs, refTemplates: templateMap(templates, cleanupList), koLinks };
}

module.exports = { maintenanceTemplates, prepareSource };
