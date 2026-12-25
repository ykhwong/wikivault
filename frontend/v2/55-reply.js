// [답변] after the comments of discussion pages (위키백과:사랑방, 질문방, talk pages…),
// as on the wiki, where DiscussionTools draws it and runs its reply tool.
//   WV.replies     draws the buttons in a rendered page (52-wiki-html.js). action=parse
//                  only marks their places: <span class="…-replylink-buttons"
//                  data-mw-thread-id="c-…"><mw:dt-replybuttonscontent>…
//   WV.ReplyBox    one page tab's reply box, under the comment it answers
//   WV.ReplyFrame  the box itself: the wiki's own reply tool in a frame
//
// The tool cannot run in this page: it takes the page's name and revision from the
// document it is in, and rewrites that document's address after posting. So the page is
// loaded in a frame, its [답변] is clicked there, and all but the tool is hidden. Posting,
// signing, indenting, edit conflicts, CAPTCHAs and drafts are the wiki's, including
// comments transcluded from another page (사랑방's weekly pages).
// Other wikis are another origin: there the button opens the comment on the wiki.

WV.replies = {
	BUTTONS: '.ext-discussiontools-init-replylink-buttons[data-mw-thread-id]',

	/** 환경 설정 → 편집 → 토론 문서: is replying switched on (it is by default)? */
	enabled() {
		return !!Number(mw.user.options.get('discussiontools-replytool'));
	},

	/** The element with data-<name>="id" in root, or null (comment IDs hold any character) */
	find(root, attribute, id) {
		return root.querySelector('[' + attribute + '="' + CSS.escape(id) + '"]');
	},

	/**
	 * Draws the buttons of a rendered page. wrap: its .wv2-wiki-html (the class makes the
	 * wiki's own styles show them, except in archived discussions);
	 * onReply(id): a button of a kowiki page was used
	 */
	attach(wrap, wiki, title, onReply) {
		if (!this.enabled()) return;
		const sets = wrap.querySelectorAll(this.BUTTONS);
		if (!sets.length) return;
		wrap.classList.add('ext-discussiontools-replytool-enabled');
		const home = WV.wiki.isHome(wiki);
		sets.forEach((set) => {
			const id = set.dataset.mwThreadId;
			const reply = () => {
				if (home) onReply(id);
				else WV.openExternal(this.commentUrl(wiki, title, id));
			};
			const link = WV.h('a', {
				class: 'ext-discussiontools-init-replylink-reply',
				role: 'button',
				tabindex: '0',
				title: home ? null : '위키백과에서 답변하기 (새 브라우저 탭)',
				onclick: (e) => {
					if (e.button !== 0) return;
					e.preventDefault();
					reply();
				},
				onkeydown: (e) => {
					if (e.key !== 'Enter' && e.key !== ' ') return;
					e.preventDefault();
					reply();
				}
			}, '답변');
			const place = set.querySelector('mw\\:dt-replybuttonscontent');
			if (place) place.replaceWith(link);
			else set.prepend(link);
		});
	},

	commentUrl(wiki, title, id) {
		return WV.wikiUrl(wiki, title) + '#' + encodeURIComponent(id);
	},

	/** IDs of the direct replies to a comment (the marks of its ⋯ menu list them) */
	repliesTo(root, id) {
		const set = root.querySelector(this.BUTTONS + '[data-mw-thread-id="' + CSS.escape(id) + '"]');
		const mark = set && set.querySelector('mw\\:dt-ellipsisbutton[data]');
		try {
			return JSON.parse(mark.getAttribute('data')).threadItem.replies || [];
		} catch (e) {
			return []; // no mark, or another form of it
		}
	},

	/**
	 * Puts el where the reply to a comment will appear: after its last reply (and
	 * that one's own replies, nested in the same list item), else right under it.
	 * @returns {boolean} false: the comment is not in root
	 */
	place(root, id, el) {
		const last = this.repliesTo(root, id).pop();
		const lastEnd = last && this.find(root, 'data-mw-comment-end', last);
		const item = lastEnd && lastEnd.closest('li, dd');
		if (item && root.contains(item)) {
			// A <dd> has the indent of the replies itself, for <li> it is the list's
			el.classList.toggle('wv2-reply-nested', item.matches('dd'));
			item.after(el);
			return true;
		}
		let end = lastEnd || this.find(root, 'data-mw-comment-end', id);
		if (!end) return false;
		el.classList.toggle('wv2-reply-nested', !lastEnd);
		const block = end.closest('p, li, dd, td, th, blockquote, div');
		if (block.matches('p')) {
			block.after(el);
			return true;
		}
		// Not inside a <small> or the like around the end of the comment
		while (end.parentElement !== block) end = end.parentElement;
		end.after(el);
		return true;
	}
};

/**
 * The reply tool of the wiki in a frame.
 * options: title, commentId, onDirty(modified),
 *   onReady()             the tool is there
 *   onOther(id)           the wiki opened the draft of a reply to another comment instead
 *   onDone(saved, newId)  posted (newId: the new comment, if known) or cancelled; once
 *   onFailed(message)     no tool came up; once
 */
WV.ReplyFrame = class extends WV.FrameEditor {
	constructor(container, options) {
		super(container, options);
		this.iframe.title = '답변 쓰기';
		this.commentId = options.commentId;
		this.ready = false;     // the tool has been seen
		this.finished = false;
		this.height = 0;
	}

	url() {
		return mw.util.getUrl(this.options.title, { useskin: 'vector-2022' });
	}

	open() {
		this.status.replaceChildren(WV.loading.bar('답변 도구를 불러오는 중…'));
		this.missingTimer = setTimeout(() => this.fail('답변 도구가 열리지 않았습니다.'), 30000);
		WV.backGuard.loadFrame(this.iframe, this.url());
	}

	onLoad() {
		let doc = null;
		try {
			doc = this.iframe.contentDocument;
		} catch (e) { /* another site */ }
		// The wiki did not let the page be framed. (Once the tool was there, it is on its
		// way through the login site: the first post without an account makes a temporary one.)
		if (!doc) {
			if (!this.ready) this.fail('위키백과가 이 문서를 다른 화면 안에 표시하지 못하게 막고 있습니다.');
			return;
		}
		super.onLoad();
	}

	// Only the tool is shown, at the top of the frame, whatever it is nested in
	injectStyles(doc) {
		super.injectStyles(doc);
		const style = doc.createElement('style');
		style.textContent = `
			html { overflow: hidden !important; scroll-behavior: auto !important; }
			.mw-page-container { visibility: hidden !important; }
			#p-dock-bottom, #scrollUpButton { display: none !important; }
			.wv2-reply-path { display: block !important; transform: none !important; filter: none !important; opacity: 1 !important; }
			.wv2-reply-tool {
				position: fixed !important; top: 0; left: 0; right: 0; z-index: 1;
				margin: 0 !important; padding: 4px 1px !important; border: 0 !important;
				list-style: none; visibility: visible !important;
			}
			.wv2-reply-tool::before, .wv2-reply-tool::marker { content: none !important; }
			.wv2-reply-tool .ext-discussiontools-ui-replyWidget { margin: 0 !important; }
		`;
		(doc.head || doc.documentElement).appendChild(style);
	}

	// Called for every page the frame loads
	waitForTarget(win) {
		const again = this.ready;
		clearInterval(this.pollTimer);
		if (!again) this.status.hidden = false;
		let clicked = false;
		let missed = 0;
		let waited = 0;
		this.pollTimer = setInterval(() => {
			if (!this.iframe.isConnected) {
				clearInterval(this.pollTimer);
				return;
			}
			const doc = win.document;
			if (!doc.documentElement.classList.contains('ext-discussiontools-init-ready')) return;
			// Loaded again after the tool was there: posted, with a temporary account made
			if (again) {
				this.finish(true);
				return;
			}
			if (doc.body.classList.contains('ext-discussiontools-init-replylink-open')) {
				missed = 0;
				this.follow(win, doc);
				return;
			}
			if (!clicked) {
				// One tick after the tool's start: it may open a draft by itself
				clicked = waited++ > 0;
				if (clicked) this.clickReply(doc);
				return;
			}
			// Gone. Its error message (no right to edit…) is read first
			if (this.dialog(doc)) {
				this.show();
				this.resize(doc);
				return;
			}
			// Posted: repliedTo is set until the page is up to date, which the postEdit hook
			// tells. newCommentIds: it shows others' new comments, then comes back
			const state = (win.mw.dt && win.mw.dt.initState) || {};
			if ((state.repliedTo || state.newCommentIds) && missed < 80) {
				missed++;
				return;
			}
			if (state.repliedTo) this.finish(true);
			else if (++missed > 4) this.finish(false);
		}, 250);
		if (!again) this.watchSaved(win);
	}

	/** postEdit: fired by the tool once its page shows the new comment */
	watchSaved(win) {
		const timer = setInterval(() => {
			if (!this.iframe.isConnected || this.finished) {
				clearInterval(timer);
				return;
			}
			if (!win.mw || !win.mw.hook) return;
			clearInterval(timer);
			win.mw.hook('postEdit').add(() => {
				// Also fired when a page loads right after an edit made elsewhere
				if (this.ready) this.finish(true);
			});
		}, 50);
	}

	clickReply(doc) {
		const set = WV.replies.find(doc, 'data-mw-thread-id', this.commentId);
		const buttons = set && (set.matches(WV.replies.BUTTONS) ? set
			: doc.querySelector(WV.replies.BUTTONS + '[data-mw-thread-id="' + CSS.escape(this.commentId) + '"]'));
		// A link, or on talk pages (with the wiki's "visual enhancements") a button
		const link = buttons && buttons.querySelector('.ext-discussiontools-init-replylink-reply, .ext-discussiontools-init-replybutton a');
		if (link) link.click();
		else this.fail('이 댓글을 문서의 최신 판에서 찾지 못했습니다. 문서가 바뀌었을 수 있습니다.');
	}

	/** The tool is open: shows it alone, and keeps its height and "unsaved" state */
	follow(win, doc) {
		const widget = doc.querySelector('.ext-discussiontools-ui-replyWidget');
		if (!widget) return; // still loading
		if (!this.ready) {
			const active = doc.querySelector('.ext-discussiontools-init-replylink-active[data-mw-thread-id]');
			if (!active) {
				this.fail('이 문서에 쓰다 만 새 주제가 있어 답변 도구를 열 수 없습니다. 그 새 주제를 먼저 게시하거나 취소해 주세요.');
				return;
			}
			if (active.dataset.mwThreadId !== this.commentId) {
				this.finished = true;
				this.options.onOther(active.dataset.mwThreadId);
				return;
			}
		}
		// Again after a switch between visual and source, or new comments shown
		const item = widget.parentElement;
		if (!item.classList.contains('wv2-reply-tool')) {
			item.classList.add('wv2-reply-tool');
			for (let el = item.parentElement; el && el !== doc.body; el = el.parentElement) {
				// e.g. a collapsed box, which would hide the tool as well
				if (win.getComputedStyle(el).display === 'none') el.classList.add('wv2-reply-path');
			}
			if (this.sizes) this.sizes.disconnect();
			this.sizes = new win.ResizeObserver(() => this.resize(doc));
			this.sizes.observe(item);
		}
		this.resize(doc);
		this.setModified(this.hasText(win));
		if (!this.ready) {
			this.ready = true;
			this.show();
			this.focus();
			this.options.onReady();
		}
	}

	/** The cursor in the tool's text box (it puts it there itself, but may do so while still hidden) */
	focus() {
		super.focus();
		try {
			const win = this.iframe.contentWindow;
			const box = this.textBox(win.document);
			const surface = this.toolSurface(win);
			if (box) box.focus();
			else if (surface) surface.getView().focus();
		} catch (e) { /* not loaded */ }
	}

	/** Plain text box, where the tool runs without VisualEditor */
	textBox(doc) {
		return doc.querySelector('.ext-discussiontools-ui-replyWidget-bodyWrapper textarea:not(.ve-dummyTextbox)');
	}

	/** VisualEditor's surface in the tool (visual or source), or null */
	toolSurface(win) {
		const target = win.ve && win.ve.init && win.ve.init.target;
		return (target && target.getSurface && target.getSurface()) || null;
	}

	show() {
		clearTimeout(this.missingTimer);
		this.status.hidden = true;
		this.container.classList.add('wv2-reply-ready');
	}

	dialog(doc) {
		return [...doc.querySelectorAll('.oo-ui-windowManager .oo-ui-window')].some((el) => el.getClientRects().length > 0);
	}

	/** As high as the tool, with room for its open menus and dialogs */
	resize(doc) {
		if (!this.container.getClientRects().length) return; // the tab is in the background
		const item = doc.querySelector('.wv2-reply-tool');
		let height = item ? item.offsetHeight + 2 : 0;
		doc.querySelectorAll('.oo-ui-popupWidget-popup, .oo-ui-menuSelectWidget, .oo-ui-popupToolGroup-active-tools, .oo-ui-popupToolGroup-tools').forEach((el) => {
			const rect = el.getBoundingClientRect();
			if (rect.height) height = Math.max(height, rect.top + Math.max(rect.height, el.scrollHeight) + 16);
		});
		if (this.dialog(doc)) height = Math.max(height, 420);
		height = Math.ceil(height);
		if (!height || height === this.height) return;
		this.height = height;
		this.iframe.style.height = height + 'px';
	}

	hasText(win) {
		const box = this.textBox(win.document);
		if (box && box.value.trim()) return true;
		const surface = this.toolSurface(win);
		return !!(surface && surface.getModel().getDocument().data.hasContent());
	}

	onFrameClick(e, doc) {
		// Buttons of the tool, and the reply link clicked by clickReply() (href="")
		const a = e.target.closest && e.target.closest('a[href]');
		if (a && (!a.getAttribute('href') || a.getAttribute('role') === 'button' || a.closest('.ve-ce-surface'))) return;
		super.onFrameClick(e, doc);
	}

	finish(saved) {
		if (this.finished) return;
		this.finished = true;
		let newId = null;
		if (saved) {
			try {
				// The new comment is the last reply, as the tool itself takes it
				const replies = this.iframe.contentWindow.mw.dt.pageThreads.threadItemsById[this.commentId].replies;
				newId = replies[replies.length - 1].id;
			} catch (e) { /* not known: the comment replied to is shown */ }
		}
		// The wiki's script that led here is still running in the frame
		setTimeout(() => this.options.onDone(saved, newId), 0);
	}

	fail(message) {
		if (this.finished || this.ready) return;
		this.finished = true;
		this.options.onFailed(message);
	}

	destroy() {
		this.finished = true;
		clearTimeout(this.missingTimer);
		if (this.sizes) this.sizes.disconnect();
		super.destroy();
	}
};

/** The reply box of a page tab (WV.WikiPageView); one at a time, as on the wiki */
WV.ReplyBox = class {
	constructor(view) {
		this.view = view;
		this.id = null;       // the comment being answered
		this.host = null;
		this.frame = null;
		this.modified = false;
	}

	root() {
		return this.view.readEl.querySelector('.wv2-wiki-html');
	}

	/** Opens the box under a comment, or goes to the one already open */
	open(id) {
		if (this.host && this.host.isConnected) {
			this.host.scrollIntoView({ block: 'nearest' });
			if (this.frame) {
				this.frame.focus();
				return;
			}
		}
		this.close();
		const root = this.root();
		const host = WV.h('div', { class: 'wv2-reply' });
		if (!root || !WV.replies.place(root, id, host)) {
			WV.notify('답변할 댓글을 찾지 못했습니다. 문서가 바뀌었을 수 있습니다.', { type: 'error' });
			return;
		}
		this.id = id;
		this.host = host;
		root.classList.add('ext-discussiontools-init-replylink-open');
		const buttons = root.querySelector(WV.replies.BUTTONS + '[data-mw-thread-id="' + CSS.escape(id) + '"]');
		if (buttons) buttons.classList.add('ext-discussiontools-init-replylink-active');
		this.frame = new WV.ReplyFrame(host, {
			title: this.view.doc.title,
			commentId: id,
			onDirty: (modified) => this.setModified(modified),
			onReady: () => host.scrollIntoView({ block: 'nearest' }),
			onOther: (other) => this.openOther(other),
			onDone: (saved, newId) => this.done(host, saved, newId),
			onFailed: (message) => this.failed(message)
		});
		this.frame.open();
		host.scrollIntoView({ block: 'nearest' });
	}

	/** The wiki keeps the draft of a reply left unfinished, and opens that one first */
	openOther(id) {
		this.close();
		WV.notify('쓰다 만 답변이 있어 그 답변을 먼저 엽니다.');
		this.open(id);
	}

	/** No reply tool: the reply can still be written in the source, in this tab */
	failed(message) {
		const host = this.host;
		this.frame.destroy();
		this.frame = null;
		this.unmark();
		const edit = this.sourceEdit();
		host.replaceChildren(WV.h('div', { class: 'wv2-reply-message' },
			WV.h('span', null, message + ' ',
				edit ? WV.h('button', {
					type: 'button',
					class: 'wv2-link-button',
					title: edit.title,
					onclick: () => {
						this.close();
						edit.run();
					}
				}, edit.label) : null),
			WV.h('button', { type: 'button', class: 'wv2-icon-button', title: '닫기', onclick: () => this.close() }, WV.icon('close'))));
	}

	/**
	 * How to edit the text the comment is in: as the ✎ of its section does (the last one
	 * before it; for 사랑방's weekly pages that opens the page the section is on), else the
	 * whole page. null: the page may not be edited.
	 */
	sourceEdit() {
		const root = this.root();
		// Not in the page any more (it is being drawn again): no telling which section
		const icons = root && root.contains(this.host) ? [...root.querySelectorAll('.wv2-section-icon-edit')] : [];
		const icon = icons
			.filter((el) => el.compareDocumentPosition(this.host) & Node.DOCUMENT_POSITION_FOLLOWING).pop();
		if (icon) return { label: '이 섹션 편집', title: '이 댓글이 있는 섹션을 편집 모드로 엽니다', run: () => icon.click() };
		if (!this.view.canEdit()) return null;
		return { label: '원본 편집', title: '이 문서를 원본 편집 모드로 엽니다', run: () => this.view.setMode('source') };
	}

	done(host, saved, newId) {
		if (this.host !== host) return;
		const id = this.id;
		this.close();
		if (!saved) return;
		WV.notify(this.view.doc.title + ' 문서에 답변을 게시했습니다.');
		this.view.showReply(newId || id);
	}

	setModified(modified) {
		this.modified = modified;
		this.view.updateDirty();
	}

	/** The page's text was drawn again (its source was edited): the box too, with its draft */
	restore() {
		if (!this.host || this.host.isConnected) return;
		const id = this.id;
		const wasOpen = !!this.frame;
		this.close();
		if (wasOpen) this.open(id);
	}

	unmark() {
		const root = this.root();
		if (!root) return;
		root.classList.remove('ext-discussiontools-init-replylink-open');
		root.querySelectorAll('.ext-discussiontools-init-replylink-active')
			.forEach((el) => el.classList.remove('ext-discussiontools-init-replylink-active'));
	}

	close() {
		if (this.frame) this.frame.destroy();
		if (this.host) this.host.remove();
		this.unmark();
		this.id = this.host = this.frame = null;
		if (this.modified) this.setModified(false);
	}

	/** The tab was closed: an unfinished reply was given up (tabs.close asked first) */
	dispose() {
		const draft = this.modified ? 'mw-ext-DiscussionTools-reply/' + this.id : null;
		if (this.frame) this.frame.destroy();
		this.frame = null;
		if (draft) mw.storage.remove(draft); // the wiki's own draft, else it would open again
	}
};
