$(document).ready(function() {
    if ($("#wikivault-floating-button").length) return;
    // Pages framed by WikiVault v2 (its kowiki editor tabs) get no button of their own
    try {
        if (window.top !== window.self && window.top.document.getElementById('wv2-root')) return;
    } catch (e) { /* framed by another site: carry on */ }

    const WIKI_VAULT = {
        MAIN_URI: 'https://tedbot.toolforge.org',
        JS_CONTENT_API: '/api/get-js-content',
        INIT_API: '/api/init',
        STATS_SCRIPT_API: '/api/stats/app.js',
        // Special:BlankPage/<STATS_SUBPAGE> shows the statistics page instead of the floating button
        STATS_SUBPAGE: 'WikiVault/Statistics',
        V2_SCRIPT_API: '/api/v2/app.js',
        // Special:BlankPage/<V2_SUBPAGE> shows the WikiVault v2 full-screen UI instead of the floating button
        V2_SUBPAGE: 'WikiVault',
        IS_DEMO: true,
        STORAGE_KEYS: {
            LAST_MODIFIED: 'wikivault_last_modified',
            CACHED_CODE: 'wikivault_cached_code',
            BUTTON_POSITION: 'wikivault_button_position',
            // 'v1' or 'v2' (default): which UI the floating button opens. Set by the
            // switch buttons in v1 (core.js) and v2 (frontend/v2/80-shell.js).
            UI_VERSION: 'wikivault_ui_version'
        }
    };

    // The floating button opens v2 unless the user switched to v1
    function prefersV1() {
        try {
            return localStorage.getItem(WIKI_VAULT.STORAGE_KEYS.UI_VERSION) === 'v1';
        } catch (e) {
            return false;
        }
    }

    function getV2Url() {
        return mw.config.get('wgArticlePath').replace('$1', 'Special:BlankPage/' + WIKI_VAULT.V2_SUBPAGE);
    }

    const FLOATING_BUTTON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">' +
        '<circle cx="12" cy="12" r="10" stroke="var(--background-color-progressive-subtle, white)" stroke-width="1.5" fill="none"></circle>' +
        '<rect x="11" y="9" width="2" height="10" transform="rotate(55 12 12)" fill="var(--background-color-progressive-subtle, white)"></rect>' +
        '<path d="M11.5 4.5h1.5v1.5h-1.5zM14.5 6h1.5v1.5h-1.5zM12.5 7.5h1.5v1.5h-1.5zM9.5 6h1.5v1.5h-1.5z" fill="var(--background-color-progressive-subtle, white)"></path>' +
        '</svg>';

    const BUTTON_STYLES = {
        position: 'fixed',
        right: '20px',
        top: '50%',
        transform: 'translateY(-50%)',
        width: '50px',
        height: '50px',
        'background-color': '#b0c4de',
        color: 'white',
        display: 'flex',
        'justify-content': 'center',
        'align-items': 'center',
        'border-radius': '50%',
        cursor: 'not-allowed',
        opacity: '1.0',
        'box-shadow': '0 2px 3px rgba(0,0,0,0.1)',
        'z-index': '1000',
        'touch-action': 'none'
    };

    function createFloatingButton() {
        const button = $("<div>", {
            id: "wikivault-floating-button",
            html: FLOATING_BUTTON_SVG
        }).css(BUTTON_STYLES).appendTo('body');

        // Load and sanitize saved position
        const savedPosition = localStorage.getItem(WIKI_VAULT.STORAGE_KEYS.BUTTON_POSITION);
        if (savedPosition) {
            try {
                const pos = JSON.parse(savedPosition);
                const viewportWidth = $(window).width();
                const viewportHeight = $(window).height();
                const buttonWidth = 50;
                const buttonHeight = 50;

                const safeLeft = Math.max(0, Math.min(pos.left, viewportWidth - buttonWidth));
                const safeTop = Math.max(0, Math.min(pos.top, viewportHeight - buttonHeight));

                button.css({
                    position: 'fixed',
                    left: safeLeft + 'px',
                    top: safeTop + 'px',
                    right: '',
                    transform: ''
                });

                if (safeLeft !== pos.left || safeTop !== pos.top) {
                    localStorage.setItem(WIKI_VAULT.STORAGE_KEYS.BUTTON_POSITION, JSON.stringify({
                        left: safeLeft,
                        top: safeTop
                    }));
                }
            } catch (e) {
                console.error("WikiVault: Failed to parse saved button position:", e);
                localStorage.removeItem(WIKI_VAULT.STORAGE_KEYS.BUTTON_POSITION);
            }
        }

        // Make the button draggable
        var isDragging = false;
        var offsetX, offsetY;
        var startX, startY;
        var DRAG_THRESHOLD = 5;

        function startDrag(e) {
            if (e.button === 2) return;
            isDragging = false;
            const event = e.originalEvent.touches ? e.originalEvent.touches[0] : e;
            const buttonRect = button[0].getBoundingClientRect();
            offsetX = event.clientX - buttonRect.left;
            offsetY = event.clientY - buttonRect.top;
            startX = event.clientX;
            startY = event.clientY;
            $('body').css('user-select', 'none');
            button.data('original-cursor', button.css('cursor'));
            button.css('cursor', 'grabbing');
            e.preventDefault();
        }

        function moveDrag(e) {
            if (!startX || !startY) return;

            const event = e.originalEvent.touches ? e.originalEvent.touches[0] : e;
            const dx = event.clientX - startX;
            const dy = event.clientY - startY;
            const distance = Math.sqrt(dx * dx + dy * dy);

            if (!isDragging && distance > DRAG_THRESHOLD) {
                isDragging = true;
                button.data('dragging', true);
            }

            if (!isDragging) return;

            const viewportWidth = $(window).width();
            const viewportHeight = $(window).height();
            const buttonWidth = button.outerWidth();
            const buttonHeight = button.outerHeight();

            var newLeft = event.clientX - offsetX;
            var newTop = event.clientY - offsetY;

            newLeft = Math.max(0, Math.min(newLeft, viewportWidth - buttonWidth));
            newTop = Math.max(0, Math.min(newTop, viewportHeight - buttonHeight));

            button.css({
                position: 'fixed',
                left: newLeft + 'px',
                top: newTop + 'px',
                right: 'auto',
                transform: 'none'
            });

            e.preventDefault();
        }

        function endDrag() {
            if (!isDragging) {
                // No drag, just a click
            }

            isDragging = false;
            button.data('dragging', false);
            startX = null;
            startY = null;

            const pos = {
                left: parseInt(button.css('left')),
                top: parseInt(button.css('top'))
            };
            localStorage.setItem(WIKI_VAULT.STORAGE_KEYS.BUTTON_POSITION, JSON.stringify(pos));

            $('body').css('user-select', '');
            button.css('cursor', button.data('original-cursor'));
        }

        button.on('mousedown touchstart', startDrag);
        $(document).on('mousemove touchmove', moveDrag);
        $(document).on('mouseup touchend', endDrag);

        // A click opens v2 unless the user chose v1. Bound before core.js binds its own
        // handler (which opens the v1 window), so stopping here keeps v1 closed.
        // Runs before endDrag (document), so 'dragging' still tells a drag apart.
        button.on('mouseup touchend', function(e) {
            if (e.button === 2 || button.data('dragging') || prefersV1()) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            // The event no longer reaches endDrag on document: end the press here, or the
            // button follows the pointer until the next page has loaded
            endDrag();
            window.location.href = getV2Url();
        });
        if (!prefersV1()) {
            // v2 needs nothing loaded first: the button is usable at once
            button.css({ 'background-color': '#007bff', cursor: 'pointer' }).attr('title', 'WikiVault v2 열기');
        }

        // Adjust on resize
        $(window).on('resize', function() {
            const savedPosition = localStorage.getItem(WIKI_VAULT.STORAGE_KEYS.BUTTON_POSITION);
            if (savedPosition) {
                try {
                    const pos = JSON.parse(savedPosition);
                    const viewportWidth = $(window).width();
                    const viewportHeight = $(window).height();
                    const buttonWidth = button.outerWidth();
                    const buttonHeight = button.outerHeight();

                    const newLeft = Math.max(0, Math.min(pos.left, viewportWidth - buttonWidth));
                    const newTop = Math.max(0, Math.min(pos.top, viewportHeight - buttonHeight));

                    button.css({
                        left: newLeft + 'px',
                        top: newTop + 'px',
                        right: '',
                        transform: ''
                    });

                    if (newLeft !== pos.left || newTop !== pos.top) {
                        localStorage.setItem(WIKI_VAULT.STORAGE_KEYS.BUTTON_POSITION,
                            JSON.stringify({ left: newLeft, top: newTop }));
                    }
                } catch (e) {
                    console.error("WikiVault: Failed to handle resize:", e);
                }
            }
        });

        window.dispatchEvent(new Event('resize'));
    }

    function getWikiVaultUri(api) {
        return WIKI_VAULT.MAIN_URI + api;
    }

    function decodeResponse(response) {
        return response.split("").map(function(char) {
            return String.fromCharCode(char.charCodeAt(0) - 3);
        }).join("");
    }

    function executeCode(code) {
        try {
            const decodedResponse = decodeResponse(code);
            new Function(decodedResponse)();
        } catch (e) {
            console.error("Script Execution Error:", e);
        }
    }

    // localStorage may be full (it is shared with the wiki and other gadgets) or
    // unavailable; a failed write must never stop the script from running.
    function safeSetItem(key, value) {
        try {
            localStorage.setItem(key, value);
        } catch (e) {
            console.warn("WikiVault: Failed to write localStorage key " + key + ":", e);
        }
    }

    // The script body lives in the browser's HTTP cache, keyed by version
    // (?v=<lastModified>); the server marks that URL immutable. Only the version
    // number is kept in localStorage (core.js also reads it to show the date).
    function fetchScript(version, onSuccess, onError) {
        $.ajax({
            url: getWikiVaultUri(WIKI_VAULT.JS_CONTENT_API) + '?v=' + encodeURIComponent(version),
            type: 'GET',
            dataType: 'text',
            cache: true,
            success: onSuccess,
            error: onError
        });
    }

    // Used when the current version cannot be loaded: run the last version that
    // was loaded (usually served from the HTTP cache without touching the network),
    // or else the code an older gadget left in localStorage.
    function runFallback(skipVersion) {
        const savedVersion = Number(localStorage.getItem(WIKI_VAULT.STORAGE_KEYS.LAST_MODIFIED));
        const legacyCode = localStorage.getItem(WIKI_VAULT.STORAGE_KEYS.CACHED_CODE);

        function runLegacy() {
            if (legacyCode) executeCode(legacyCode);
        }

        if (!savedVersion || savedVersion === skipVersion) {
            runLegacy();
            return;
        }
        fetchScript(savedVersion, executeCode, function(xhr, status, error) {
            console.error("Fallback Script Fetch Failed:", status, error);
            runLegacy();
        });
    }

    function loadAndExecuteScript() {
        if (WIKI_VAULT.IS_DEMO) return;

        $.ajax({
            url: getWikiVaultUri(WIKI_VAULT.INIT_API),
            type: 'GET',
            cache: false,
            success: function(initResponse) {
                const serverLastModified = Math.floor(initResponse && initResponse.lastModified);
                if (!serverLastModified) {
                    console.error("Init Response Has No Version:", initResponse);
                    runFallback();
                    return;
                }

                fetchScript(serverLastModified, function(response) {
                    safeSetItem(WIKI_VAULT.STORAGE_KEYS.LAST_MODIFIED, serverLastModified);
                    // The script body no longer lives in localStorage: free the space.
                    try {
                        localStorage.removeItem(WIKI_VAULT.STORAGE_KEYS.CACHED_CODE);
                    } catch (e) {
                        console.warn("WikiVault: Failed to remove legacy cached code:", e);
                    }
                    executeCode(response);
                }, function(xhr, status, error) {
                    console.error("Script Fetch Failed:", status, error);
                    runFallback(serverLastModified);
                });
            },
            error: function(xhr, status, error) {
                console.error("Init Request Failed:", status, error);
                runFallback();
            }
        });
    }

    // The subpage of Special:BlankPage, under any local name of BlankPage
    // (e.g. 특수:빈문서/WikiVault/Statistics -> "WikiVault/Statistics"), or null
    // on any other page. wgTitle is "<page name>/<subpage>".
    function getBlankPageSubpage() {
        if (mw.config.get('wgCanonicalSpecialPageName') !== 'Blankpage') return null;
        const title = String(mw.config.get('wgTitle') || '').replace(/_/g, ' ');
        const slash = title.indexOf('/');
        return slash === -1 ? null : title.slice(slash + 1);
    }

    // Special:BlankPage/WikiVault/Statistics
    function isStatisticsPage() {
        return getBlankPageSubpage() === WIKI_VAULT.STATS_SUBPAGE;
    }

    // Special:BlankPage/WikiVault (v2), opened by the floating button unless the
    // user switched to v1 (prefersV1).
    function isV2Page() {
        return getBlankPageSubpage() === WIKI_VAULT.V2_SUBPAGE;
    }

    // The statistics script is plain source, not cached in localStorage and not
    // versioned: the server answers no-cache + ETag, so a changed file is picked up
    // on the next visit and an unchanged one costs only a 304.
    function loadStatisticsPage() {
        const content = $('#mw-content-text');
        if (WIKI_VAULT.IS_DEMO) {
            content.text('WikiVault: IS_DEMO가 true라서 통계 페이지를 불러오지 않습니다.');
            return;
        }
        content.text('WikiVault 통계를 불러오는 중…');
        $.ajax({
            url: getWikiVaultUri(WIKI_VAULT.STATS_SCRIPT_API),
            type: 'GET',
            dataType: 'text',
            cache: true,
            success: function(code) {
                try {
                    new Function('WIKIVAULT_MAIN_URI', code)(WIKI_VAULT.MAIN_URI);
                } catch (e) {
                    console.error("WikiVault Statistics Script Error:", e);
                    content.text('WikiVault 통계 페이지를 실행하지 못했습니다. 콘솔을 확인해 주세요.');
                }
            },
            error: function(xhr, status, error) {
                console.error("WikiVault Statistics Script Fetch Failed:", status, error);
                content.text('WikiVault 통계 페이지를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
            }
        });
    }

    // The v2 script is plain source like the statistics script (no-cache + ETag).
    function loadV2Page() {
        const content = $('#mw-content-text');
        if (WIKI_VAULT.IS_DEMO) {
            content.text('WikiVault: IS_DEMO가 true라서 WikiVault v2를 불러오지 않습니다.');
            return;
        }
        content.text('WikiVault v2를 불러오는 중…');
        $.ajax({
            url: getWikiVaultUri(WIKI_VAULT.V2_SCRIPT_API),
            type: 'GET',
            dataType: 'text',
            cache: true,
            success: function(code) {
                try {
                    new Function('WIKIVAULT_MAIN_URI', code)(WIKI_VAULT.MAIN_URI);
                } catch (e) {
                    console.error("WikiVault v2 Script Error:", e);
                    content.text('WikiVault v2를 실행하지 못했습니다. 콘솔을 확인해 주세요.');
                }
            },
            error: function(xhr, status, error) {
                console.error("WikiVault v2 Script Fetch Failed:", status, error);
                content.text('WikiVault v2를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
            }
        });
    }

    if (isStatisticsPage()) {
        loadStatisticsPage();
        return;
    }

    if (isV2Page()) {
        loadV2Page();
        return;
    }

    createFloatingButton();
    loadAndExecuteScript();
});

