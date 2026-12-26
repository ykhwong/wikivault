// The bar over a kowiki page when something was finished there, or is about to be:
//
//   offer(view, lead)  An article got something new: a translation was moved to it (일반 문서로
//                      게시, 73-publish.js), or additions (59-supplement.js) or footnotes of
//                      출처 찾기 (59-cite.js) were saved in it (originSaved, 55-wiki-page.js).
//                      Offers one thing to do next, at random a page to translate or a
//                      sentence without a source (59-suggestions.js), however the user came to
//                      the page. Ordinary edits and moves offer nothing.
//   guide(view)        A new translation was saved for review (58-untitled.js). No other page is
//                      offered yet, or drafts would pile up: the bar says how it becomes an article.
//
// A bar, not a dialog: the user wants to see the page just saved. Closed, it is gone until the
// next time; when there is nothing to offer, it does not come at all.

WV.nextCard = {
	/** What can be offered, in random order: not what the user has no AI calls left for today */
	kinds(random = Math.random) {
		return WV.welcomeCards.shuffle([
			!WV.translateQuota.unavailable(WV.translateQuota.current) && 'translate',
			!WV.citeQuota.unavailable(WV.citeQuota.current) && 'cite'
		].filter(Boolean), random);
	},

	/** @returns {Promise<{ kind: string, found: Object }|null>} */
	async pick() {
		for (const kind of this.kinds()) {
			try {
				const found = await (kind === 'translate' ? WV.suggestions.nextTranslate() : WV.suggestions.nextCite());
				if (found) return { kind, found };
			} catch (e) {
				console.warn('WikiVault v2: nothing to offer next', kind, e);
			}
		}
		return null;
	},

	/** @param {Object} view the page's tab (WV.WikiPageView); lead: what was done, a sentence */
	async offer(view, lead) {
		const card = await this.pick();
		if (card) this.show(view, lead, card);
	},

	/** offer() in the tab of a page; without a tab there is nobody to offer it to */
	offerAt(uri, lead) {
		const tab = WV.tabs.findByUri(uri);
		return tab && tab.view.nextNote ? this.offer(tab.view, lead) : null;
	},

	show(view, lead, { kind, found }) {
		const translate = kind === 'translate';
		const text = translate
			? [WV.h('b', { lang: 'en' }, found.title), found.ko || found.en ? ' · ' + (found.ko || found.en) : '',
				found.ko && found.machine ? WV.h('span', { class: 'wv2-next-small' }, ' (기계 번역)') : '']
			: ['“' + found.sentence + '” ', WV.h('span', { class: 'wv2-next-small' }, '(' + found.title + ')')];
		const start = WV.h('button', {
			type: 'button',
			class: 'wv2-button wv2-card-start',
			onclick: () => {
				this.hide(view);
				if (translate) WV.suggestions.startTranslate(found.title, start);
				else WV.suggestions.startCite(found.title, start);
			}
		}, translate ? '한국어로 옮겨 보기' : '출처 찾아보기');
		const other = WV.h('button', {
			type: 'button',
			class: 'wv2-button',
			onclick: async () => {
				other.disabled = true;
				const next = await this.pick();
				// Closed, or something else was finished in the meantime
				if (!other.isConnected || view.nextNote.hidden) return;
				if (next) this.show(view, lead, next);
				else other.disabled = false;
			}
		}, '다른 제안');
		this.fill(view, [
			translate && found.thumb ? WV.h('img', { class: 'wv2-next-picture', src: found.thumb, alt: '' }) : '',
			WV.h('span', null,
				WV.h('div', null, lead + (translate ? ' 이번에는 이 문서를 한국어로 옮겨 볼까요?' : ' 이번에는 이 문장의 출처를 찾아볼까요?')),
				WV.h('div', { class: 'wv2-next-text' }, text)),
			start, other
		]);
	},

	/** @param {Object} view the tab of the saved translation, maybe still loading */
	guide(view) {
		view.whenLoaded(async () => {
			// Only where the 일반 문서로 게시 button is
			if (!await WV.publish.applies(view)) return;
			const canMove = !!(view.doc && view.doc.actions && view.doc.actions.move);
			this.fill(view, [WV.h('span', null, '번역을 저장했습니다. 원문과 비교하며 다듬어 주세요. ' + (canMove
				? '검토를 마친 뒤 위의 \'일반 문서로 게시\'를 누르면 누구나 찾아 읽는 문서가 됩니다.'
				: '일반 문서로 게시하는 것은 자동 인증된 사용자부터 할 수 있으니, 그때까지 여기에서 계속 다듬어 보세요.'))]);
		});
	},

	fill(view, content) {
		view.nextNote.replaceChildren(...content.filter(Boolean),
			WV.h('button', { type: 'button', class: 'wv2-icon-button', title: '닫기', 'aria-label': '닫기', onclick: () => this.hide(view) }, WV.icon('close')));
		view.nextNote.hidden = false;
	},

	hide(view) {
		view.nextNote.hidden = true;
	}
};
