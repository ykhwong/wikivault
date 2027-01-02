const express = require('express');
const { StringDecoder } = require('string_decoder');
const axios = require('axios');
const { APIError, redactUrl, sanitizeResponseData, readErrorResponseData } = require('../utils/errors');
const { hasActiveRequest, startRequest, endRequest } = require('../utils/requestTracker');
const { requestWithRateLimiting } = require('../utils/rateLimiter');
const { serverLogger } = require('../config/logger');
const { recordTranslateEvent } = require('../services/translateEventStore');
const CONFIG = require('../config');
const { replaceStrForTranslation } = require('../utils/textProcessor');
const { convertRef, linkMap, RefRestorer, RefStream } = require('../utils/refMarkers');
const { supplementPrompt } = require('../utils/supplementPrompt');
const { isWikipediaHost, apiUrlForHost, fetchFileWords } = require('../services/wikiService');
const { maintenanceTemplates, prepareSource } = require('../services/translateSourceService');
const { translateWikitext } = require('../services/fastTranslateService');
const { InfoboxParams } = require('../services/infoboxParamService');
const {
  fetchCheckPageJSON,
  fetchUserRights,
  getQuota,
  checkLimit,
  getTodayKSTDate,
  incrementAndSaveUsage
} = require('../services/translateLimitService');

const router = express.Router();

// MediaWiki's limit for a page
const MAX_PAGE_BYTES = 2 * 1024 * 1024;

const infoboxParams = new InfoboxParams({ wiki: maintenanceTemplates, askModel: askForJson });

const SAFETY_SETTINGS = [
  { category: "HARM_CATEGORY_HARASSMENT", threshold: "OFF" },
  { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "OFF" },
  { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "OFF" },
  { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "OFF" },
  { category: "HARM_CATEGORY_CIVIC_INTEGRITY", threshold: "OFF" }
];

// A short question to the translation model, whose limiter it shares. Returns its JSON answer, parsed.
async function askForJson(prompt, responseSchema) {
  const { data } = await requestWithRateLimiting('translate', apiKey =>
    axios.post(
      `${CONFIG.API.GEMINI_JSON_URL}?key=${apiKey}`,
      {
        safetySettings: SAFETY_SETTINGS,
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema,
          thinkingConfig: { thinkingBudget: 0 }
        }
      },
      { timeout: 30000 }
    )
  );
  const parts = data.candidates?.[0]?.content?.parts || [];
  return JSON.parse(parts.map(p => p.text || '').join(''));
}

// English name of a Wikipedia's language for the prompt, from its host's first label
// ('fr' → 'French', 'be-tarask' → 'Belarusian (Taraskievica orthography)'); the code
// itself when Intl does not know it ('zh-yue', 'zh-min-nan').
function languageName(code) {
  if (code === 'en') return 'English';
  if (code === 'simple') return 'Simple English';
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(code);
    if (name && name.toLowerCase() !== code.toLowerCase()) return name;
  } catch (e) {
    // not a BCP 47 tag
  }
  return code;
}

// How many AI translations the user has left today: { state, limit, used, remaining }
// (getQuota). /api/translate requires the login, and so does this; the user name comes from
// the token only, so OAUTH_ENFORCE=false without one is a 401 too.
router.get('/translate/quota', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!req.wikiUser) return res.status(401).json({ error: 'Login required.', code: 'auth_required' });
  const { username } = req.wikiUser;
  try {
    const [checkPageConfig, userRights] = await Promise.all([fetchCheckPageJSON(), fetchUserRights(username)]);
    res.json(Object.assign({ status: 'ok' }, await getQuota(checkPageConfig, username, userRights)));
  } catch (err) {
    serverLogger.warn('Translate quota could not be read', { username, message: err.message, code: err.code });
    res.status(503).json({ error: 'The daily limit is unavailable.', code: 'quota_unavailable' });
  }
});

// Translation (stream)
// source_host: the Wikipedia the page is from, e.g. 'fr.wikipedia.org' (any Wikipedia
// but the Korean one); English Wikipedia when not given (WikiVault v1 sends none).
// remove_missing_templates: true to take out the templates the Korean Wikipedia does not
// have (missingTemplateService); remove_missing_media: true for the files that it cannot show
// (missingMediaService); match_infobox_params: true to give the parameters of infoboxes the
// Korean names of their Korean template, without those it does not have (infoboxParamService).
// v1 sends none of them.
// supplement: { enabled, title }: the model merges the page with the Korean one (v1).
// { enabled, title, additions: true, page }: it answers only with what to add to the Korean
// page, whose text comes in numbered blocks (v2, supplementPrompt.js).
router.post('/translate', async (req, res) => {
  const decoder = new StringDecoder('utf8');
  let { username, title, korean_title, translation_request, thinking, thinking_amount, temperature, supplement, prompt, source_host, remove_missing_templates, remove_missing_media, match_infobox_params } = req.body;
  const endpoint = '/api/translate';

  try {
    if (!username || !prompt)
      throw new APIError("Missing required field", 400);

    const sourceHost = source_host == null || source_host === '' ? 'en.wikipedia.org' : String(source_host).toLowerCase();
    if (!isWikipediaHost(sourceHost))
      throw new APIError("Invalid source wiki", 400);
    const additionsOnly = !!supplement?.enabled && supplement.additions === true;
    if (additionsOnly && (typeof supplement.page !== 'string' || !supplement.page.trim()))
      throw new APIError("Missing Korean page", 400);
    const sourceApiUrl = apiUrlForHost(sourceHost);
    const sourceLang = sourceHost.split('.')[0];
    const isEnglish = sourceLang === 'en';
    const langName = languageName(sourceLang);

    // Daily limit check (KST, CheckPageJSON + user rights)
    let limitResult;
    try {
      const checkPageConfig = await fetchCheckPageJSON();
      const userRights = await fetchUserRights(username);
      limitResult = await checkLimit(checkPageConfig, username, userRights);
    } catch (limitErr) {
      serverLogger.warn('Translate daily limit check failed', {
        username,
        message: limitErr.message,
        code: limitErr.code
      });
      return res.status(503).json({ error: 'Service unavailable (limit check).' });
    }
    if (!limitResult.allowed) {
      return res.status(limitResult.statusCode).json({
        error: limitResult.message || 'Access denied or daily limit reached.',
        code: limitResult.code
      });
    }

    // Before the call is counted: a refused request costs nothing. Answered here, not thrown:
    // the catch below ends a request of the user, and this one has not started.
    if (hasActiveRequest(username)) {
      return res.status(429).json({
        error: `You have reached the maximum number of active requests (${3}). Please wait for one to complete.`
      });
    }
    startRequest(username, endpoint);
    await incrementAndSaveUsage(getTodayKSTDate(), username);
    // Titles from other Wikipedias carry their language, e.g. 'fr:Paris'
    recordTranslateEvent({ username, title: isEnglish ? title : sourceLang + ':' + title });

    const source = await prepareSource(prompt, {
      title,
      apiUrl: sourceApiUrl,
      lang: sourceLang,
      removeMissingTemplates: remove_missing_templates === true,
      removeMissingMedia: remove_missing_media === true,
      fitInfoboxes: match_infobox_params === true ? text => infoboxParams.clean(text, sourceApiUrl) : null
    });
    prompt = source.text;
    const { refs, koLinks } = source;

    let input_data = '';
    let request_data = '';
    const info_data = `<NOTICE>
1. DO NOT Translate or Modify the Following Structures:
  1-1. <ref> tags
    * <ref name="${refs.prefix}1"/>, <ref name="${refs.prefix}2"/>, ... are markers that stand for footnotes. Copy every marker exactly as-is, once, right after the translation of the text it follows. Never omit, renumber, merge or invent markers.
    * In any other <ref> ... </ref>, translate only explanatory sentences. Keep the tag and its attributes, and cited sources (authors, titles, publishers, dates, URLs and {{ ... }} templates) exactly as-is.
  1-2. {{ ... }} Templates
    * The template name and parameter names must never be translated.
    * Only translate content inside the parameters if it is clearly a descriptive sentence or phrase in natural language.
    * Never translate settings, URLs, filenames, configuration flags, or template-specific values.
    * Examples:
      * For instance, in the template syntax {{a|b=c|d=e}}, a is the template name, and b and d are parameter names. These elements should never be translated. While c and e are parameter values and can usually be translated, do not translate them if they appear to be settings, configuration options, or technical keywords.
      * Do NOT translate anything inside these templates (keep them completely unchanged). This rule applies to—but is not limited to—these particular templates.
        * {{갤러리|...}}
        * {{여러그림|...}}
        * {{공용|...}}
        * {{위키공용분류|...}}
  1-3. Do not translate what appears to be file names.
    * For example, if you see 'Video card.jpg', quote and use it **as-is**.
    * However, if the content is in the form of '[[File:AAA.jpg|...]]', then the ... part **should be translated**.
      * Do not translate file/image options such as '|thumb', '|right', '|upright ,'|left', '|none', etc.
  1-4. Do not translate <gallery> and </gallery> tag names. Use the names **as-is**.
  1-5. Do not translate any bibliographies or references.${/\[\[분류:/.test(prompt) ? `
  1-6. Copy category links such as [[분류:...]] exactly as-is, each in its original position. Never move, omit or add any.` : ''}
2. Do not use honorific or formal verb endings (e.g., use "달라진다" instead of "달라집니다").
${isEnglish ? `3. If section names exist, please convert them as follows:
  3-1. == See also == → == 같이 보기 ==
  3-2. == External links == → == 외부 링크 ==
  3-3. == References == → == 각주 ==
  3-4. == Notes == → == 내용주 ==` : `3. If section names exist, convert the ${langName} sections with these meanings as follows:
  3-1. "See also" → == 같이 보기 ==
  3-2. "External links" → == 외부 링크 ==
  3-3. "References" → == 각주 ==
  3-4. "Notes" → == 내용주 ==`}
4. Output only the translation result **without any additional summary or commentary**. In particular, **names of people should be translated as much as possible**.${isEnglish ? '' : `
  4-1. Write foreign proper names (people, places, works) in Hangul following the Korean rules for transcribing foreign words (외래어 표기법) of the original language.`}
</NOTICE>`;

    if (translation_request) {
      request_data = '<ADDITIONAL REQUEST>\n' + translation_request + '\n</ADDITIONAL REQUEST>';
    }

    if (additionsOnly) {
      input_data = supplementPrompt({
        langName,
        koreanTitle: korean_title || supplement.title,
        page: supplement.page,
        notice: info_data,
        request: request_data,
        prompt
      });
    } else if (supplement?.enabled) {
      // Fetch Korean wiki
      const kowikiUrl = 'https://ko.wikipedia.org/w/index.php?title=' +
        encodeURIComponent(supplement.title) +
        '&action=raw';
      let kowikiData = '';
      try {
        const r = await axios.get(kowikiUrl, {
          headers: { 'User-Agent': CONFIG.API.WIKI_USER_AGENT },
          timeout: 30000
        });
        kowikiData = r.data || '';
      } catch (e) {
        serverLogger.error('Error fetching Korean wiki:', {
          url: kowikiUrl,
          message: e.message,
          code: e.code,
          status: e.response?.status,
          stack: e.stack
        });
        throw new APIError('Failed to fetch Korean Wikipedia content', 500);
      }
      input_data = 'The following is the content of a specific ' + langName + ' Wikipedia article that contains MediaWiki markup. ';
      if (korean_title) {
        input_data += '(Korean title: ' + korean_title + ') ' ;
      }
      input_data += 'Please use "Content 2" as a reference to improve or supplement "Content 1".\n\n' +
      info_data + '\n' + request_data + '\n' +
      '<Content 1>\n' + kowikiData + '\n</Content 1>\n\n' +
      '<Content 2>\n' + prompt + '\n</Content 2>';
    } else {
      input_data = 'The following "Content" is from a specific ' + langName + ' Wikipedia article and contains MediaWiki markup. ';
      if (korean_title) {
        input_data += '(Korean title: ' + korean_title + ')' ;
      }
      input_data += 'Please rewrite it in Korean using the same MediaWiki markup, so it can be used on the Korean Wikipedia.\n\n' +
      info_data + '\n' + request_data + '\n' +
      '<Content>\n' + prompt + '\n</Content>\n';
    }

    const generationConfig = { maxOutputTokens: 65536 };
    if (thinking !== true) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    } else {
      const t = parseInt(thinking_amount);
      if ( t === 0 ) {
        // Auto
      } else {
        generationConfig.thinkingConfig = { thinkingBudget: t };
      }
    }

    if (temperature !== "auto") {
      const t = parseFloat(temperature);
      if (!isNaN(t)) generationConfig.temperature = t;
    }

    // Only keep reference phrases whose source title actually appears in <Content>.
    // Spaces and underscores are treated as equivalent ("A B" matches "A_B").
    const normalizedContent = String(prompt || '').replace(/_/g, ' ');
    let titles = koLinks.filter(entry => {
      const enTitle = entry.split(' → ')[0].replace(/_/g, ' ').trim();
      if (!enTitle) return false;
      if (normalizedContent.includes(enTitle)) return true;
      // MediaWiki titles are case-insensitive on the first letter ([[football]] → Football)
      const lowerFirst = enTitle.charAt(0).toLowerCase() + enTitle.slice(1);
      return lowerFirst !== enTitle && normalizedContent.includes(lowerFirst);
    });
    if (titles.length > 0) {
      input_data += '\nIf you find any ' + langName + ' article links([[ ... ]]), please refer to the following reference phrases for translation.\n' +
      '<Reference Phrases>\n';
    for (let i = 0; i < titles.length; i++) {
      input_data += titles[i] + '\n';
    }
    input_data += '</Reference Phrases>';
    input_data += '\nEven if data from the <Reference Phrases> above cannot be found, please do your best to translate the links.\n';
    input_data += 'For example:\n';
    input_data += '1. Instead of "[[2025 Preakness Stakes|제150회 프리크니스 스테이크스]]", translate it as "[[2025 프리크니스 스테이크스|제150회 프리크니스 스테이크스]]".\n';
    input_data += '2. Human names such as "[[Gary Barber]]" should be translated as "[[게리 바버]]."\n';
    input_data += 'However, try to understand the context first—if the name refers to an album originally titled in English or another Latin-based language, ';
    input_data += 'there\'s no need to translate it.';
    }

    require('fs').writeFileSync('./debug_translate.info', input_data);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const response = await requestWithRateLimiting('translate', apiKey =>
      axios.post(
        `${CONFIG.API.GEMINI_URL}?key=${apiKey}`,
        {
          safetySettings: SAFETY_SETTINGS,
          contents: [{ parts: [{ text: input_data }] }],
          generationConfig
        },
        { responseType: 'stream' }
      )
    );

    const refLinks = linkMap(koLinks);
    const refStream = new RefStream(new RefRestorer(refs, raw => convertRef(raw, source.refTemplates, refLinks)));

    response.data.on('data', chunk => {
      const txt = refStream.push(decoder.write(chunk));
      if (txt) res.write(txt);
    });
    response.data.on('end', () => {
      const rem = refStream.push(decoder.end());
      // With a supplement the model merges two articles, and may leave footnotes out on purpose
      const { output, missing } = refStream.end({ reportMissing: !supplement?.enabled, listUndefined: additionsOnly });
      if (rem || output) res.write(rem + output);
      if (missing && !additionsOnly) serverLogger.warn('Translation left out footnotes', { title, sourceHost, missing });
      res.write('\nevent: end\ndata: [DONE]\n');
      res.end();
      endRequest(username);
    });
    response.data.on('error', err => {
      serverLogger.error('Stream error in translate:', {
        username,
        title,
        message: err.message,
        code: err.code,
        stack: err.stack
      });
      const { output } = refStream.end({ complete: false });
      if (output) res.write(output);
      res.write('\nevent: error\ndata: Stream processing error\n');
      res.end();
      endRequest(username);
    });

  } catch (err) {
    endRequest(username);
    const status = err.statusCode || 500;
    const logData = {
      username,
      title,
      endpoint: '/api/translate',
      status,
      message: err.message,
      code: err.code,
      responseStatus: err.response?.status,
      responseData: sanitizeResponseData(err.response?.data),
      stack: err.stack
    };
    
    // API 응답 오류인 경우 상세 정보를 로그에 남김
    if (err.response) {
      // 응답 데이터에서 실제 오류 메시지 읽기
      const errorResponseData = await readErrorResponseData(err.response?.data);
      logData.geminiApiError = {
        status: err.response?.status,
        statusText: err.response?.statusText,
        headers: err.response?.headers,
        errorMessage: errorResponseData,
        errorDetails: typeof errorResponseData === 'object' ? errorResponseData : { rawMessage: errorResponseData },
        requestUrl: redactUrl(err.config?.url),
        requestMethod: err.config?.method
      };
      serverLogger.error('Gemini API Error in translate endpoint:', logData);
    } else {
      serverLogger.error('Error in translate endpoint:', logData);
    }
    
    return res.status(status).json({ error: err.message });
  }
});

// Fast translation (GOOGLE_API_KEY): no WikiVault login needed, so nothing here may use Gemini
// (match_infobox_params of /translate).
// prompt: plain text or HTML, of which only the text comes back (titles, v1).
// With wikitext: true it is the wikitext of a page, whose markup is kept: templates, images,
// footnotes, links and tables (machineTranslation.js). It then takes title, source_host,
// remove_missing_templates and remove_missing_media, as /translate does (v2).
router.post('/fast-translate', async (req, res) => {
  let { prompt, source = 'auto', dest = 'ko' } = req.body;
  // For the error log only; not verified when the request has no session token
  const username = req.wikiUser ? req.wikiUser.username : req.body.username;

  try {
    if (!prompt)
      throw new APIError("Missing required field", 400);

    if (!process.env.GOOGLE_API_KEY)
      throw new APIError("Google API key not configured", 500);

    if (req.body.wikitext === true) {
      const { title, source_host, remove_missing_templates, remove_missing_media } = req.body;
      const host = String(source_host || '').toLowerCase();
      if (typeof prompt !== 'string' || typeof title !== 'string' || !title)
        throw new APIError("Missing required field", 400);
      if (!isWikipediaHost(host))
        throw new APIError("Invalid source wiki", 400);
      if (Buffer.byteLength(prompt) > MAX_PAGE_BYTES)
        throw new APIError("Page too large", 413);
      const apiUrl = apiUrlForHost(host);
      const lang = host.split('.')[0];
      source = lang;   // for the error log
      const page = await prepareSource(prompt, {
        title,
        apiUrl,
        lang,
        removeMissingTemplates: remove_missing_templates === true,
        removeMissingMedia: remove_missing_media === true
      });
      return res.json({ translatedText: await translateWikitext(page, lang, await fetchFileWords(apiUrl)) });
    }

    prompt = prompt.replace(/== *See also *==/i, '== 같이 보기 ==')
    .replace(/== *External links *==/i, '== 외부 링크 ==');

    const response = await axios.post(
      'https://translate-pa.googleapis.com/v1/translateHtml',
      [[[prompt], source, dest], "wt_lib"],
      {
        headers: {
          'Accept': '*/*',
          'Content-Type': 'application/json+protobuf',
          'X-Goog-API-Key': process.env.GOOGLE_API_KEY
        }
      }
    );

    let well = response.data[0][0];
    well = well.replaceAll('<h2>', '\n\n<h2>')
              .replaceAll('</h2>', '</h2>\n\n')
              .replaceAll('<h3>', '\n\n<h3>')
              .replaceAll('</h3>', '</h3>\n\n')
              .replaceAll('<h4>', '\n\n<h4>')
              .replaceAll('</h4>', '</h4>\n\n')
              .replaceAll('<h5>', '\n\n<h5>')
              .replaceAll('</h5>', '</h5>\n\n')
              .replaceAll('<li>', '\n\n<li>');

    const cheerio = require('cheerio');
    const $ = cheerio.load(well);
    let wikitext = $.text().trim().replaceAll(/\n{3,}/mg, "\n\n");
    var lines = wikitext.split('\n');
    for (var i = 0; i < lines.length; i++) {
      lines[i] = lines[i].replace(/^\s+|\s+$/g, '');
    }
    wikitext = lines.join('\n');

    res.json({ 
      translatedText: replaceStrForTranslation(wikitext)
    });

  } catch (err) {
    const status = err.statusCode || 500;
    serverLogger.error('Error in fast-translate endpoint:', {
      username,
      source,
      dest,
      status,
      message: err.message,
      code: err.code,
      responseStatus: err.response?.status,
      responseData: sanitizeResponseData(err.response?.data),
      stack: err.stack
    });
    return res.status(status).json({ error: err.message });
  }
});


module.exports = router; 


