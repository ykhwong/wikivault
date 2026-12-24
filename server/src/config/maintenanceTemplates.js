// Maintenance templates taken out of a page before it is translated
// (services/maintenanceTemplateService.js).
//
// Names are English Wikipedia's. Redirects ({{Cn}}, {{Refimprove}}) and other languages'
// templates ({{Refnec}} on frwiki, {{要出典}} on jawiki) are found through the API, so they do
// NOT belong here: add one name per template. A template of another Wikipedia needs an entry
// in WIKIS only when it has no interlanguage link to an English one listed here.
//
// Never list templates that show article content or that the translation keeps, e.g. Main,
// See also, Further, Broader, As of, Interlanguage link, citation templates.

module.exports = {
  // Removed with everything in them
  REMOVE: [
    // Message boxes: several issues, cleanup, style
    'Multiple issues', 'Cleanup', 'Cleanup bare URLs', 'Cleanup biography', 'Cleanup book',
    'Cleanup colors', 'Cleanup Congress bio', 'Cleanup film', 'Cleanup gallery',
    'Cleanup gallery anatomy', 'Cleanup higher education', 'Cleanup HTML', 'Cleanup ICHD',
    'Cleanup image', 'Cleanup image accessibility', 'Cleanup image captions', 'Cleanup images',
    'Cleanup infobox', 'Cleanup lang', 'Cleanup list', 'Cleanup merge', 'Cleanup MOS',
    'Cleanup press release', 'Cleanup press release section', 'Cleanup red links',
    'Cleanup reorganize', 'Cleanup rewrite', 'Cleanup road junction list', 'Cleanup school',
    'Cleanup section', 'Cleanup split', 'Cleanup taxobox', 'Cleanup taxon', 'Cleanup tense',
    'Cleanup translation', 'Cleanup translation section', 'Cleanup weighted',
    'Abbreviations', 'Accessibility dispute', 'All plot', 'Anachronism', 'Buzzword',
    'Close paraphrasing', 'Comics in-universe', 'Confusing', 'Confusing section', 'Context',
    'Copy edit', 'Copy edit section', 'Criticism section', 'Dead end', 'Debate',
    'Dictionary definition', 'Directory', 'Disambiguation cleanup', 'Duplicated lead section',
    'Duplication', 'Essay-like', 'Excessive examples', 'Expert needed', 'External links',
    'Fan POV', 'Fiction', 'Fiction trivia', 'Further reading cleanup', 'Game guide', 'How-to',
    'How-to section', 'Importance section', 'Improve caption', 'Improve categories',
    'Improve images', 'Improve plot', 'In popular culture', 'In-universe', 'Lead missing',
    'Lead rewrite', 'Lead too long', 'Lead too short', 'Link spam', 'List to table', 'Localist',
    'Long plot', 'Needs table', 'No plot', 'Not English', 'Obituary', 'Off topic',
    'One other topic', 'Organize section', 'Orphan', 'Over-quotation', 'Overlinked',
    'Overly detailed', 'Peacock', 'Pro and con list', 'Prone to spam', 'Prose', 'Recategorize',
    'Refactor', 'Resume-like', 'Rough translation', 'Section rewrite', 'Sections', 'Specific',
    'Specific section', 'Story', 'Subsections', 'Summarize', 'Summarize section',
    'Summary style', 'Summary style section', 'Summary too long', 'Technical', 'Term paper',
    'Tone', 'Too abstract', 'Too many charts', 'Too many images', 'Too many sections',
    'Too many see alsos', 'Travel guide', 'Trivia', 'Trivia section', 'Uncategorized',
    'Undue precision', 'Unfocused', 'Underlinked', 'Unsorted list', 'Very long',
    'Very long section', 'Weasel', 'Wikify',

    // Message boxes: incomplete, outdated, to be moved, merged, split or deleted
    'Article for deletion', 'Being split', 'Coord missing', 'Current', 'Dynamic list',
    'Empty section', 'Expand', 'Expand language', 'Expand section', 'For outline',
    'Image requested', 'Incomplete list', 'Merge', 'Merge from', 'Merge to',
    'Missing information', 'Requested move', 'Split', 'Split section', 'Split sections', 'Stub',
    'Update', 'Update after', 'Update section', 'Update table',

    // Message boxes: sources and verifiability
    'AI-generated', 'BLP more footnotes needed', 'BLP no footnotes', 'BLP one source',
    'BLP primary sources', 'BLP self-published', 'BLP sources', 'BLP sources section',
    'BLP unreferenced', 'BLP unreferenced section', 'Blacklisted-links', 'Citation style',
    'Citations broken', 'Cite check', 'Cite check section', 'Excessive citations',
    'Format footnotes', 'Full citations needed', 'Hoax', 'Independent sources', 'Lacking ISBN',
    'More citations needed', 'More citations needed section', 'More footnotes needed',
    'More medical citations needed', 'More science citations needed', 'Neologism',
    'No footnotes', 'No significant coverage', 'No significant coverage (sports)', 'Notability',
    'NRIS only', 'One source', 'One source section', 'Only primary sources',
    'Original research', 'Original research section', 'Page numbers improve',
    'Page numbers needed', 'Primary sources', 'Primary sources section',
    'Religious text primary', 'Self-published', 'Speculation', 'Speculation section',
    'Synthesis', 'Tertiary sources', 'Unreferenced', 'Unreferenced law',
    'Unreferenced medical section', 'Unreferenced section', 'Unreliable sources',
    'Unreliable sources section', 'Use shortened footnotes', 'User-generated', 'Verify sources',

    // Message boxes: neutrality
    'Autobiography', 'Catholic cleanup', 'Coatrack', 'COI', 'Contradict section',
    'Contradicts others', 'Disputed', 'Disputed section', 'Fringe section', 'Fringe theories',
    'Geographical imbalance', 'Globalize', 'Globalize section', 'Human-centric',
    'NPOV language', 'Paid contributions', 'Political POV', 'POV', 'POV section', 'Promotional',
    'Promotional section', 'Pseudo-biography', 'Recentism', 'Self-contradictory',
    'Too few opinions', 'Unbalanced', 'Unbalanced section', 'Undisclosed paid', 'Undue weight',
    'Undue weight section',

    // Hatnotes. Not here on purpose: Main, See also, Further, Broader
    'About', 'About other people', 'About year', 'About-distinguish', 'About-distinguish-text',
    'Distinguish', 'For', 'For timeline', 'For-multi', 'Hatnote', 'Hatnote group',
    'Other people', 'Other ships', 'Other uses', 'Other uses of', 'Redirect',
    'Redirect-distinguish', 'Redirect-distinguish-text', 'Redirect-multi', 'Redirect-several',
    'Redirect-synonym', 'Self-reference',

    // Protection
    'Protected page', 'Protected biography of a living person', 'Protected due to a dispute',
    'Protected due to sockpuppetry', 'Protected due to vandalism',
    'Protected talk page of a blocked user', 'Protected template',
    'Extended confirmed–protected', 'Move-protected', 'Move-protected due to a dispute',
    'Move-protected due to vandalism', 'Office-protected', 'Pending changes–protected',
    'Semi-protected indefinitely', 'Pp-book-cover', 'Upload-protected',

    // Page settings and decorations with no use on the Korean Wikipedia
    'Anchor', 'Audio icon', 'Cbignore', 'Compact TOC', 'Contains special characters',
    'CS1 config', 'DEFAULTSORT', 'DISPLAYTITLE', 'Featured article', 'Featured list',
    'Good article', 'Italic title', 'Portal', 'Portal bar', 'Short description', 'TOC limit',
    'Use dmy dates', 'Use list-defined references', 'Use mdy dates', 'Wikinews', 'Wiktionary',
    'Wiktionary inline',

    // Not meant for articles
    'Clean start', 'Clean-up categories progress', 'Clean-up type category', 'Cleaning tools',
    'Cleanup AfD', 'Cleanup Button', 'Cleanup TLS', 'Crude TemplateData', 'Maintenance category',
    'Uploaded from Commons'
  ],

  // Families of templates, tested against the name on English Wikipedia
  REMOVE_PATTERNS: [
    /^Use .+[ -](?:English|spelling)$/,   // Use Kenyan English, Use Oxford spelling
    /^Expand [A-Z]/                       // Expand French
  ],

  // Tested against the name on the source Wikipedia, whichever it is
  LOCAL_PATTERNS: [
    /-(?:sub)?stub$/i                  // US-bio-stub, Tv-stub (jawiki), Film-stub (ruwiki)
  ],

  // Tags in a sentence. Many of them wrap the text they are about
  // ({{clarify span|text}}, {{Référence nécessaire|texte}}): that text stays.
  INLINE: [
    // Sources
    'Additional citation needed', 'Attribution needed', 'Better source needed',
    'Broken footnote', 'Check quotation', 'Chronology citation needed', 'Circular reference',
    'Circular reporting', 'Citation needed', 'Citation needed in table',
    'Citation needed paragraph', 'Citation needed span', 'COI source', 'Deep link needed',
    'Deprecated inline', 'Excessive citations inline', 'Failed verification',
    'Failed verification span', 'Full citation needed', 'Genref', 'Incomplete short citation',
    'Independent source inline', 'Irrelevant citation', 'ISBN missing', 'Marketing material',
    'Medical citation needed', 'Medical citation needed span', 'Missing long citation',
    'Needs independent confirmation', 'Not in body', 'Not verified in body',
    'Not verified in body span', 'Obsolete source', 'Original research inline',
    'Original research span', 'Page needed', 'Page range too broad', 'Pages needed',
    'Predatory publisher', 'Primary source inline', 'Promotional source',
    'Quote without source', 'Religious text inline', 'Request quotation',
    'Request quotation span', 'Self-published inline', 'Self-published source',
    'Synthesis inline', 'Synthesis span', 'Tertiary source inline', 'Title missing',
    'Unreliable fringe source', 'Unreliable medical source', 'Unreliable scientific source',
    'Unreliable source?', 'User-generated inline', 'User-generated source', 'Verify quote',
    'Verify source', 'Volume needed', 'Year needed',

    // Links
    'Bare URL AV media', 'Bare URL DOC', 'Bare URL image', 'Bare URL inline', 'Bare URL non-HTML',
    'Bare URL PDF', 'Bare URL plain text', 'Bare URL spreadsheet', 'Broken anchor',
    'Copyvio link', 'Dead link', 'Dead YouTube link', 'Deprecated archive',
    'Disambiguation needed', 'External links inline', 'New archival link needed',
    'Registration required', 'Subscription required', 'Unfit', 'Usurped',

    // Clarity and style
    'AI-generated inline', 'AI-generated source?', 'AI-generated span', 'AI-retrieved source',
    'Ambiguous', 'Anachronism inline', 'Buzzword inline', 'Circular definition', 'Clarify',
    'Clarify span', 'Clarify timeframe', 'Cleanup inline', 'Close paraphrasing inline',
    'Colloquialism', 'Context inline', 'Contradictory inline', 'Copy edit inline',
    'Copy edit span', 'Data missing', 'Definition', 'Definition needed', 'Definition span', 'Duplication span',
    'Example needed', 'Example needed span', 'Expand acronym', 'Explain',
    'Incomprehensible inline', 'Incomprehensible span', 'Inconsistent', 'More detail needed',
    'Neologism inline', 'Non sequitur', 'Nonspecific', 'Not English inline', 'Over-explained',
    'Overly detailed inline', 'Pronunciation needed', 'Quantify', 'Specify', 'Technical inline',
    'Time needed', 'Tone inline', 'Tone span', 'Vague', 'Verify spelling',

    // Neutrality and accuracy
    'Contentious label inline', 'Disputed inline', 'Dubious', 'Dubious span', 'Editorializing',
    'Fact or opinion', 'Globalize inline', 'Importance example', 'Importance inline', 'Opinion',
    'Peacock inline', 'POV statement', 'Relevance inline', 'Speculation inline',
    'Unbalanced opinion', 'Undue weight inline', 'Weasel inline',

    // Outdated
    'As of?', 'Current event inline', 'Outdated statistic', 'Update inline', 'Update span',

    // Questions
    'According to whom', 'Among whom', 'By how much', 'By what', 'By whom', 'Compared to?',
    'For whom', 'From where', 'From whom', 'How', 'How often', 'Like whom', 'Of what', 'To whom',
    'Until when', 'When', 'Where', 'Which', 'Who', 'Who else', 'Whose', 'Whose quote', 'Why',
    'With whom'
  ],

  // Templates of other Wikipedias with no interlanguage link to one of the above, by the
  // first label of the wiki's host. Names after redirects, without the namespace.
  WIKIS: {
    de: {
      REMOVE: ['Redundanztext', 'Löschantragstext'],
      PATTERNS: [/^QS-/]
    },
    fr: {
      REMOVE: [
        'À sourcer', 'Section à délister', 'Section à illustrer', 'Section à internationaliser',
        'Section à recycler', 'Section sans source', 'Section sources secondaires',
        'Sources centrées', 'Voir internationalisation'
      ],
      INLINE: [
        'À prouver', 'Incompréhensible', 'Laquelle', 'Lesquelles', 'Lesquels', 'Passage évasif',
        'Précision nécessaire', 'Référence incomplète', 'Référence souhaitée',
        'Source secondaire souhaitée', 'Style à revoir'
      ]
    },
    ja: {
      REMOVE: [
        'Otheruses2', 'Otheruseslist', 'Redirect4', 'Redirect5', 'Redirectlist', 'WikipediaPage',
        '別人', '年譜のみの経歴', '画像募集中', '独自研究?', '百科事典的でない'
      ],
      INLINE: ['いつ範囲', '信頼性要検証範囲', '要検証範囲', '要校閲範囲', '要説明範囲', '誰範囲2']
    },
    ru: {
      REMOVE: ['Falseredirect', 'Redirect-multi']
    },
    zh: {
      REMOVE: ['About list', 'Distinguish2', 'Redirect2', 'Redirect4'],
      PATTERNS: [/小作品$/]
    }
  }
};
