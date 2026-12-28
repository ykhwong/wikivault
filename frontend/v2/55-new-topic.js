// New topic tab: "새 주제" links of kowiki (action=edit&section=new), such as the
// 새로운 주제 button of 위키백과:사랑방, open here instead of a browser tab.
// URI: wv://newtopic/kowiki/<encodeURIComponent(title)>[?preload=…&preloadtitle=…]
//
// action=edit cannot be framed, veaction=editsource&section=new can. What the wiki
// then opens depends on the user's preferences:
//   - DiscussionTools' new topic tool (subject + text, signs by itself), under the page
//   - without it, the 2017 wikitext editor with a subject line
// Posting is done by the wiki in the frame, as in 54-frame-editor.js. Once posted or
// cancelled, the page's own tab takes this one's place.

WV.newTopic = {
	/** Query parameters of a new topic link that the editors understand */
	PARAMS: ['preload', 'preloadparams[]', 'preloadtitle', 'editintro', 'summary', 'dtpreload'],

	/**
	 * The tab URI of a new topic link, or null: not such a link, or one with parameters
	 * the framed editors would ignore (nosummary…), which is left to the browser.
	 * query: URLSearchParams of the link, without title
	 */
	fromQuery(wiki, title, query) {
		if (!WV.wiki.isHome(wiki) || !title || WV.isSpecialTitle(title)) return null;
		if (query.get('section') !== 'new') return null;
		if (query.get('action') !== 'edit' && query.get('veaction') !== 'editsource') return null;
		const kept = new URLSearchParams();
		for (const [key, value] of query) {
			if (this.PARAMS.includes(key)) kept.append(key, value);
			else if (!['action', 'veaction', 'section'].includes(key)) return null;
		}
		const s = kept.toString();
		return WV.uri.internal('newtopic/' + wiki + '/' + encodeURIComponent(title.replace(/_/g, ' ')) + (s ? '?' + s : ''));
	},

	/** wv://newtopic/… (its name) -> { wiki, title, query: URLSearchParams }, or null */
	parse(name) {
		const match = /^newtopic\/([^/]+)\/([^?]+)(?:\?(.*))?$/s.exec(name || '');
		if (!match) return null;
		try {
			return { wiki: match[1], title: decodeURIComponent(match[2]), query: new URLSearchParams(match[3] || '') };
		} catch (e) {
			return null; // malformed (a URL hash changed by hand)
		}
	},

	/** index.php address; params: the ones that choose the editor */
	url(topic, params) {
		const q = new URLSearchParams({ title: topic.title, ...params, section: 'new' });
		topic.query.forEach((value, key) => q.append(key, value));
		return 'https://' + WV.wiki.host(topic.wiki) + '/w/index.php?' + q.toString();
	}
};

/**
 * The frame of a new topic. options: topic, onDirty, onDone(saved, subject) (called once),
 * onMissing() (no editor came up: no right to edit, or the page may not be framed)
 */
WV.NewTopicFrame = class extends WV.FrameEditor {
	constructor(container, options) {
		super(container, {
			title: options.topic.title,
			onDirty: options.onDirty,
			onSaved: () => this.finish(true),
			onClosed: () => this.finish(false)
		});
		this.topic = options.topic;
		this.onDone = options.onDone;
		this.subject = '';
		this.loads = 0;
		this.finished = false;
		this.onMissing = options.onMissing;
	}

	open(mode) {
		super.open(mode);
		this.missingTimer = setTimeout(() => this.onMissing(), 30000);
	}

	url() {
		return WV.newTopic.url(this.topic, { veaction: 'editsource', ...WV.CONST.FRAME_PARAMS });
	}

	waitForTarget(win) {
		// Loaded again: the wiki does that after the first post on a page that did not exist
		// yet, or when posting made a temporary account (links never navigate the frame)
		if (this.loads++ && new URL(win.location.href).searchParams.get('section') !== 'new') {
			this.finish(true);
			return;
		}
		super.waitForTarget(win); // the 2017 wikitext editor
		this.watchTool(win);
	}

	/** Follows DiscussionTools' tool: it has no events for other scripts, so its elements are read */
	watchTool(win) {
		clearInterval(this.toolTimer);
		const revision = () => win.mw && win.mw.config && win.mw.config.get('wgCurRevisionId');
		let before = null; // { revision } once the tool has been seen
		let missed = 0;
		this.toolTimer = setInterval(() => {
			if (!this.iframe.isConnected) {
				clearInterval(this.toolTimer);
				return;
			}
			const surface = this.surface();
			// On its way through another site (temporary accounts): wait for the next load
			if (!this.iframe.contentDocument) return;
			const tool = this.tool();
			if (tool || surface) clearTimeout(this.missingTimer);
			if (tool) {
				if (!before) before = { revision: revision() };
				missed = 0;
				const subject = tool.querySelector('.ext-discussiontools-ui-newTopic-sectionTitle input');
				this.subject = subject ? subject.value.trim() : '';
				this.setModified(this.toolHasText(win, tool));
			} else if (before) {
				// Gone: posted (the page then has a new revision) or cancelled
				if (revision() !== before.revision) this.finish(true);
				else if (++missed > 1) this.finish(false);
			}
		}, 700);
	}

	tool() {
		return this.iframe.contentDocument.querySelector('.ext-discussiontools-ui-newTopic');
	}

	/** A subject the user typed (not the one the link came with) */
	hasSubject() {
		return !!this.subject && this.subject !== (this.topic.query.get('preloadtitle') || '').trim();
	}

	toolHasText(win, tool) {
		if (this.hasSubject()) return true;
		// Plain text box, where the tool runs without VisualEditor
		const box = tool.querySelector('.ext-discussiontools-ui-replyWidget-bodyWrapper textarea:not(.ve-dummyTextbox)');
		if (box && box.value.trim()) return true;
		const target = win.ve && win.ve.init && win.ve.init.target;
		const surface = target && target.getSurface && target.getSurface();
		return !!(surface && surface.getModel().hasBeenModified());
	}

	/** The 2017 wikitext editor: its text or its subject line */
	hasChanges(surface) {
		const widget = this.target.sectionTitle;
		this.subject = widget ? widget.getValue().trim() : '';
		return super.hasChanges(surface) || this.hasSubject();
	}

	onFrameClick(e, doc) {
		// The tool's own buttons, and reply links of the page above it (href="")
		const a = e.target.closest && e.target.closest('a[href]');
		if (a && (!a.getAttribute('href') || a.getAttribute('role') === 'button' || a.closest('.ve-ce-surface'))) return;
		super.onFrameClick(e, doc);
	}

	finish(saved) {
		if (this.finished) return;
		this.finished = true;
		clearInterval(this.toolTimer);
		clearTimeout(this.missingTimer);
		// The wiki's script that led here is still running in the frame
		setTimeout(() => {
			if (this.iframe.isConnected) this.onDone(saved, this.subject);
		}, 300);
	}

	destroy() {
		this.finished = true;
		clearInterval(this.toolTimer);
		clearTimeout(this.missingTimer);
		super.destroy();
	}
};

WV.NewTopicView = class {
	constructor(uri, topic, ctx) {
		this.uri = uri;
		this.topic = topic;
		this.ctx = ctx;
		this.pageUri = WV.uri.wiki(topic.wiki, topic.title);
		this.title = '새 주제: ' + topic.title;
		this.tooltip = this.title;
		this.breadcrumb = WV.uri.label(this.pageUri) + ' › 새 주제';
	}

	render(panel, toolbar) {
		const href = WV.newTopic.url(this.topic, { action: 'edit' });
		toolbar.append(WV.h('a', {
			class: 'wv2-tab-action',
			href,
			target: '_blank',
			rel: 'noopener',
			title: '위키백과에서 열기 (새 브라우저 탭)'
		}, WV.icon('page'), '위키백과에서 열기'));
		this.banner = WV.h('div', { class: 'wv2-page-banner', hidden: true },
			WV.h('span', null, '새 주제 편집기가 열리지 않았습니다. 편집 권한이 없는 문서일 수 있습니다. ',
				WV.h('a', { href, target: '_blank', rel: 'noopener' }, '위키백과에서 열기 ↗')));
		const host = WV.h('div', { class: 'wv2-frame-host wv2-page-surface' });
		panel.classList.add('wv2-page-panel');
		panel.append(this.banner, host);
		this.frame = new WV.NewTopicFrame(host, {
			topic: this.topic,
			onDirty: (dirty) => this.ctx.setDirty(dirty),
			onDone: (saved, subject) => this.done(saved, subject),
			onMissing: () => {
				this.banner.hidden = false;
				this.frame.status.hidden = true;
			}
		});
	}

	// Loads when first shown: tabs restored in the background cost nothing, and the
	// wiki scrolls to its tool, which needs a visible frame
	onActivate() {
		if (this.started) return;
		this.started = true;
		this.frame.open('source');
	}

	/** Ctrl+S, 파일 → 저장: the wikitext editor's save dialog; the tool has its own button */
	save() {
		if (!this.frame.showSaveDialog()) WV.notify('편집기 안의 게시 버튼을 눌러 주세요.');
		return false;
	}

	/** Posted or cancelled: the page itself in this tab's place, at the new topic */
	done(saved, subject) {
		const tab = WV.tabs.findByUri(this.uri);
		if (!tab) return;
		this.ctx.setDirty(false);
		this.persist = false;
		const open = WV.tabs.findByUri(this.pageUri);
		const opened = WV.tabs.open(this.pageUri, { activate: WV.tabs.activeId === tab.id, replace: tab.id });
		if (WV.tabs.get(tab.id)) WV.tabs.close(tab.id); // the page had a tab already
		if (!saved) return;
		WV.notify(this.topic.title + ' 문서에 새 주제를 게시했습니다.');
		if (!opened || !opened.view.showNewTopic) return;
		opened.view.showNewTopic(subject, !!open);
	}

	dispose() {
		if (this.frame) this.frame.destroy();
	}
};

WV.newTopicTabType = {
	test: (parsed) => {
		const topic = parsed && parsed.scheme === 'wv' ? WV.newTopic.parse(parsed.name) : null;
		return !!topic && WV.wiki.isHome(topic.wiki);
	},
	create: (uri, parsed, ctx) => new WV.NewTopicView(uri, WV.newTopic.parse(parsed.name), ctx)
};
