// Terminal commands (design §8). Paths: 66-term-fs.js. Every page file ends in
// '.wiki', in every space (ls /일반 -> 컴퓨터.wiki); Tab adds it.
//
// mv and cp change things, so they show what they will do and ask (y/N) first.
//   mv  renames within one space. Wiki pages: action=move, with a summary, the
//       redirect question (only with suppressredirect) and the talk page / subpage
//       questions. Moving between spaces would have to delete the source, so it is
//       refused (cp copies instead). Folders are not moved.
//   cp  copies a page file, also between spaces. A copy saved to a wiki gets the
//       source in its edit summary (CC BY-SA attribution), before what the user types.
// The terminal deletes nothing (no rm): wiki pages are deleted from their tab
// (69-delete.js). pp opens the protect dialog of a wiki page (69-protect.js).

WV.termCommands = {
	HELP: [
		['help', '이 도움말'],
		['pwd', '지금 위치'],
		['space [이름]', '스페이스 바꾸기: kowiki, enwiki, zhwiki, jawiki, local, cloud, 그 밖의 위키백과는 이름이나 언어 코드로 (예: space frwiki, space fr)'],
		['space -a', '고를 수 있는 위키백과 전체 목록'],
		['cd [폴더]', '폴더 이동 (..: 위로, 인자 없음: 맨 위)'],
		['ls [-a] [폴더]', '폴더 내용 (위키는 200개씩 나눠서 보여 줍니다. 넘겨주기 문서는 -a일 때만)'],
		['cat 문서.wiki', '문서 내용 보기'],
		['open 문서.wiki', '문서를 탭에서 읽기 모드로 열기 (넘겨주기는 대상 문서로 이동)'],
		['vi | vim | nano | ed 문서.wiki', '문서를 탭에서 편집 모드로 열기 (넘겨주기 문서는 그 자체를 엶, 없는 문서는 새로 만듦)'],
		['open | vi | vim | nano | ed .', '지금 위치를 탐색기로 열기'],
		['mv 문서A.wiki 문서B.wiki', '이름 바꾸기 / 문서 이동 (같은 스페이스 안에서)'],
		['cp 문서A.wiki 문서B.wiki', '복사 (스페이스 사이도 가능, 예: cp 컴퓨터.wiki local:/일반/)'],
		['pp 문서.wiki', '위키 문서 보호 설정 (보호 권한이 있을 때)'],
		['clear', '화면 지우기 (Ctrl+L)'],
		['exit', '이 터미널 끝내기 (탭 닫기)']
	],

	COMMANDS: ['help', 'pwd', 'space', 'cd', 'ls', 'cat', 'open', 'vi', 'vim', 'nano', 'ed', 'mv', 'cp', 'pp', 'clear', 'exit'],

	// --- Parsing ---

	/**
	 * Splits a command line: whitespace separates, "..." and '...' quote, a
	 * backslash escapes the next character.
	 * @returns {{tokens: {value: string, start: number, quote: string|null}[], openQuote: string|null, endsWithSpace: boolean}}
	 */
	tokenize(line) {
		const tokens = [];
		let cur = null;
		let quote = null;
		for (let i = 0; i < line.length; i++) {
			const ch = line[i];
			if (quote) {
				if (ch === quote) quote = null;
				else if (ch === '\\' && quote === '"' && i + 1 < line.length) cur.value += line[++i];
				else cur.value += ch;
				continue;
			}
			if (/\s/.test(ch)) {
				if (cur) tokens.push(cur);
				cur = null;
				continue;
			}
			if (!cur) cur = { value: '', start: i, quote: null };
			if (ch === '"' || ch === "'") {
				quote = ch;
				cur.quote = ch;
			} else if (ch === '\\' && i + 1 < line.length) {
				cur.value += line[++i];
			} else {
				cur.value += ch;
			}
		}
		if (cur) tokens.push(cur);
		return { tokens, openQuote: quote, endsWithSpace: !cur && line.length > 0 };
	},

	escape(text) {
		return String(text).replace(/([\s"'\\])/g, '\\$1');
	},

	/** Names in columns; folders end in '/' */
	columns(entries) {
		return WV.h('div', { class: 'wv2-term-columns' }, entries.map((e) => {
			const entry = typeof e === 'string' ? { name: e, kind: e.endsWith('/') ? 'folder' : 'file' } : e;
			const label = entry.kind === 'folder' && !entry.name.endsWith('/') ? entry.name + '/' : entry.name;
			return WV.h('span', {
				class: 'wv2-term-entry wv2-term-' + entry.kind,
				title: entry.redirect ? '넘겨주기 문서' : entry.title || null
			}, label);
		}));
	},

	// --- Running ---

	async run(term, line) {
		const { tokens, openQuote } = this.tokenize(line);
		if (openQuote) throw new Error('따옴표(' + openQuote + ')가 닫히지 않았습니다.');
		if (!tokens.length) return;
		const name = tokens[0].value;
		const args = tokens.slice(1).map((t) => t.value);
		const command = {
			help: this.help, pwd: this.pwd, space: this.space, cd: this.cd, ls: this.ls, cat: this.cat, open: this.view,
			vi: this.edit, vim: this.edit, nano: this.edit, ed: this.edit, mv: this.mv, cp: this.cp, pp: this.pp, clear: this.clearScreen, exit: this.exit
		}[name];
		if (!command) {
			term.error(name + ': 없는 명령어입니다. help로 명령어를 볼 수 있습니다.' +
				(['rm', 'rmdir', 'del'].includes(name) ? ' (터미널에서는 삭제하지 않습니다. 위키 문서는 문서 탭의 휴지통 아이콘으로 삭제하거나 삭제를 신청할 수 있습니다.)'
					: name === 'protect' ? ' (보호는 pp 명령어로 합니다.)' : ''));
			return;
		}
		await command.call(this, term, args, name);
	},

	help(term) {
		this.HELP.forEach(([usage, text]) => {
			term.printNode(WV.h('div', { class: 'wv2-term-text wv2-term-help' },
				WV.h('span', { class: 'wv2-term-help-usage' }, usage), text));
		});
		term.print('문서 파일은 스페이스와 관계없이 .wiki로 끝납니다. 파일 이름의 / : ? 등은 %2F처럼 바뀌어 있습니다. Tab으로 자동 완성하세요.', 'wv2-term-dim');
		term.print('다른 스페이스는 앞에 "local:", "cloud:", "enwiki:"처럼 붙여 가리킵니다.', 'wv2-term-dim');
	},

	pwd(term) {
		term.print(WV.termfs.show(term.loc));
	},

	clearScreen(term) {
		term.clear();
	},

	/** exit: closes this terminal's tab (the panel hides with the last one) */
	exit(term) {
		WV.terminalPanel.closeTerminal(term.id);
	},

	access(term, spaceId) {
		return WV.termfs.ensureAccess(spaceId, (question, defaultYes) => term.yesNo(question, defaultYes));
	},

	async space(term, args) {
		const spaces = WV.termfs.SPACES();
		if (!args.length) {
			term.print('지금 스페이스: ' + (term.loc ? term.loc.space : '없음') + '  (고를 수 있는 것: ' + spaces.join(', ') + ')');
			return;
		}
		if (args[0] === '-a' || args[0] === '--all') {
			const list = await WV.wikiList.load();
			if (term.aborted) return;
			const sorted = list.slice().sort((a, b) => a.db.localeCompare(b.db));
			term.printNode(this.columns(sorted.map((e) => ({ name: e.db, kind: 'file', title: e.name + ' 위키백과' }))));
			term.print('위키백과 ' + sorted.length + '개 (local, cloud 스페이스 별도). "space 이름"으로 바꿉니다.', 'wv2-term-dim');
			return;
		}
		let id = args[0].replace(/:$/, '');
		if (!spaces.includes(id)) {
			// Another Wikipedia, by database name, language code or name (21-wiki-list.js)
			const db = await WV.wikiList.find(id).catch(() => null);
			if (!db || !WV.wikiList.use(db)) throw new Error('space: 없는 스페이스입니다: ' + id + ' (' + spaces.join(', ') + ', 전체 목록: space -a)');
			id = db;
		}
		term.setLocation(WV.termfs.resolve({ space: id, path: '/' }, term.cwds[id] || '/'));
		if (!WV.termfs.isWiki(id)) {
			try {
				await this.access(term, id);
			} catch (e) {
				term.error(e.message);
			}
		}
		term.print('스페이스: ' + id + (WV.termfs.isWiki(id) ? ' (' + WV.CONST.WIKIS[id].label + ')' : id === 'local' ? ' (내 컴퓨터의 연결한 폴더)' : ' (WikiVault 클라우드)'), 'wv2-term-dim');
	},

	async cd(term, args) {
		const loc = WV.termfs.resolve(term.loc, args[0] || '/');
		await this.access(term, loc.space);
		const kind = await WV.termfs.stat(loc);
		if (kind === null) throw new Error('cd: 없는 폴더입니다: ' + WV.termfs.show(loc));
		if (kind !== 'folder') throw new Error('cd: 폴더가 아닙니다: ' + WV.termfs.show(loc));
		term.setLocation(loc);
	},

	// Redirects are left out of a folder listing unless -a is given (-la, -al too);
	// a redirect named directly (ls 넘겨주기.wiki) is always shown.
	async ls(term, args) {
		const paths = args.filter((a) => !a.startsWith('-') || a === '-');
		const all = args.some((a) => /^-[a-zA-Z]*a/.test(a) || a === '--all');
		const loc = WV.termfs.resolve(term.loc, paths[0] || '.');
		await this.access(term, loc.space);
		if (WV.termfs.isPage(loc)) {
			if (await WV.termfs.stat(loc) !== 'file') throw new Error('ls: 없습니다: ' + WV.termfs.show(loc));
			term.print(WV.termfs.name(loc));
			return;
		}
		let next = null;
		let shown = 0;
		for (;;) {
			let result;
			try {
				result = await WV.termfs.list(loc, next, 200, '', { redirects: all });
			} catch (e) {
				if (e.code === 'notfound') throw new Error('ls: 없는 폴더입니다: ' + WV.termfs.show(loc));
				throw e;
			}
			if (term.aborted) return;
			if (result.entries.length) term.printNode(this.columns(result.entries));
			shown += result.entries.length;
			next = result.next;
			if (!next) break;
			const answer = await term.ask('-- 더 보기 (지금까지 ' + shown + '개. Enter: 계속, q: 그만) -- ');
			if (answer === null || answer.trim().toLowerCase() === 'q') break;
		}
		if (!shown) term.print('(비어 있음)', 'wv2-term-dim');
	},

	/** The page file at an argument: its location and URI (errors if it is none) */
	async pageArg(term, command, arg) {
		if (!arg) throw new Error(command + ': 문서 파일을 지정해 주세요.');
		const loc = WV.termfs.resolve(term.loc, arg);
		if (!WV.termfs.isPage(loc)) {
			throw new Error(command + ': 문서 파일(.wiki)이 아닙니다: ' + WV.termfs.show(loc) + ' (문서 파일은 .wiki로 끝납니다. Tab으로 자동 완성할 수 있습니다.)');
		}
		const uri = await WV.termfs.uri(loc);
		if (!uri) throw new Error(command + ': 이 위치에는 문서가 있을 수 없습니다: ' + WV.termfs.show(loc));
		return { loc, uri };
	},

	async cat(term, args) {
		const { loc, uri } = await this.pageArg(term, 'cat', args[0]);
		await this.access(term, loc.space);
		const doc = await WV.termfs.space(loc.space).read(uri);
		if (term.aborted) return;
		if (!doc.exists) throw new Error('cat: 없는 문서입니다: ' + WV.termfs.show(loc));
		term.printNode(WV.h('pre', { class: 'wv2-term-pre' }, doc.text || ''));
		if (!doc.text) term.print('(빈 문서)', 'wv2-term-dim');
	},

	/** open: the page in a tab, in read mode */
	view(term, args, name) {
		return this.openTab(term, args, name, 'read');
	},

	/** vi, vim, nano, ed: the page in a tab, in edit mode (source; read-only source without edit rights) */
	edit(term, args, name) {
		return this.openTab(term, args, name, 'source');
	},

	async openTab(term, args, name, mode) {
		const arg = args[0];
		if (!arg) throw new Error(name + ': 열 문서를 지정해 주세요. (지금 위치를 탐색기로 열려면 "' + name + ' .")');
		const loc = WV.termfs.resolve(term.loc, arg);
		if (!WV.termfs.isPage(loc)) {
			if (loc.space === term.loc.space && loc.path === term.loc.path) {
				WV.explorer.reveal(loc.space, loc.path);
				term.print('탐색기에서 ' + WV.termfs.show(loc) + ' 항목을 열었습니다.', 'wv2-term-dim');
				return;
			}
			await this.access(term, loc.space);
			if (await WV.termfs.stat(loc) === 'folder') {
				WV.explorer.reveal(loc.space, loc.path);
				term.print('탐색기에서 ' + WV.termfs.show(loc) + ' 항목을 열었습니다.', 'wv2-term-dim');
				return;
			}
		}
		const { uri } = await this.pageArg(term, name, arg);
		// open follows a redirect like a link click ("X에서 넘어옴" on the target's tab);
		// vi and the others edit the redirect page itself
		const { tab, redirect } = mode === 'read' ? await WV.redirects.open(uri) : { tab: WV.tabs.open(uri), redirect: null };
		if (tab && tab.view.requestMode) tab.view.requestMode(mode);
		if (!tab && WV.changesPanel.takes(uri)) {
			term.print('오른쪽 최근 바뀜 사이드바를 표시했습니다.', 'wv2-term-dim');
			return;
		}
		const shown = redirect ? WV.uri.label(WV.uri.wiki(redirect.wiki, redirect.to)) : WV.uri.label(uri);
		term.print(shown + ' 항목을 ' + (mode === 'read' ? '읽기' : '편집') + ' 모드로 열었습니다.' +
			(redirect ? ' (' + redirect.from + '에서 넘어옴)' : ''), 'wv2-term-dim');
	},

	/**
	 * Target of mv/cp: a page file, or a folder (then the source's file name in it).
	 * Folders are recognized by a trailing '/' or by being there.
	 */
	async targetArg(term, command, src, arg) {
		if (!arg) throw new Error(command + ': 대상을 지정해 주세요.');
		let loc = WV.termfs.resolve(term.loc, arg);
		await this.access(term, loc.space);
		if (!WV.termfs.isPage(loc)) {
			if (arg.endsWith('/') || arg.endsWith(':') || await WV.termfs.stat(loc) === 'folder') {
				loc = WV.termfs.resolve(loc, WV.termfs.name(src));
			} else {
				throw new Error(command + ': 대상은 .wiki 파일이나 있는 폴더여야 합니다: ' + WV.termfs.show(loc));
			}
		}
		const uri = await WV.termfs.uri(loc);
		if (!uri) throw new Error(command + ': 이 위치에는 문서가 있을 수 없습니다: ' + WV.termfs.show(loc));
		return { loc, uri };
	},

	cancelled(term) {
		term.print('취소했습니다.', 'wv2-term-dim');
	},

	async pp(term, args) {
		if (args.length !== 1) throw new Error('사용법: pp 문서.wiki');
		const { loc, uri } = await this.pageArg(term, 'pp', args[0]);
		const parsed = WV.uri.parse(uri);
		if (!parsed || parsed.scheme !== 'wiki') throw new Error('pp: 위키 문서만 보호할 수 있습니다: ' + WV.termfs.show(loc));
		const message = await WV.protection.run({ uri, wiki: parsed.wiki, space: WV.termfs.space(loc.space) });
		if (term.aborted) return;
		if (message) term.print(message);
		else this.cancelled(term);
	},

	async mv(term, args) {
		if (args.length !== 2) throw new Error('사용법: mv 문서A.wiki 문서B.wiki');
		const src = await this.pageArg(term, 'mv', args[0]);
		await this.access(term, src.loc.space);
		const dst = await this.targetArg(term, 'mv', src.loc, args[1]);
		if (dst.loc.space !== src.loc.space) {
			throw new Error('mv: 다른 스페이스로는 옮길 수 없습니다 (원본을 지워야 하므로). cp로 복사해 주세요.');
		}
		if (dst.uri === src.uri) throw new Error('mv: 원본과 대상이 같습니다.');
		const from = WV.termfs.show(src.loc);
		const to = WV.termfs.show(dst.loc);
		const space = WV.termfs.space(src.loc.space);

		if (!WV.termfs.isWiki(src.loc.space)) {
			const doc = await space.read(src.uri);
			if (!doc.exists) throw new Error('mv: 없는 파일입니다: ' + from);
			if ((await space.read(dst.uri)).exists) throw new Error('mv: 대상 파일이 이미 있습니다: ' + to);
			if (!await term.yesNo(from + ' → ' + to + ' 로 이름을 바꿉니다. 계속할까요?', false)) return this.cancelled(term);
			await space.move(src.uri, dst.uri, { base: doc });
			this.retarget(src.uri, dst.uri);
			term.print('옮겼습니다: ' + from + ' → ' + to);
			return;
		}

		const toTitle = WV.uri.parse(dst.uri).title;
		const info = await space.moveInfo(src.uri, toTitle);
		if (!info.exists) throw new Error('mv: 없는 문서입니다: ' + info.title);
		if (!info.canMove) throw new Error('mv: ' + src.loc.space + '에서 "' + info.title + '" 문서를 옮길 권한이 없습니다.');
		if (info.target.exists) throw new Error('mv: 대상 문서가 이미 있습니다: ' + info.target.title);
		term.print('[' + src.loc.space + '] ' + info.title + ' → ' + info.target.title);
		if (info.anon && !await term.yesNo(src.loc.space + '에 로그인하지 않았습니다. 이동하면 IP 주소가 기록에 공개됩니다. 그래도 할까요?', false)) return this.cancelled(term);
		const reason = await term.ask('이동 요약 (Enter: 비워 둠): ');
		if (reason === null) return this.cancelled(term);
		let noredirect = false;
		if (info.rights.suppressredirect) {
			noredirect = !await term.yesNo('넘겨주기를 남길까요?', true);
			if (term.aborted) return this.cancelled(term);
		}
		let movetalk = false;
		if (info.talk) {
			movetalk = await term.yesNo('토론 문서(' + info.talk + ')도 함께 옮길까요?', true);
			if (term.aborted) return this.cancelled(term);
		}
		let movesubpages = false;
		if (info.hasSubpages) {
			if (info.rights.movesubpages) {
				movesubpages = await term.yesNo('하위 문서도 함께 옮길까요?', true);
				if (term.aborted) return this.cancelled(term);
			} else {
				term.print('하위 문서는 옮길 권한이 없어 그대로 둡니다.', 'wv2-term-dim');
			}
		}
		const notes = [noredirect ? '넘겨주기 없음' : '넘겨주기 남김'];
		if (movetalk) notes.push('토론 문서 함께');
		if (movesubpages) notes.push('하위 문서 함께');
		term.print('요약: ' + (reason.trim() || '(없음)') + ' · ' + notes.join(' · '), 'wv2-term-dim');
		if (!await term.yesNo(src.loc.space + '에서 문서를 옮깁니다. 위키백과에 바로 반영됩니다. 계속할까요?', false)) return this.cancelled(term);
		const result = await space.move(src.uri, dst.uri, {
			reason: reason.trim(), noredirect, movetalk, movesubpages, assertUser: !info.anon
		});
		term.print('옮겼습니다: ' + (result.from || info.title) + ' → ' + (result.to || toTitle) +
			(result.redirectcreated === false || noredirect ? ' (넘겨주기 없음)' : ''));
		if (result.talkfrom) term.print('토론 문서: ' + result.talkfrom + ' → ' + result.talkto);
		if (result['talkmove-errors']) term.error('토론 문서는 옮기지 못했습니다: ' + JSON.stringify(result['talkmove-errors']));
		(result.subpages || []).forEach((s) => term.print(s.from ? '하위 문서: ' + s.from + ' → ' + s.to : '하위 문서 오류: ' + JSON.stringify(s)));
		this.retarget(src.uri, WV.uri.wiki(src.loc.space, result.to || toTitle));
	},

	/** After mv: an open tab of the old name (without unsaved changes) shows the new one */
	retarget(oldUri, newUri) {
		const tab = WV.tabs.findByUri(oldUri);
		if (!tab || tab.dirty) return;
		const active = WV.tabs.activeId === tab.id;
		WV.tabs.close(tab.id).then((closed) => {
			if (closed) WV.tabs.open(newUri, { activate: active });
		});
	},

	async cp(term, args) {
		if (args.length !== 2) throw new Error('사용법: cp 문서A.wiki 문서B.wiki');
		const src = await this.pageArg(term, 'cp', args[0]);
		await this.access(term, src.loc.space);
		const srcDoc = await WV.termfs.space(src.loc.space).read(src.uri);
		if (!srcDoc.exists) throw new Error('cp: 없는 문서입니다: ' + WV.termfs.show(src.loc));
		const dst = await this.targetArg(term, 'cp', src.loc, args[1]);
		if (dst.uri === src.uri) throw new Error('cp: 원본과 대상이 같습니다.');
		const dstSpace = WV.termfs.space(dst.loc.space);
		const dstDoc = await dstSpace.read(dst.uri);
		const from = WV.termfs.show(src.loc);
		const to = WV.termfs.show(dst.loc);
		const toWiki = WV.termfs.isWiki(dst.loc.space);
		if (toWiki && dstDoc.actions && !dstDoc.actions.edit) {
			throw new Error('cp: ' + dst.loc.space + '에서 "' + dstDoc.title + '" 문서를 편집할 권한이 없습니다.');
		}
		if (dstDoc.exists && !await term.yesNo('대상이 이미 있습니다: ' + to + '. 덮어쓸까요?', false)) return this.cancelled(term);
		let summary = '';
		if (toWiki) {
			if (dstDoc.user && dstDoc.user.anon && !await term.yesNo(dst.loc.space + '에 로그인하지 않았습니다. 저장하면 IP 주소가 공개됩니다. 그래도 할까요?', false)) return this.cancelled(term);
			const attribution = WV.attribution(src.uri, srcDoc, dst.loc.space, '에서 복사');
			if (attribution) term.print('편집 요약 앞에 출처가 자동으로 붙습니다: ' + attribution, 'wv2-term-dim');
			const extra = await term.ask('편집 요약 (Enter: 출처만): ');
			if (extra === null) return this.cancelled(term);
			summary = [attribution, extra.trim()].filter(Boolean).join(' ');
		}
		const publish = toWiki ? ' 위키백과에 바로 공개됩니다.' : '';
		if (!await term.yesNo(from + ' → ' + to + ' 로 복사합니다.' + publish + ' 계속할까요?', false)) return this.cancelled(term);
		const result = await dstSpace.write(dst.uri, srcDoc.text, { summary, base: dstDoc });
		term.print((result.nochange ? '내용이 같아 바뀐 것이 없습니다: ' : '복사했습니다: ') + from + ' → ' + to);
	},

	// --- Tab completion ---

	/**
	 * @param {string} before the line up to the cursor
	 * @returns {Promise<{insert?: string, candidates?: Object[], more?: boolean}|null>}
	 */
	async complete(term, before, asking) {
		if (asking || !term.loc) return null;
		const { tokens, openQuote, endsWithSpace } = this.tokenize(before);
		const current = endsWithSpace || !tokens.length ? { value: '', quote: null } : tokens[tokens.length - 1];
		const index = endsWithSpace || !tokens.length ? tokens.length : tokens.length - 1;
		const escape = (text) => (openQuote ? text : this.escape(text));

		if (index === 0) {
			const names = this.COMMANDS.filter((c) => c.startsWith(current.value));
			if (names.length === 1) return { insert: names[0].slice(current.value.length) + ' ' };
			return names.length ? { candidates: names.map((n) => ({ name: n, kind: 'file' })) } : null;
		}
		// space <Tab>: every Wikipedia (and local, cloud)
		if (index === 1 && tokens[0].value === 'space') {
			let list;
			try {
				list = await WV.wikiList.load();
			} catch (e) {
				list = [];
			}
			const names = [...new Set(WV.termfs.SPACES().concat(list.map((e) => e.db)))].filter((n) => n.startsWith(current.value)).sort();
			if (names.length === 1) return { insert: names[0].slice(current.value.length) + ' ' };
			if (!names.length) return null;
			let common = names[0];
			names.forEach((n) => {
				let i = 0;
				while (i < common.length && i < n.length && common[i] === n[i]) i++;
				common = common.slice(0, i);
			});
			if (common.length > current.value.length) return { insert: common.slice(current.value.length) };
			return { candidates: names.slice(0, 200).map((n) => ({ name: n, kind: 'file' })), more: names.length > 200 };
		}

		const value = current.value;
		const slash = value.lastIndexOf('/');
		const spacePrefix = /^([a-z_]+):[^/]*$/.exec(value);
		let dirPart;
		let partial;
		if (slash !== -1) {
			dirPart = value.slice(0, slash + 1);
			partial = value.slice(slash + 1);
		} else if (spacePrefix && WV.termfs.isSpace(spacePrefix[1])) {
			dirPart = spacePrefix[1] + ':/';
			partial = value.slice(spacePrefix[1].length + 1);
		} else {
			dirPart = '.';
			partial = value;
		}
		const dir = WV.termfs.resolve(term.loc, dirPart);
		if (!WV.termfs.isWiki(dir.space)) {
			const status = await WV.termfs.space(dir.space).status();
			if (status.state !== 'granted') return null;
		}
		let result;
		try {
			result = await WV.termfs.list(dir, null, 100, partial);
		} catch (e) {
			return null;
		}
		const command = tokens[0] && tokens[0].value;
		let entries = result.entries;
		if (command === 'cd') entries = entries.filter((e) => e.kind === 'folder');
		// A page and its folder (A.wiki, A/) are both offered
		const names = entries.map((e) => e.name + (e.kind === 'folder' ? '/' : ''));
		if (!names.length) return null;
		if (names.length === 1) {
			const done = names[0];
			const tail = done.endsWith('/') ? '' : (openQuote || '') + ' ';
			return { insert: escape(done.slice(partial.length)) + tail };
		}
		let common = names[0];
		names.forEach((n) => {
			let i = 0;
			while (i < common.length && i < n.length && common[i] === n[i]) i++;
			common = common.slice(0, i);
		});
		if (common.length > partial.length) return { insert: escape(common.slice(partial.length)) };
		return { candidates: entries, more: !!result.next };
	}
};
