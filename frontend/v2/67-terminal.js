// Terminal (design §8): a virtual terminal in a panel under the editors, not a real
// shell. Commands are in 68-terminal-commands.js, paths in 66-term-fs.js.
//
// A terminal first asks which space to work in. Keys: Enter runs, Tab completes,
// ↑/↓ go through the history, Ctrl+C stops the running command (or clears the line),
// Ctrl+L clears the screen. Commands that change something ask in the terminal
// before they do it (y/N), and Ctrl+C at any question cancels.

WV.Terminal = class {
	constructor(id) {
		this.id = id;
		this.loc = null;          // { space, segments, path }
		this.cwds = {};           // last folder per space
		this.history = WV.storage.get(WV.CONST.STORAGE_KEYS.TERMINAL_HISTORY, []);
		this.historyIndex = this.history.length;
		this.busy = false;
		this.aborted = false;
		this.pending = null;      // { resolve } of the question being asked

		this.output = WV.h('div', { class: 'wv2-term-output', role: 'log', 'aria-live': 'polite' });
		this.promptEl = WV.h('span', { class: 'wv2-term-prompt' });
		this.input = WV.h('input', {
			type: 'text',
			class: 'wv2-term-input',
			spellcheck: 'false',
			autocomplete: 'off',
			'aria-label': '터미널 입력'
		});
		this.line = WV.h('div', { class: 'wv2-term-line' }, this.promptEl, this.input);
		this.element = WV.h('div', {
			class: 'wv2-term',
			onmouseup: () => {
				// Click anywhere focuses the input, unless text was selected (to copy it)
				if (!String(window.getSelection() || '')) this.focus();
			}
		}, this.output, this.line);
		this.input.addEventListener('keydown', (e) => this.onKey(e));
		WV.editMenu.forTerminal(this);
	}

	get title() {
		return this.id + ': ' + (this.loc ? this.loc.space : '…');
	}

	focus() {
		this.input.focus({ preventScroll: true });
	}

	// --- Output ---

	print(text, className) {
		const el = WV.h('div', { class: 'wv2-term-text' + (className ? ' ' + className : '') }, text === undefined ? '' : String(text));
		this.output.appendChild(el);
		this.scroll();
		return el;
	}

	error(text) {
		return this.print(text, 'wv2-term-error');
	}

	printNode(node) {
		this.output.appendChild(node);
		this.scroll();
		return node;
	}

	scroll() {
		this.element.scrollTop = this.element.scrollHeight;
	}

	clear() {
		this.output.replaceChildren();
	}

	// --- Input ---

	promptText() {
		return this.loc ? WV.termfs.show(this.loc) + '$ ' : '$ ';
	}

	showPrompt() {
		if (this.closed) return; // exit closed it
		this.busy = false;
		this.promptEl.textContent = this.promptText();
		this.input.value = '';
		this.line.hidden = false;
		WV.terminalPanel.refreshTabs();
		this.scroll();
		if (WV.terminalPanel.activeTerminal() === this) this.focus();
	}

	/**
	 * Asks for a line of text in the terminal.
	 * @returns {Promise<string|null>} null when cancelled with Ctrl+C
	 */
	ask(question) {
		return new Promise((resolve) => {
			this.pending = { resolve, question };
			this.promptEl.textContent = question;
			this.input.value = '';
			this.line.hidden = false;
			this.scroll();
			this.focus();
		});
	}

	/** y/n question. Enter takes the default; Ctrl+C is no. */
	async yesNo(question, defaultYes) {
		for (;;) {
			const answer = await this.ask(question + (defaultYes ? ' (Y/n) ' : ' (y/N) '));
			if (answer === null) return false;
			const a = answer.trim().toLowerCase();
			if (!a) return !!defaultYes;
			if (['y', 'yes', 'ㅛ', '예', '네'].includes(a)) return true;
			if (['n', 'no', 'ㅜ', '아니요', '아니오'].includes(a)) return false;
			this.print('y 또는 n으로 답해 주세요.');
		}
	}

	onKey(e) {
		if (e.isComposing) return;
		if (e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'c' && !this.input.value.slice(this.input.selectionStart, this.input.selectionEnd)) {
			e.preventDefault();
			this.interrupt();
			return;
		}
		if (e.ctrlKey && e.key.toLowerCase() === 'l') {
			e.preventDefault();
			this.clear();
			return;
		}
		if (e.key === 'Enter') {
			e.preventDefault();
			const value = this.input.value;
			if (this.pending) {
				const pending = this.pending;
				this.pending = null;
				this.echo(pending.question, value);
				this.line.hidden = true;
				pending.resolve(value);
			} else if (!this.busy) {
				this.run(value);
			}
			return;
		}
		if (e.key === 'Tab') {
			e.preventDefault();
			if (!this.busy || this.pending) this.complete();
			return;
		}
		if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !this.busy) {
			e.preventDefault();
			const step = e.key === 'ArrowUp' ? -1 : 1;
			this.historyIndex = Math.max(0, Math.min(this.history.length, this.historyIndex + step));
			this.input.value = this.history[this.historyIndex] || '';
			const end = this.input.value.length;
			this.input.setSelectionRange(end, end);
		}
	}

	echo(prompt, value) {
		this.printNode(WV.h('div', { class: 'wv2-term-text' }, WV.h('span', { class: 'wv2-term-prompt' }, prompt), value));
	}

	interrupt() {
		if (this.pending) {
			const pending = this.pending;
			this.pending = null;
			this.echo(pending.question, this.input.value + '^C');
			this.line.hidden = true;
			this.aborted = true;
			pending.resolve(null);
		} else if (this.busy) {
			this.aborted = true;
			this.print('^C');
		} else {
			this.echo(this.promptText(), this.input.value + '^C');
			this.input.value = '';
		}
	}

	async run(line) {
		this.echo(this.promptText(), line);
		this.input.value = '';
		if (line.trim()) {
			if (this.history[this.history.length - 1] !== line) this.history.push(line);
			if (this.history.length > 200) this.history.splice(0, this.history.length - 200);
			WV.storage.set(WV.CONST.STORAGE_KEYS.TERMINAL_HISTORY, this.history);
		}
		this.historyIndex = this.history.length;
		this.busy = true;
		this.aborted = false;
		this.line.hidden = true;
		try {
			await WV.termCommands.run(this, line);
		} catch (e) {
			if (!this.aborted) {
				console.warn('WikiVault v2: terminal command failed', line, e);
				this.error((e && e.message) || String(e));
			}
		}
		this.pending = null;
		this.showPrompt();
	}

	async complete() {
		const value = this.input.value;
		const cursor = this.input.selectionStart;
		let result;
		try {
			result = await WV.termCommands.complete(this, value.slice(0, cursor), !!this.pending);
		} catch (e) {
			console.warn('WikiVault v2: completion failed', e);
			return;
		}
		if (!result) return;
		if (result.insert) {
			this.input.value = value.slice(0, cursor) + result.insert + value.slice(cursor);
			const at = cursor + result.insert.length;
			this.input.setSelectionRange(at, at);
		} else if (result.candidates && result.candidates.length) {
			const prompt = this.promptEl.textContent;
			this.echo(prompt, value);
			this.printNode(WV.termCommands.columns(result.candidates));
			if (result.more) this.print('… (더 있습니다. 몇 글자 더 입력해 주세요)', 'wv2-term-dim');
		}
	}

	// --- Starting ---

	async start() {
		this.print('WikiVault 터미널 (가상 터미널입니다. 실제 셸이 아닙니다.) "help"로 명령어를 볼 수 있습니다.', 'wv2-term-dim');
		// local [l] and cloud [c] first, then the wikis by number ([1] kowiki, the default)
		const spaces = WV.termfs.SPACES();
		const keys = { l: 'local', c: 'cloud', 'ㅣ': 'local', 'ㅊ': 'cloud' }; // ㅣ ㅊ: l c typed in Korean
		const wikis = spaces.filter((s) => s !== 'local' && s !== 'cloud');
		const choices = ['local', 'cloud'].filter((s) => spaces.includes(s)).map((s) => '[' + s[0] + '] ' + s)
			.concat(wikis.map((s, i) => '[' + (i + 1) + '] ' + s));
		this.print('작업할 스페이스를 고르세요: ' + choices.join('  ') + '  (다른 위키백과: 이름이나 언어 코드, 예: frwiki)');
		this.busy = true;
		let space = null;
		while (!space) {
			const answer = await this.ask('번호, 글자나 이름 (기본 1): ');
			const a = (answer || '').trim();
			const key = keys[a.toLowerCase()];
			if (answer === null || !a) space = wikis[0];
			else if (spaces.includes(a)) space = a;
			else if (key && spaces.includes(key)) space = key;
			else if (/^\d+$/.test(a) && wikis[Number(a) - 1]) space = wikis[Number(a) - 1];
			else {
				// Any other Wikipedia by name or language code (21-wiki-list.js)
				const db = await WV.wikiList.find(a).catch(() => null);
				if (db && WV.wikiList.use(db)) space = db;
				else this.print('없는 스페이스입니다: ' + a + ' (다른 위키백과는 frwiki, fr처럼 입력합니다)');
			}
		}
		this.aborted = false;
		await WV.termCommands.run(this, 'space ' + space).catch((e) => this.error(e.message || String(e)));
		this.showPrompt();
	}

	setLocation(loc) {
		this.loc = { space: loc.space, segments: loc.segments.slice(), path: loc.path };
		this.cwds[loc.space] = loc.path;
	}
};

// The panel under the editor group: terminals as small tabs, + for a new one.
WV.terminalPanel = {
	terminals: [],
	activeId: null,
	nextId: 1,

	create() {
		this.tabsEl = WV.h('div', { class: 'wv2-term-tabs', role: 'tablist' });
		this.body = WV.h('div', { class: 'wv2-term-body' });
		this.sash = WV.h('div', { class: 'wv2-term-sash', role: 'separator', 'aria-orientation': 'horizontal', title: '드래그해서 높이 조절', hidden: true });
		this.element = WV.h('section', { class: 'wv2-term-panel', 'aria-label': '터미널', hidden: true },
			WV.h('div', { class: 'wv2-term-header' },
				WV.h('span', { class: 'wv2-term-heading' }, '터미널'),
				this.tabsEl,
				WV.h('div', { class: 'wv2-titlebar-spacer' }),
				WV.h('button', { type: 'button', class: 'wv2-icon-button', title: '새 터미널', 'aria-label': '새 터미널', onclick: () => this.newTerminal() }, '+'),
				WV.h('button', { type: 'button', class: 'wv2-icon-button', title: '패널 숨기기 (Ctrl+`)', 'aria-label': '터미널 패널 숨기기', onclick: () => this.hide() }, WV.icon('close'))
			),
			this.body
		);
		this.element.style.height = WV.storage.get(WV.CONST.STORAGE_KEYS.TERMINAL_HEIGHT, 260) + 'px';
		this.setupSash();
		document.addEventListener('keydown', (e) => {
			if (WV.app.root.hidden || WV.dialog.isOpen()) return;
			if (e.ctrlKey && !e.altKey && !e.shiftKey && (e.key === '`' || e.code === 'Backquote')) {
				e.preventDefault();
				this.toggle();
			}
		}, true);
		return [this.sash, this.element];
	},

	activeTerminal() {
		return this.terminals.find((t) => t.id === this.activeId) || null;
	},

	newTerminal() {
		const term = new WV.Terminal(this.nextId++);
		this.terminals.push(term);
		this.body.appendChild(term.element);
		this.show();
		this.activate(term.id);
		term.start();
		return term;
	},

	activate(id) {
		this.activeId = id;
		this.terminals.forEach((t) => { t.element.hidden = t.id !== id; });
		this.refreshTabs();
		const term = this.activeTerminal();
		if (term) term.focus();
	},

	refreshTabs() {
		if (!this.tabsEl) return;
		this.tabsEl.replaceChildren(...this.terminals.map((t) => WV.h('div', {
			class: 'wv2-term-tab' + (t.id === this.activeId ? ' wv2-active' : ''),
			role: 'tab',
			'aria-selected': String(t.id === this.activeId),
			onclick: () => this.activate(t.id)
		}, t.title, WV.h('button', {
			type: 'button',
			class: 'wv2-term-tab-close',
			title: '이 터미널 끝내기',
			'aria-label': '터미널 ' + t.id + ' 끝내기',
			onclick: (e) => {
				e.stopPropagation();
				this.closeTerminal(t.id);
			}
		}, WV.icon('close')))));
	},

	closeTerminal(id) {
		const term = this.terminals.find((t) => t.id === id);
		if (!term) return;
		term.aborted = true;
		term.closed = true;
		if (term.pending) term.pending.resolve(null);
		term.element.remove();
		this.terminals = this.terminals.filter((t) => t !== term);
		if (!this.terminals.length) {
			this.activeId = null;
			this.hide();
		} else if (this.activeId === id) {
			this.activate(this.terminals[this.terminals.length - 1].id);
		}
		this.refreshTabs();
	},

	show() {
		this.element.hidden = false;
		this.sash.hidden = false;
		if (!this.terminals.length) this.newTerminal();
	},

	hide() {
		this.element.hidden = true;
		this.sash.hidden = true;
	},

	toggle() {
		if (this.element.hidden) {
			this.show();
			const term = this.activeTerminal();
			if (term) term.focus();
		} else {
			this.hide();
		}
	},

	setupSash() {
		this.sash.addEventListener('pointerdown', (e) => {
			if (e.button !== 0) return;
			e.preventDefault();
			const startY = e.clientY;
			const startHeight = this.element.getBoundingClientRect().height;
			const max = () => Math.max(120, this.element.parentElement.getBoundingClientRect().height - 120);
			this.sash.setPointerCapture(e.pointerId);
			this.sash.classList.add('wv2-dragging');
			const move = (ev) => {
				this.element.style.height = Math.min(max(), Math.max(100, startHeight - (ev.clientY - startY))) + 'px';
			};
			const up = () => {
				this.sash.classList.remove('wv2-dragging');
				this.sash.removeEventListener('pointermove', move);
				this.sash.removeEventListener('pointerup', up);
				this.sash.removeEventListener('pointercancel', up);
				WV.storage.set(WV.CONST.STORAGE_KEYS.TERMINAL_HEIGHT, Math.round(this.element.getBoundingClientRect().height));
			};
			this.sash.addEventListener('pointermove', move);
			this.sash.addEventListener('pointerup', up);
			this.sash.addEventListener('pointercancel', up);
		});
	}
};
