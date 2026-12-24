// Prompt for supplementing a Korean page (supplement.additions of /api/translate, v2 only):
// the model does not write the page again, it answers only with what is to be added.
// The frontend cuts the page into numbered blocks and puts the answer in
// (frontend/v2/29-supplement-text.js, which reads the tags below).

/**
 * langName: English name of the source wiki's language; koreanTitle: title of the Korean
 * page; page: its text in numbered blocks; notice: the rules for translating; request: the
 * user's own request or ''; prompt: the source page.
 */
function supplementPrompt({ langName, koreanTitle, page, notice, request, prompt }) {
  return `"Content 1" is an article of the Korean Wikipedia${koreanTitle ? ` (title: ${koreanTitle})` : ''}. "Content 2" is the ${langName} Wikipedia article on the same subject. Both contain MediaWiki markup.
Find what Content 2 says that Content 1 does not say, translate it into Korean, and write it as additions to Content 1. Content 1 itself stays exactly as it is: never rewrite, correct, shorten or repeat it.

Content 1 is cut into blocks. Every block has its number on the line above it (<<P1>>, <<P2>>, ...). The numbers are not part of the article, and its footnotes are left out.

${notice}
${request}
<OUTPUT FORMAT>
Answer only with these tags, in the order of the blocks. Nothing outside of them:
<addition after="P12">
Korean wikitext that goes right after block P12
</addition>
<conflict at="P5">한 문장으로 쓴 차이점</conflict>
1. Additions
  1-1. An addition is one or more complete paragraphs, list items, tables or sections. Choose the block it fits best after, within the section on the same topic.
  1-2. For a topic that Content 1 has no section for, begin the addition with a heading (== ... == or === ... ===). Do not write a heading that Content 1 already has: name a block of that section instead.
  1-3. Add only facts that are in Content 2 and missing in Content 1. Do not repeat facts that Content 1 has in other words, and never add anything that is in neither.
  1-4. Use the names, terms and writing style of Content 1.
  1-5. Do not output infoboxes, navigation boxes, hatnotes, categories, sort keys, short descriptions, or lists of footnotes such as {{각주}}.
  1-6. The rule on footnote markers holds only for the text you add: copy the markers of that text, and leave out all the others.
2. Conflicts
  2-1. Where the two articles contradict each other (numbers, dates, names), do not add the statement of Content 2. Report it with <conflict>, in Korean, naming both statements.
3. If there is nothing to add, answer with <nothing/>.
</OUTPUT FORMAT>

<Content 1>
${page}
</Content 1>

<Content 2>
${prompt}
</Content 2>`;
}

module.exports = { supplementPrompt };
