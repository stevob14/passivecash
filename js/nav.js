/**
 * PassiveCash.xyz Seamless Client-Side Navigation & Top Progress Bar
 * - GPU-accelerated top progress bar (#00c805)
 * - Fetch + DOMParser <main> swapping with View Transitions API support
 * - AbortController cancellation for rapid clicks
 * - Clean script/initializer execution & Back/Forward popstate handling
 */
(function () {
    if (window.__pcNavInitialized) return;
    window.__pcNavInitialized = true;

    // Track page-level cleanup callbacks (e.g. window/document listeners)
    const pageCleanups = [];
    window.__pcRegisterCleanup = function (fn) {
        if (typeof fn === 'function') {
            pageCleanups.push(fn);
        }
    };
    function runPageCleanups() {
        while (pageCleanups.length > 0) {
            const fn = pageCleanups.pop();
            try {
                fn();
            } catch (e) {
                console.warn('Cleanup error:', e);
            }
        }
    }

    // Track already-loaded external script URLs to avoid re-declaring top-level lets/consts
    const loadedScripts = new Set();
    document.querySelectorAll('script[src]').forEach(function (s) {
        try {
            loadedScripts.add(new URL(s.getAttribute('src'), window.location.href).href);
        } catch (e) {}
    });

    // --- 1. Top Route Progress Bar ---
    const bar = document.createElement('div');
    bar.id = 'pc-route-progress';
    bar.setAttribute('aria-hidden', 'true');
    bar.style.cssText = [
        'position: fixed',
        'top: 0',
        'left: 0',
        'right: 0',
        'height: 2.5px',
        'z-index: 9999',
        'pointer-events: none',
        'transform-origin: left center',
        'opacity: 0',
        'transform: scaleX(0)',
        'will-change: transform, opacity',
        'background: linear-gradient(90deg, #00a804 0%, #00c805 60%, #4dff52 100%)',
        'box-shadow: 0 0 8px rgba(0, 200, 5, 0.75)'
    ].join(';');
    document.body.appendChild(bar);

    let progress = 0;
    let trickleTimer = null;
    let fadeTimer = null;

    function startProgress() {
        clearInterval(trickleTimer);
        clearTimeout(fadeTimer);

        progress = 0.14;
        bar.style.transition = 'none';
        bar.style.transform = 'scaleX(0.14)';
        bar.style.opacity = '1';
        void bar.offsetWidth; // Force layout

        bar.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease';

        trickleTimer = setInterval(function () {
            const step = progress < 0.5 ? 0.08 : progress < 0.75 ? 0.04 : 0.015;
            progress = Math.min(0.88, progress + step);
            bar.style.transform = 'scaleX(' + progress.toFixed(3) + ')';
        }, 180);
    }

    function finishProgress() {
        clearInterval(trickleTimer);
        trickleTimer = null;

        bar.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease';
        bar.style.transform = 'scaleX(1)';

        fadeTimer = setTimeout(function () {
            bar.style.opacity = '0';
            fadeTimer = setTimeout(function () {
                bar.style.transition = 'none';
                bar.style.transform = 'scaleX(0)';
                progress = 0;
            }, 240);
        }, 140);
    }

    // --- 2. Helpers ---
    function normalizePath(pathname) {
        if (!pathname || pathname === '/index.html') return '/';
        return pathname;
    }

    function updateActiveNavLink(targetUrl) {
        const targetPath = normalizePath(new URL(targetUrl, window.location.href).pathname);
        document.querySelectorAll('#nav-links a').forEach(function (link) {
            const linkPath = normalizePath(new URL(link.getAttribute('href'), window.location.href).pathname);
            if (linkPath === targetPath) {
                link.classList.add('active');
            } else {
                link.classList.remove('active');
            }
        });
    }

    function closeMobileMenu() {
        const navLinks = document.getElementById('nav-links');
        const hamburgerBtn = document.getElementById('hamburger-btn');
        if (navLinks && navLinks.classList.contains('active')) {
            navLinks.classList.remove('active');
            if (hamburgerBtn) {
                hamburgerBtn.classList.remove('active');
                hamburgerBtn.setAttribute('aria-expanded', 'false');
            }
        }
    }

    function scrollAfterSwap(hash) {
        if (hash && hash.length > 1) {
            const target = document.getElementById(hash.substring(1));
            if (target) {
                target.scrollIntoView({ behavior: 'auto' });
                return;
            }
        }
        window.scrollTo(0, 0);
    }

    function loadExternalScript(scriptEl) {
        return new Promise(function (resolve) {
            const srcAttr = scriptEl.getAttribute('src');
            if (!srcAttr) return resolve();

            let resolvedUrl;
            try {
                resolvedUrl = new URL(srcAttr, window.location.href).href;
            } catch (e) {
                return resolve();
            }

            if (loadedScripts.has(resolvedUrl)) {
                return resolve();
            }
            loadedScripts.add(resolvedUrl);

            const s = document.createElement('script');
            s.src = resolvedUrl;
            if (scriptEl.type) s.type = scriptEl.type;
            if (scriptEl.integrity) s.integrity = scriptEl.integrity;
            if (scriptEl.crossOrigin) s.crossOrigin = scriptEl.crossOrigin;
            if (scriptEl.referrerPolicy) s.referrerPolicy = scriptEl.referrerPolicy;
            s.async = false;
            s.onload = resolve;
            s.onerror = resolve;
            document.body.appendChild(s);
        });
    }

    function runInlineScript(scriptEl) {
        if (scriptEl.type === 'application/ld+json') return;
        const code = scriptEl.textContent;
        if (!code || !code.trim()) return;
        // Skip Google Analytics gtag bootstrap
        if (code.includes('window.dataLayer') && code.includes('gtag(')) return;

        const s = document.createElement('script');
        if (scriptEl.type) s.type = scriptEl.type;
        s.textContent = code;
        document.body.appendChild(s);
        s.parentNode.removeChild(s);
    }

    async function executePageScripts(doc, externalScripts, mainInlineScripts) {
        // 1. Execute inline scripts inside <main> immediately (e.g. TradingView skeleton loader)
        for (let i = 0; i < mainInlineScripts.length; i++) {
            runInlineScript(mainInlineScripts[i]);
        }

        // 2. Load external scripts from the fetched body (e.g. Chart.js, calculator.js, tv-market-overview.js)
        for (let i = 0; i < externalScripts.length; i++) {
            await loadExternalScript(externalScripts[i]);
        }

        // 3. Execute inline scripts in <body> outside <main> (e.g. calculator switcher, index directory, RSS feed)
        const bodyScripts = Array.from(doc.body.querySelectorAll('script:not([src])'));
        for (let i = 0; i < bodyScripts.length; i++) {
            const s = bodyScripts[i];
            if (!s.closest('main')) {
                runInlineScript(s);
            }
        }

        // 4. Re-initialize calculator fields if their external scripts were already cached in loadedScripts
        if (typeof window.initInflationCalculator === 'function') {
            window.initInflationCalculator();
        }
        if (typeof window.calculateRebalance === 'function' && document.getElementById('investmentTable')) {
            window.calculateRebalance();
        }
    }

    // --- 3. Navigation Core ---
    let currentController = null;
    let currentPathname = normalizePath(window.location.pathname);

    async function navigateTo(targetUrl, options) {
        const opts = options || {};
        const pushState = opts.pushState !== false;

        if (currentController) {
            currentController.abort();
        }
        currentController = new AbortController();
        const signal = currentController.signal;

        startProgress();
        closeMobileMenu();

        try {
            const response = await fetch(targetUrl, {
                signal: signal,
                credentials: 'same-origin'
            });

            if (!response.ok) {
                throw new Error('HTTP ' + response.status);
            }

            const contentType = response.headers.get('content-type') || '';
            if (contentType && !contentType.includes('text/html')) {
                throw new Error('Non-HTML response');
            }

            const html = await response.text();
            if (signal.aborted) return;

            const doc = new DOMParser().parseFromString(html, 'text/html');
            const newMain = doc.querySelector('main');
            const currentMain = document.querySelector('main');

            if (!newMain || !currentMain) {
                throw new Error('Missing <main> element');
            }

            // Capture all external scripts in <body> before mutating newMain
            const externalScripts = Array.from(doc.body.querySelectorAll('script[src]'));

            // Capture inline scripts inside <main> before DOM swap, strip raw <script> nodes so we run them cleanly
            const mainInlineScripts = Array.from(newMain.querySelectorAll('script:not([src])'));
            mainInlineScripts.forEach(function (s) {
                s.parentNode.removeChild(s);
            });
            // Also remove external <script src> inside newMain so loadExternalScript handles them in order
            Array.from(newMain.querySelectorAll('script[src]')).forEach(function (s) {
                s.parentNode.removeChild(s);
            });

            const performSwap = function () {
                runPageCleanups();
                document.title = doc.title;
                currentMain.replaceWith(document.importNode(newMain, true));
                updateActiveNavLink(targetUrl);

                if (pushState) {
                    window.history.pushState({ url: targetUrl }, '', targetUrl);
                }
                currentPathname = normalizePath(new URL(targetUrl, window.location.href).pathname);

                const parsedUrl = new URL(targetUrl, window.location.href);
                scrollAfterSwap(parsedUrl.hash);
            };

            if (typeof document.startViewTransition === 'function') {
                const transition = document.startViewTransition(performSwap);
                await transition.updateCallbackDone;
            } else {
                performSwap();
            }

            if (signal.aborted) return;

            await executePageScripts(doc, externalScripts, mainInlineScripts);

            if (typeof window.gtag === 'function') {
                window.gtag('event', 'page_view', {
                    page_title: document.title,
                    page_location: window.location.href,
                    page_path: window.location.pathname
                });
            }

            finishProgress();
        } catch (err) {
            if (err && err.name === 'AbortError') {
                return;
            }
            finishProgress();
            window.location.href = targetUrl;
        } finally {
            if (currentController && currentController.signal === signal) {
                currentController = null;
            }
        }
    }

    // Intercept same-origin link clicks
    document.addEventListener('click', function (e) {
        if (e.defaultPrevented) return;
        if (e.button !== 0) return;
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

        const link = e.target.closest('a');
        if (!link) return;

        const rawHref = link.getAttribute('href');
        if (!rawHref) return;
        if (link.hasAttribute('download')) return;

        const targetAttr = link.getAttribute('target');
        if (targetAttr && targetAttr !== '_self') return;

        if (
            rawHref.startsWith('#') ||
            rawHref.startsWith('mailto:') ||
            rawHref.startsWith('tel:') ||
            rawHref.startsWith('javascript:')
        ) {
            return;
        }

        let targetUrl;
        try {
            targetUrl = new URL(link.href, window.location.href);
        } catch (err) {
            return;
        }

        if (targetUrl.origin !== window.location.origin) return;

        const isSamePage =
            normalizePath(targetUrl.pathname) === normalizePath(window.location.pathname) &&
            targetUrl.search === window.location.search;

        // Same-page hash navigation: let browser or page script handle it
        if (isSamePage && targetUrl.hash) {
            return;
        }

        e.preventDefault();
        navigateTo(targetUrl.href, { pushState: targetUrl.href !== window.location.href });
    });

    // Support browser Back/Forward buttons
    window.addEventListener('popstate', function () {
        const nextPathname = normalizePath(window.location.pathname);
        if (nextPathname === currentPathname) {
            // Only the hash changed on the same page
            return;
        }
        navigateTo(window.location.href, { pushState: false });
    });
})();
