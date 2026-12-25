// How many AI translations (/api/translate) the user has left today: GET /api/translate/quota.
// Shown in the status bar (70-statusbar.js) only: the 번역 dialog stays the same when none is
// left, and the server refuses the translation then (59-translate.js says why).
//
// A quota: { state: 'ok'|'used_up'|'not_allowed'|'blocked', limit, used, remaining };
// limit and remaining are null for unlimited users.

WV.translateQuota = {
	TIMEOUT_MS: 15 * 1000,
	STALE_MS: 60 * 1000,

	current: null,  // the last quota read, null: not known
	lastFetch: 0,
	request: 0,

	/**
	 * Reads it from the server. An answer that comes after that of a later request is not
	 * kept. Without an answer the last quota stays in the status bar, but null is returned.
	 * @returns {Promise<Object|null>}
	 */
	async refresh() {
		const request = ++this.request;
		let quota = null;
		let known = false;
		try {
			if (await WV.auth.whenVerified()) {
				this.lastFetch = Date.now();
				const res = await fetch(WV.CONST.MAIN_URI + WV.CONST.API.TRANSLATE_QUOTA, {
					headers: WV.auth.headers(),
					signal: AbortSignal.timeout(this.TIMEOUT_MS)
				});
				if (res.status !== 401) {
					if (!res.ok) throw new Error('HTTP ' + res.status);
					quota = await res.json();
					if (!this.REASONS[quota.state] && quota.state !== 'ok') throw new Error('Unexpected answer');
				}
			}
			known = true; // not logged in: nothing to show
		} catch (e) {
			console.warn('WikiVault v2: failed to load the translation quota', e);
			quota = null;
		}
		if (known && request === this.request) {
			this.current = quota;
			WV.events.emit('quota', quota);
		}
		return quota;
	},

	/** When the window gets focus again: another day, tab or device may have changed it */
	refreshIfStale() {
		if (Date.now() - this.lastFetch > this.STALE_MS) this.refresh();
	},

	/** No AI translation today? (the status bar has a warning color then) */
	unavailable(quota) {
		return !!quota && quota.state !== 'ok';
	},

	// By state, also the code of a refused /api/translate
	REASONS: {
		used_up: (limit) => '오늘의 AI 번역 횟수' + (limit ? '(' + limit + '회)' : '') + '를 모두 사용했습니다. 내일 0시(한국 시간)까지는 고속 번역만 사용할 수 있습니다.',
		not_allowed: () => 'AI 번역을 사용할 권한이 없는 계정입니다. 고속 번역만 사용할 수 있습니다.',
		blocked: () => 'AI 번역 사용이 차단된 계정입니다. 고속 번역만 사용할 수 있습니다.'
	},

	/** Why there is no AI translation, '' when there is */
	reason(state, limit) {
		return Object.hasOwn(this.REASONS, state) ? this.REASONS[state](limit) : '';
	},

	/** Text of the status bar: what is left, or for unlimited users what they used today */
	label(quota) {
		if (quota.state === 'blocked' || quota.state === 'not_allowed') return 'AI 번역 사용 불가';
		if (quota.limit === null) return 'AI 번역 ' + quota.used + '회 (제한 없음)';
		return 'AI 번역 ' + quota.remaining + '/' + quota.limit + '회 남음';
	},

	/** Tooltip of the status bar */
	tooltip(quota) {
		return [
			this.reason(quota.state, quota.limit) || '오늘 AI 번역을 ' + quota.used + '회 사용했습니다.',
			quota.limit ? '문서 전체·섹션·보강 번역이 각각 1회이며, v1에서 한 번역도 포함됩니다. 고속 번역은 세지 않습니다.' : null,
			quota.limit ? '매일 0시(한국 시간)에 초기화됩니다.' : null,
			'누르면 새로 고칩니다.'
		].filter(Boolean).join('\n');
	}
};
