// OOUI dialogs inside the full-screen UI.
// OO.ui.confirm/alert use a window manager attached to <body>, which would sit
// under #wv2-root (z-index). WikiVault gets its own window manager inside the root.

WV.dialog = {
	manager: null,

	init(root) {
		this.manager = new OO.ui.WindowManager();
		root.appendChild(this.manager.$element[0]);
		this.messageDialog = new OO.ui.MessageDialog();
		this.manager.addWindows([this.messageDialog]);
	},

	/**
	 * @param {string|jQuery} message
	 * @param {Object} [options] title, okLabel, cancelLabel, destructive
	 * @returns {Promise<boolean>}
	 */
	confirm(message, options = {}) {
		const win = this.manager.openWindow(this.messageDialog, {
			title: options.title || null,
			message,
			actions: [
				{ action: 'cancel', label: options.cancelLabel || '취소', flags: 'safe' },
				{
					action: 'accept',
					label: options.okLabel || '확인',
					flags: ['primary', options.destructive ? 'destructive' : 'progressive']
				}
			]
		});
		return Promise.resolve(win.closed).then((data) => !!(data && data.action === 'accept'));
	},

	/**
	 * @param {string|jQuery} message
	 * @param {Object} [options] title
	 * @returns {Promise<void>}
	 */
	alert(message, options = {}) {
		const win = this.manager.openWindow(this.messageDialog, {
			title: options.title || null,
			message,
			actions: [{ action: 'accept', label: '확인', flags: ['primary', 'progressive'] }]
		});
		return Promise.resolve(win.closed).then(() => undefined);
	},

	/**
	 * Asks for one of several actions.
	 * @param {Object} options title, actions: [{ action, label, flags }] (the first one is the safe one)
	 * @returns {Promise<string|null>} the chosen action, null when closed with Esc
	 */
	choose(message, options) {
		const win = this.manager.openWindow(this.messageDialog, {
			title: options.title || null,
			message,
			actions: options.actions
		});
		return Promise.resolve(win.closed).then((data) => (data && data.action) || null);
	},

	/**
	 * Edit summary before saving wiki pages (design §7.2: saving a wiki page publishes it).
	 * @param {Object} options
	 *   pages: titles being saved (more than one for 모두 저장)
	 *   warning: text shown above the summary (e.g. not logged in)
	 *   summary: initial summary
	 *   prefix: text that goes in front of the summary (shown; the caller adds it)
	 * @returns {Promise<{summary: string, minor: boolean}|null>} null if cancelled
	 */
	async saveDialog(options) {
		const pages = options.pages || [];
		const summaryInput = new OO.ui.TextInputWidget({
			value: options.summary || '',
			placeholder: options.prefix ? '덧붙일 요약 (비워 두어도 됩니다)' : '무엇을 고쳤는지 간단히 적어 주세요',
			maxLength: 500
		});
		const minorCheck = new OO.ui.CheckboxInputWidget({ selected: false });
		const $content = $('<div>').addClass('wv2-save-dialog');
		if (pages.length > 1) {
			$content.append(
				$('<p>').text(pages.length + '개 문서를 같은 편집 요약으로 저장합니다. 저장하면 바로 공개됩니다.'),
				$('<ul>').addClass('wv2-save-dialog-pages').append(pages.map((t) => $('<li>').text(t)))
			);
		} else {
			$content.append($('<p>').text('"' + (pages[0] || '') + '" 문서를 저장합니다. 저장하면 바로 공개됩니다.'));
		}
		if (options.warning) $content.append($('<p>').addClass('wv2-save-dialog-warning').text(options.warning));
		if (options.prefix) $content.append($('<p>').addClass('wv2-dialog-help').text('편집 요약 앞에 출처가 자동으로 붙습니다: ' + options.prefix));
		$content.append(
			new OO.ui.FieldLayout(summaryInput, { label: '편집 요약', align: 'top' }).$element,
			new OO.ui.FieldLayout(minorCheck, { label: '사소한 편집', align: 'inline' }).$element
		);
		const win = this.manager.openWindow(this.messageDialog, {
			title: pages.length > 1 ? '모두 저장' : '저장',
			message: $content,
			size: 'medium',
			actions: [
				{ action: 'cancel', label: '취소', flags: 'safe' },
				{ action: 'accept', label: '저장', flags: ['primary', 'progressive'] }
			]
		});
		summaryInput.on('enter', () => this.messageDialog.executeAction('accept'));
		Promise.resolve(win.opened).then(() => summaryInput.focus());
		const data = await Promise.resolve(win.closed);
		if (!data || data.action !== 'accept') return null;
		return { summary: summaryInput.getValue().trim(), minor: minorCheck.isSelected() };
	},

	/**
	 * Asks for one line of text.
	 * @param {Object} [options] title, value, placeholder, okLabel, help
	 * @returns {Promise<string|null>} the text (trimmed), null if cancelled
	 */
	async prompt(message, options = {}) {
		const input = new OO.ui.TextInputWidget({ value: options.value || '', placeholder: options.placeholder || '' });
		const $content = $('<div>').append($('<p>').text(message), input.$element);
		if (options.help) $content.append($('<p>').addClass('wv2-dialog-help').text(options.help));
		const win = this.manager.openWindow(this.messageDialog, {
			title: options.title || null,
			message: $content,
			actions: [
				{ action: 'cancel', label: '취소', flags: 'safe' },
				{ action: 'accept', label: options.okLabel || '확인', flags: ['primary', 'progressive'] }
			]
		});
		input.on('enter', () => this.messageDialog.executeAction('accept'));
		Promise.resolve(win.opened).then(() => input.focus());
		const data = await Promise.resolve(win.closed);
		if (!data || data.action !== 'accept') return null;
		return input.getValue().trim();
	},

	isOpen() {
		return !!(this.manager && this.manager.getCurrentWindow());
	}
};
