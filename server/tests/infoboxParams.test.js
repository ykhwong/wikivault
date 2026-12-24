// node --test tests/infoboxParams.test.js   (from server/; needs no npm install)
const test = require('node:test');
const assert = require('node:assert/strict');
const { MaintenanceTemplates } = require('../src/services/maintenanceTemplateService');
const { InfoboxParams, ParamNames, patternOf } = require('../src/services/infoboxParamService');

const EN = 'https://en.wikipedia.org/w/api.php';
const KO = 'https://ko.wikipedia.org/w/api.php';

const PERSON = `{{정보상자
| 제목 = {{{이름|{{{name|}}}}}}
| 자료1 = {{{birth_date|}}} {{{출생지|}}} {{{배우자|}}} {{{honorific prefix|}}} {{{image|}}}
| 자료2 = {{{구단1|}}} {{{구단2|}}} {{{면적_km2|}}} <!-- {{{숨김|}}} -->
}}<noinclude>{{{motto|}}}</noinclude>`;
const WAR = `local param_ko = {
	['교전국1'] = 'combatant1',
	--['없음'] = 'map_relief',
}
local text = self.args.date .. self.args['지도']
render('지휘관', '지휘관 목록'):addClass('location'):addClass('status')
function f(prefix) return self.args[prefix .. 1] end`;

// The names that a prompt offers
const offered = (prompt) => prompt.split('\n<KOREAN TEMPLATE PARAMETERS>\n')[1];

function setup({ answer = {}, down = () => false, pages = {}, templatedata } = {}) {
  const ko = {
    redirects: { 'Template:Infobox person': '틀:인물 정보', 'Template:Infobox war': '틀:전쟁 정보' },
    pages: {
      '틀:인물 정보': PERSON,
      '틀:전쟁 정보': '<includeonly>{{#invoke:War|main}}</includeonly>',
      '모듈:War': WAR,
      '틀:국가 정보': '{{#if:{{{p1|}}}|{{#invoke:Template wrapper|wrap|_template=옛 국가 정보}}|{{{수도|}}}}}',
      '틀:옛 국가 정보': '{{{시작|}}}',
      '틀:Cite web': '{{{url|}}}',
      ...pages
    }
  };
  const links = { 'Template:Infobox country': '틀:국가 정보' };
  const errors = [];
  const prompts = [];
  const requests = [];
  let revid = 1;
  const request = async (url, params) => {
    requests.push(params);
    if (down(url, params)) throw new Error('down');
    if (params.action === 'templatedata') return { pages: { 1: templatedata ? { params: templatedata } : { notemplatedata: true } } };
    const q = { normalized: [], redirects: [], pages: [] };
    for (const from of params.titles.split('|')) {
      if (url === EN) {
        q.pages.push({ title: from, ...(links[from] && { langlinks: [{ title: links[from] }] }) });
        continue;
      }
      let title = ko.redirects[from];
      if (title) q.redirects.push({ from, to: title });
      else {
        title = from.replace('Template:', '틀:').replace('Module:', '모듈:');
        q.normalized.push({ from, to: title });
      }
      const content = ko.pages[title];
      q.pages.push(content === undefined ? { title, missing: true }
        : { title, ...(params.rvprop && { revisions: [{ revid, slots: { main: { content } } }] }) });
    }
    return { query: q };
  };
  const wiki = new MaintenanceTemplates({ request, onError: (m) => errors.push(m) });
  const askModel = async (prompt) => {
    prompts.push(prompt);
    if (answer instanceof Error) throw answer;
    return Array.isArray(answer) || typeof answer !== 'object' ? answer
      : Object.entries(answer).map(([from, to]) => ({ from, to }));
  };
  const service = new InfoboxParams({ wiki, askModel });
  return { clean: (text) => service.clean(text, EN), errors, prompts, requests, edit: () => { revid++; } };
}

test('names that the template reads in Korean too become Korean, without asking the model', async () => {
  const s = setup();
  assert.equal(await s.clean('{{Infobox person\n| name = A {{lang|en|name=x}}\n}}\nText'),
    '{{Infobox person\n| 이름 = A {{lang|en|name=x}}\n}}\nText');
  const korean = '{{Infobox person|이름=A|출생지=B|1=C|D}}';
  assert.equal(await s.clean(korean), korean);
  assert.equal(s.prompts.length, 0);
});

test('foreign names that the template reads: asked for, but they never go', async () => {
  const s = setup({ answer: { birth_date: null, image: 'honorific prefix', 'honorific prefix': '배우자' } });
  assert.equal(await s.clean('{{Infobox person|birth_date=1900|image=|honorific prefix=Sir|배우자=B}}'),
    '{{Infobox person|birth_date=1900|image=|honorific prefix=Sir|배우자=B}}');
  assert.match(s.prompts[0], /"from":"birth_date"/);
});

test('no question about names it reads when the template has no Korean ones', async () => {
  const s = setup({ pages: { '틀:인물 정보': '{{{name|}}} {{{image|}}}' } });
  assert.equal(await s.clean('{{Infobox person|name=A|image=B}}'), '{{Infobox person|name=A|image=B}}');
  assert.equal(s.prompts.length, 0);
});

// {{음악가 정보}}, as !Action Pact! uses it
const MUSICIAN = `{{정보상자|제목={{#if:{{{name|{{{이름|{{PAGENAMEBASE}}}}}}}}|{{{name|{{{이름|}}}}}}}}
|그림={{{그림|{{{사진|{{{image|}}}}}}}}} |크기={{{그림크기|{{{사진크기|{{{image_size|}}}}}}}}}
|title={{{alt|{{{그림설명|{{{설명|{{{Img_capt|{{{caption|}}}}}}}}}}}}}}} |alt={{{alt|{{{대체|}}}}}}
|설명={{{그림설명|{{{설명|{{{Img_capt|{{{caption|}}}}}}}}}}}}
|내용4={{{예명|{{{nickname|{{{Alias|}}}}}}}}} |내용13={{{장르|{{{Genre|{{{genre|}}}}}}}}}
|색={{{background|}}} |내용28={{{past_members|}}}}}`;

test('several names for one parameter, in any order', async () => {
  const s = setup({ pages: { '틀:인물 정보': MUSICIAN }, answer: { background: null, past_members: null, alt: '대체' } });
  assert.equal(await s.clean('{{Infobox person\n|name = A\n|image = \n|image_size = \n|caption = c\n|alt = d\n|background = group_or_band\n|alias = B\n|genre = [[Punk]]\n|past_members = C\n}}'),
    '{{Infobox person\n|이름 = A\n|그림 = \n|그림크기 = \n|그림설명 = c\n|대체 = d\n|background = group_or_band\n|예명 = B\n|장르 = [[Punk]]\n|past_members = C\n}}');
  assert.doesNotMatch(offered(s.prompts[0]), /genre|Alias/i, 'only the Korean name is offered');
});

test('two filled names of one parameter stay; an empty one that would hide the other goes', async () => {
  const s = setup({ pages: { '틀:인물 정보': MUSICIAN } });
  assert.equal(await s.clean('{{Infobox person|Genre=A|genre=B}}'), '{{Infobox person|Genre=A|genre=B}}');
  assert.equal(await s.clean('{{Infobox person|Genre=|genre=B|장르= }}'), '{{Infobox person|장르=B}}');
  assert.equal(await s.clean('{{Infobox person|genre=A|genre=B|image=|그림=}}'), '{{Infobox person|장르=B|image=|그림=}}');
});

test('other names get the one the model picks, or go with their value', async () => {
  const s = setup({ answer: { spouse: '배우자', motto: null } });
  assert.equal(await s.clean('{{Infobox person\n| name = A\n| spouse   = [[B|C]]\n| motto = x {{y|z=1}}\n| alt =\n}}\nText {{spouse|motto=1}}'),
    '{{Infobox person\n| 이름 = A\n| 배우자   = [[B|C]]\n}}\nText {{spouse|motto=1}}');
  assert.match(s.prompts[0], /"from":"spouse"/);
  assert.doesNotMatch(s.prompts[0], /"from":"alt"/, 'empty ones go without a question');
  assert.doesNotMatch(s.prompts[0], /숨김/, 'comments are not read');
  assert.doesNotMatch(offered(s.prompts[0]), /motto/, 'nor is the documentation');
});

test('a name written differently needs no model', async () => {
  const s = setup();
  assert.equal(await s.clean('{{Infobox person|honorific_prefix=Sir|Birth-Date=1900}}'), '{{Infobox person|honorific prefix=Sir|birth_date=1900}}');
  assert.equal(s.prompts.length, 0);
});

test('invented names and names used already are refused', async () => {
  const s = setup({ answer: { spouse: '아내', full_name: '이름', partner: '배우자', wife: '배우자' } });
  assert.equal(await s.clean('{{Infobox person|name=A|spouse=B|full_name=A B|partner=C|wife=D}}'),
    '{{Infobox person|이름=A|배우자=C}}');
});

test('an empty parameter does not win over the renamed one', async () => {
  const s = setup({ answer: { spouse: '배우자' } });
  assert.equal(await s.clean('{{Infobox person|spouse=B|배우자= |name=A}}'), '{{Infobox person|배우자=B|이름=A}}');
});

test('numbered names are asked for once', async () => {
  const s = setup({ answer: { 'club#': '구단#', 'area_km2': '면적_km2' } });
  assert.equal(await s.clean('{{Infobox person|club1=A|club2=B|club3=C|area_km2=5}}'),
    '{{Infobox person|구단1=A|구단2=B|면적_km2=5}}', 'the template has no 구단3');
  assert.equal(s.prompts[0].match(/"from":"club#"/g).length, 1);
  assert.deepEqual(patternOf('team1_km2'), { pattern: 'team#_km2', digits: ['1'] });
});

test('parameters nothing was said about stay', async () => {
  const s = setup({ answer: { spouse: '배우자' } });
  assert.equal(await s.clean('{{Infobox person|spouse=B|motto=x}}'), '{{Infobox person|배우자=B|motto=x}}');
});

test('boxes in boxes, and other templates', async () => {
  const s = setup({ answer: { spouse: '배우자', module: null } });
  assert.equal(await s.clean('{{Infobox person|image={{Infobox person|spouse=B|x=}}|module={{Infobox person|spouse=C}}}} {{Cite web|url=u|foo=1}}'),
    '{{Infobox person|image={{Infobox person|배우자=B}}}} {{Cite web|url=u|foo=1}}');
});

test('several boxes: one question for each Korean template, every box fitted by itself', async () => {
  const s = setup({ answer: { spouse: '배우자', capital: '수도' } });
  assert.equal(await s.clean('{{Infobox person|name=A|배우자=B}}\n{{Infobox country|capital=C}}\n{{Infobox person|name=D|spouse=E}}\n{{Infobox person|spouse=F|배우자=G}}'),
    '{{Infobox person|이름=A|배우자=B}}\n{{국가 정보|수도=C}}\n{{Infobox person|이름=D|배우자=E}}\n{{Infobox person|배우자=G}}');
  assert.equal(s.prompts.length, 2);
});

test('what one box or page has filled does not change the question', async () => {
  const [a, b] = [setup(), setup()];
  await a.clean('{{Infobox person|name=A|배우자=B}} {{Infobox person|spouse=E}}');
  await b.clean('{{Infobox person|spouse=E}}');
  assert.equal(a.prompts[0], b.prompts[0]);
});

test('found by the interlanguage link only: gets the Korean name; passed-on parameters count', async () => {
  const s = setup({ answer: { capital: '수도' } });
  assert.equal(await s.clean('{{Infobox country|capital=A|시작=1900|p1=B}}'), '{{국가 정보|수도=A|시작=1900|p1=B}}');
});

test('modules: Korean names they translate, and names made with numbers', async () => {
  const s = setup({ answer: { 'commander#': '지휘관#', weather: null } });
  assert.equal(await s.clean('{{Infobox war|date=1900|Combatant_1=A|commander1=B|commander2a=C|weather=D}}'),
    '{{Infobox war|date=1900|교전국1=A|지휘관1=B|지휘관2a=C}}');
  assert.doesNotMatch(offered(s.prompts[0]), /combatant|없음/);
});

test('modules: a word that may be no parameter is asked for, but never goes', async () => {
  const s = setup({ answer: { location: '지도', status: null } });
  assert.equal(await s.clean('{{Infobox war|location=A|status=B}}'), '{{Infobox war|지도=A|status=B}}');
});

test('modules: TemplateData narrows the list down', async () => {
  const s = setup({ answer: { 'commander#': '지휘관#' }, templatedata: { 지휘관1: {}, 지휘관2: {} } });
  assert.equal(await s.clean('{{Infobox war|commander1=B}}'), '{{Infobox war|지휘관1=B}}');
  assert.doesNotMatch(offered(s.prompts[0]), /지휘관 목록/);
});

test('a named footnote in a parameter that goes moves to its next use', async () => {
  const s = setup({ answer: { motto: null } });
  assert.equal(await s.clean('{{Infobox person|name=A|motto=x<ref name="r">Source</ref>}} B<ref name="r"/>'),
    '{{Infobox person|이름=A}} B<ref name="r">Source</ref>');
});

test('answers are kept until the Korean template changes', async () => {
  const s = setup({ answer: { spouse: '배우자', motto: null } });
  await s.clean('{{Infobox person|spouse=B}}');
  await s.clean('{{Infobox person|spouse=C}}');
  assert.equal(s.prompts.length, 1);
  await s.clean('{{Infobox person|spouse=C|motto=D}}');
  assert.doesNotMatch(s.prompts[1], /"from":"spouse"/);
  s.edit();
  await s.clean('{{Infobox person|spouse=C}}');
  assert.match(s.prompts[2], /"from":"spouse"/);
});

test('whatever fails, the box stays as it is', async () => {
  const text = '{{Infobox person|name=A|spouse=B|alt=}}';
  for (const options of [
    { answer: new Error('quota') }, { answer: 'nonsense' }, { down: () => true },
    { down: (url, p) => !!p.rvprop }, { pages: { '틀:인물 정보': 'no parameters' } }
  ]) {
    assert.equal(await setup(options).clean(text), text);
  }
  const war = '{{Infobox war|weather=B}}';
  assert.equal(await setup({ pages: { '모듈:War': undefined } }).clean(war), war);
});

test('names read in place of each other are the same only when always read together', () => {
  const names = new ParamNames();
  names.addTemplate('{{{이름|{{{원어이름|{{{native_name|}}}}}}}}} {{{원어이름|{{{native_name}}}}}} {{{alt|{{{설명|}}}}}} {{{alt}}}');
  names.finish();
  assert.equal(names.koreanOf('native_name'), '원어이름');
  assert.equal(names.koreanOf('alt'), null);
});
