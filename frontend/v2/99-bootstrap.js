// Startup (must be the last file)

(() => {
	if (document.getElementById('wv2-root')) return; // already running

	mw.loader.using([
		'mediawiki.api',
		'mediawiki.ForeignApi',
		'mediawiki.cookie',
		'mediawiki.util',
		'mediawiki.user',
		'oojs-ui-core',
		'oojs-ui-windows'
	]).then(() => {
		WV.installStyles();

		WV.tabs.registerType(WV.welcomeTabType);
		WV.tabs.registerType(WV.previewTabType);
		WV.tabs.registerType(WV.searchTabType);
		WV.tabs.registerType(WV.topViewedTabType);
		WV.tabs.registerType(WV.citeTabType);
		WV.tabs.registerType(WV.newTopicTabType);
		WV.tabs.registerType(WV.wikiPageTabType);
		WV.tabs.registerType(WV.filePageTabType);
		WV.tabs.registerType(WV.untitledTabType);
		WV.tabs.registerType(WV.specialTabType);   // special pages (56-special.js)
		WV.tabs.registerType(WV.placeholderTabType); // last: accepts anything

		WV.app.build();
		WV.app.open();

		// The blank page's own text is behind the UI; replace gadget.js's loading message
		const content = document.getElementById('mw-content-text');
		if (content) content.textContent = '';
		WV.changesPanel.quietGadget();

		// Reopen the tabs of the URL hash, or start with the welcome tab
		if (!WV.tabs.restoreFromHash()) {
			WV.tabs.open(WV.WELCOME_URI);
		}
		WV.statusbar.start();
		WV.explorer.start();

		window.wikiVault2 = WV; // for debugging in the console
	}, (e) => {
		console.error('WikiVault v2: failed to load modules', e);
		const content = document.getElementById('mw-content-text');
		if (content) content.textContent = 'WikiVault v2를 시작하지 못했습니다. 콘솔을 확인해 주세요.';
	});
})();
