/* ==========================================================================
   Credit Card Dashboard section
   - Desktop / tablet: two synchronised Swipers (card + payment summary)
   - Mobile: card emerging from a pouch, driven by GSAP timelines
   - Custom accessible "Select Card" listbox (revealed on upward scroll on mobile)
   - Dynamic combined-credit-limit progress bar
   - Accessible tooltip / toggletip
   Dependencies (optional, degrade gracefully): Swiper 11, GSAP 3.
   Data: set window.CC_DASHBOARD_DATA before this script runs (backend / admin
   panel), or call window.ccDashboard.updateCreditLimit(...) later.
   ========================================================================== */
(function () {
    'use strict';

    var root = document.querySelector('[data-cc-dash]');
    if (!root) {
        return;
    }

    /* ----------------------------------------------------------------------
       Card content
       The cards are written in index.html, inside
       <template data-cc-cards> (one <div data-cc-card> per card).
       A backend can still pass window.CC_DASHBOARD_DATA instead.
       ---------------------------------------------------------------------- */
    // Used when a card block leaves out its logo / artwork paths.
    var DEFAULT_PATTERN = {
        desktop: 'img/dashboard/desktop-card-forground-transparent-img.png',
        mobile: 'img/dashboard/mobile-card-forground-transparent-img.png'
    };

    var DEFAULT_LOGO = 'img/dashboard/desktop-card-forground-logo.png';

    // Fallback for the combined limit when neither the backend nor the HTML
    // gives one (the HTML values in [data-cc-limit-*] normally win).
    var SAMPLE_DATA = {
        combinedLimit: { total: 300000, available: 150000, utilized: 150000 }
    };

    /** Reads the card blocks written in the HTML into card objects. */
    function readCardsFromHtml() {
        var tpl = root.querySelector('template[data-cc-cards]');
        var scope = tpl && (tpl.content || tpl);
        if (!scope) { return []; }

        var text = function (box, name) {
            var n = box.querySelector('[data-field="' + name + '"]');
            return n ? n.textContent.replace(/\s+/g, ' ').trim() : '';
        };
        var link = function (box, name) {
            var n = box.querySelector('[data-field="' + name + '"]');
            return n ? (n.getAttribute('href') || '#') : '#';
        };

        return Array.prototype.map.call(scope.querySelectorAll('[data-cc-card]'), function (box) {
            var offerBox = box.querySelector('[data-field="offer"]');
            var gradient = (box.getAttribute('data-gradient') || '')
                .split(',').map(function (s) { return s.trim(); }).filter(Boolean);

            return {
                id: box.getAttribute('data-cc-card'),
                // extra classes on the block (e.g. cc-card--light) go onto the card
                className: (box.getAttribute('class') || '').trim(),
                name: text(box, 'name'),
                last4: text(box, 'last4'),
                logo: box.getAttribute('data-logo') || DEFAULT_LOGO,
                pattern: {
                    desktop: box.getAttribute('data-pattern-desktop') || DEFAULT_PATTERN.desktop,
                    mobile: box.getAttribute('data-pattern-mobile') || DEFAULT_PATTERN.mobile
                },
                gradient: gradient,
                gradientAngle: box.getAttribute('data-gradient-angle'),
                mobileColor: box.getAttribute('data-mobile-color') || '',
                linkColor: box.getAttribute('data-link-color') || '',
                limitUtilized: text(box, 'limitUtilized'),
                cardLimit: text(box, 'cardLimit'),
                modifyLimitUrl: link(box, 'modifyLimitUrl'),
                minDue: text(box, 'minDue'),
                totalDue: text(box, 'totalDue'),
                totalDueInfo: text(box, 'totalDueInfo'),
                remainingDue: text(box, 'remainingDue'),
                dueDate: text(box, 'dueDate'),
                statementDate: text(box, 'statementDate'),
                statementUrl: link(box, 'statementUrl'),
                payEmiUrl: link(box, 'payEmiUrl'),
                payNowUrl: link(box, 'payNowUrl'),
                offer: offerBox ? {
                    highlight: text(offerBox, 'highlight'),
                    text: text(offerBox, 'text'),
                    sub: text(offerBox, 'sub'),
                    cta: text(offerBox, 'cta'),
                    url: link(offerBox, 'url')
                } : null
            };
        });
    }

    var DATA = (window.CC_DASHBOARD_DATA && Array.isArray(window.CC_DASHBOARD_DATA.cards))
        ? window.CC_DASHBOARD_DATA
        : { cards: readCardsFromHtml() };

    var CARDS = DATA.cards.filter(function (c) { return c && c.id; });
    if (!CARDS.length) {
        return;
    }

    /* ----------------------------------------------------------------------
       Environment helpers
       ---------------------------------------------------------------------- */
    var gsap = window.gsap || null;
    if (!gsap) { root.classList.add('cc-no-gsap'); }
    var mqMobile = window.matchMedia('(max-width: 767px)');
    var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    var reduceMotion = function () { return mqReduce.matches; };
    var isMobile = function () { return mqMobile.matches; };

    var $ = function (sel, ctx) { return (ctx || root).querySelector(sel); };
    var $$ = function (sel, ctx) { return Array.prototype.slice.call((ctx || root).querySelectorAll(sel)); };

    function onMQChange(mq, fn) {
        if (typeof mq.addEventListener === 'function') {
            mq.addEventListener('change', fn);
        } else if (typeof mq.addListener === 'function') {
            mq.addListener(fn);
        }
    }

    function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) { node.className = className; }
        if (text !== undefined && text !== null) { node.textContent = text; }
        return node;
    }

    function safeId(str) {
        return String(str).replace(/[^a-zA-Z0-9_-]/g, '-');
    }

    function toNumber(value) {
        if (value === null || value === undefined || value === '') { return null; }
        var n = typeof value === 'number' ? value : parseFloat(String(value).replace(/[^0-9.-]/g, ''));
        return isFinite(n) ? n : null;
    }

    var fmt2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    var fmt0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

    /** ₹1,50,000.00 */
    function inr(value) {
        var n = toNumber(value);
        return '₹' + fmt2.format(n === null ? 0 : n);
    }

    /** ₹ 2,438 or ₹ 34,116.81 (decimals only when needed) */
    function inrAuto(value, spaced) {
        var n = toNumber(value);
        if (n === null) { return '—'; }
        var s = Math.round(n) === n ? fmt0.format(n) : fmt2.format(n);
        return '₹' + (spaced ? ' ' : '') + s;
    }

    var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    function parseDate(iso) {
        var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
        if (!m) { return null; }
        return { y: m[1], m: MONTHS[parseInt(m[2], 10) - 1], d: m[3] };
    }

    function dateLong(iso) {   // 23 Oct 2026
        var p = parseDate(iso);
        return p && p.m ? p.d + ' ' + p.m + ' ' + p.y : String(iso || '');
    }

    function dateDash(iso) {   // 25-Sep-2023
        var p = parseDate(iso);
        return p && p.m ? p.d + '-' + p.m + '-' + p.y : String(iso || '');
    }

    // A gradient stop is "#hex" or "#hex 52%" (admin-panel friendly, validated).
    var STOP_RE = /^#[0-9a-f]{3,8}(\s+\d{1,3}(\.\d+)?%)?$/i;
    var HEX_RE = /^#[0-9a-f]{3,8}$/i;

    function gradientStops(card) {
        return (Array.isArray(card.gradient) ? card.gradient : [])
            .map(function (s) { return String(s).trim(); })
            .filter(function (s) { return STOP_RE.test(s); });
    }

    function stopColors(card) {
        return gradientStops(card).map(function (s) { return s.split(/\s+/)[0]; });
    }

    /**
     * Card background from data: any number of stops + angle (desktop), and an
     * optional flat `mobileColor` (the mobile design uses a solid colour).
     */
    function applyGradient(node, card) {
        var stops = gradientStops(card);
        var colors = stopColors(card);
        if (colors.length) {
            node.style.setProperty('--cc-g1', colors[0]);
            node.style.setProperty('--cc-g2', colors[colors.length - 1]);
            var angle = toNumber(card.gradientAngle);
            node.style.setProperty('--cc-card-bg', 'linear-gradient(' + (angle !== null ? angle : 160) + 'deg, ' +
                (stops.length > 1 ? stops.join(', ') : stops[0] + ', ' + stops[0]) + ')');
        }
        if (card.mobileColor && HEX_RE.test(String(card.mobileColor))) {
            node.style.setProperty('--cc-card-solid', String(card.mobileColor));
        }
        // optional per-card link colour, for card colours the default fails on
        if (card.linkColor && HEX_RE.test(String(card.linkColor))) {
            node.style.setProperty('--cc-link', String(card.linkColor));
        }
    }

    function cardLabel(card) {
        return card.name + ' card ending ' + card.last4;
    }

    function chevron(size) {
        var ns = 'http://www.w3.org/2000/svg';
        var svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('width', size || 6);
        svg.setAttribute('height', (size || 6) * 1.6);
        svg.setAttribute('viewBox', '0 0 6 10');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        var path = document.createElementNS(ns, 'path');
        path.setAttribute('d', 'M1 1l4 4-4 4');
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', 'currentColor');
        path.setAttribute('stroke-width', '1.8');
        path.setAttribute('stroke-linecap', 'round');
        path.setAttribute('stroke-linejoin', 'round');
        svg.appendChild(path);
        return svg;
    }

    /** Hide / show a slide for assistive tech and keyboard users. */
    function setInteractive(node, on) {
        if (!node) { return; }
        if (on) {
            node.removeAttribute('aria-hidden');
            node.inert = false;
            node.removeAttribute('inert');
        } else {
            node.setAttribute('aria-hidden', 'true');
            node.inert = true;
            node.setAttribute('inert', '');
        }
    }

    /* ----------------------------------------------------------------------
       Rendering (DOM API only, no innerHTML with data)
       ---------------------------------------------------------------------- */
    function renderCard(card, view) {
        var c = el('div', 'cc-card');
        if (card.className) {
            String(card.className).split(/\s+/).forEach(function (cls) {
                if (/^[a-zA-Z][\w-]*$/.test(cls)) { c.classList.add(cls); }
            });
        }
        applyGradient(c, card);

        var heading = el('h3', 'cc-sr-only', cardLabel(card));
        c.appendChild(heading);

        // 1. Foreground image: each card supplies its own artwork per view
        //    (pattern.desktop / pattern.mobile); decorative, so alt="".
        var pattern = card.pattern || DEFAULT_PATTERN;
        var patternSrc = pattern[view];
        if (patternSrc) {
            var pat = el('img', 'cc-card__pattern');
            pat.src = patternSrc;
            pat.alt = '';
            pat.decoding = 'async';
            pat.addEventListener('error', function () { pat.hidden = true; });
            c.appendChild(pat);
        }

        // 2. Logo image, same position and size on every card. Decorative: the
        //    card's name is already given by the visually-hidden heading above.
        var logo = el('img', 'cc-card__logo');
        logo.src = card.logo || DEFAULT_LOGO;
        logo.alt = '';
        logo.width = 121;
        logo.height = 18;
        logo.decoding = 'async';
        c.appendChild(logo);

        var num = el('p', 'cc-card__num');
        num.setAttribute('aria-hidden', 'true');
        num.textContent = '** ' + card.last4;
        c.appendChild(num);

        var limit = el('div', 'cc-card__limit');
        limit.appendChild(el('span', 'cc-card__limit-label', 'Limit Utilized:'));
        var amt = view === 'mobile'
            ? inr(card.limitUtilized) + ' (of ' + inrAuto(card.cardLimit) + ')'
            : inrAuto(card.limitUtilized) + ' (of ' + inrAuto(card.cardLimit) + ')';
        limit.appendChild(el('span', 'cc-card__limit-amt', amt));
        var link = el('a', 'cc-card__link', 'Modify Spend Limit');
        link.href = card.modifyLimitUrl || '#';
        var linkSr = el('span', 'cc-sr-only', ' for ' + cardLabel(card));
        link.appendChild(linkSr);
        limit.appendChild(link);
        c.appendChild(limit);

        return c;
    }

    function renderTip(card, view, text) {
        var wrap = el('span', 'cc-tip');
        var id = 'cc-tip-' + view + '-' + safeId(card.id);
        var btn = el('button', 'cc-tip__trigger');
        btn.type = 'button';
        btn.setAttribute('aria-describedby', id);
        btn.setAttribute('data-cc-tip', '');
        var img = el('img');
        img.src = 'img/dashboard/i-button.svg';
        img.alt = '';
        img.width = 17;
        img.height = 19;
        btn.appendChild(img);
        btn.appendChild(el('span', 'cc-sr-only', 'About total amount due'));
        var desc = el('span', 'cc-sr-only', text);
        desc.id = id;
        desc.setAttribute('data-cc-tip-text', '');
        wrap.appendChild(btn);
        wrap.appendChild(desc);
        return wrap;
    }

    function renderOffer(card, mode) {
        var offer = card.offer;
        if (!offer) { return null; }

        var icon = el('img', 'cc-offer__icon');
        icon.src = 'img/dashboard/ribbion-forground-img.png';
        icon.alt = '';
        icon.width = 30;
        icon.height = 35;

        var text = el('span', 'cc-offer__text');
        if (offer.highlight) {
            text.appendChild(el('span', 'cc-offer__hl', offer.highlight));
            text.appendChild(document.createTextNode(' '));
        }
        text.appendChild(document.createTextNode(offer.text || ''));
        if (offer.sub) {
            var sub = el('span', 'cc-offer__sub', offer.sub);
            text.appendChild(document.createTextNode(' '));
            text.appendChild(sub);
        }

        if (mode === 'mobile') {
            // Whole ribbon is one link on mobile (large touch target).
            var a = el('a', 'cc-offer');
            a.href = offer.url || '#';
            a.appendChild(icon);
            a.appendChild(text);
            var arrow = el('img', 'cc-offer__arrow');
            arrow.src = 'img/dashboard/ribbon-right-arrow.svg';
            arrow.alt = '';
            arrow.width = 27;
            arrow.height = 27;
            a.appendChild(arrow);
            return a;
        }

        var frag = document.createDocumentFragment();
        frag.appendChild(icon);
        frag.appendChild(text);
        var cta = el('a', 'cc-offer__cta', offer.cta || 'Avail Now');
        cta.href = offer.url || '#';
        cta.appendChild(el('span', 'cc-sr-only', ': ' + (offer.text || '')));
        frag.appendChild(cta);
        return frag;
    }

    function renderSummary(card, view) {
        var wrap = el('div', 'cc-sum');
        wrap.setAttribute('role', 'group');
        wrap.setAttribute('aria-label', 'Payment summary, ' + cardLabel(card));

        var title = el('h3', view === 'mobile' ? 'cc-sum__title cc-sr-only' : 'cc-sum__title', 'Payment Summary:');

        var stmt = el('a', 'cc-sum__stmt');
        stmt.href = card.statementUrl || '#';
        stmt.appendChild(document.createTextNode('Latest Statement Generated On ' + dateDash(card.statementDate)));
        stmt.appendChild(chevron(6));

        if (view === 'desktop') {
            var head = el('div', 'cc-sum__head');
            head.appendChild(title);
            head.appendChild(stmt);
            wrap.appendChild(head);
        } else {
            wrap.appendChild(title);
            var offer = renderOffer(card, 'mobile');
            if (offer) { wrap.appendChild(offer); }
        }

        var dl = el('dl', 'cc-sum__grid');
        var rows = [
            ['Min. Amt. Due:', inrAuto(card.minDue, true)],
            ['Total Amt. Due:', inrAuto(card.totalDue, true), card.totalDueInfo],
            ['Remaining Amt. Due', inrAuto(card.remainingDue, true)],
            ['Payment Due Date:', dateLong(card.dueDate)]
        ];
        rows.forEach(function (r) {
            var cell = el('div', 'cc-sum__cell');
            cell.appendChild(el('dt', 'cc-sum__label', r[0]));
            var dd = el('dd', 'cc-sum__value');
            dd.appendChild(el('span', '', r[1]));
            if (r[2]) { dd.appendChild(renderTip(card, view, r[2])); }
            cell.appendChild(dd);
            dl.appendChild(cell);
        });
        wrap.appendChild(dl);

        if (view === 'mobile') { wrap.appendChild(stmt); }

        var actions = el('div', 'cc-sum__actions');
        var emi = el('a', 'cc-btn cc-btn--emi', 'Pay in EMI');
        emi.href = card.payEmiUrl || '#';
        var pay = el('a', 'cc-btn cc-btn--pay', 'Pay Now');
        pay.href = card.payNowUrl || '#';
        actions.appendChild(emi);
        actions.appendChild(pay);
        wrap.appendChild(actions);

        return wrap;
    }

    var slots = {
        deskCards: $('[data-cc-slot="desk-cards"]'),
        deskContent: $('[data-cc-slot="desk-content"]'),
        mobCards: $('[data-cc-slot="mob-cards"]'),
        mobContent: $('[data-cc-slot="mob-content"]')
    };
    var deskOffer = $('[data-cc-desk-offer]');

    var nodes = { deskCards: [], deskContent: [], mobCards: [], mobContent: [] };

    CARDS.forEach(function (card, i) {
        if (slots.deskCards) {
            var s1 = el('div', 'swiper-slide');
            s1.appendChild(renderCard(card, 'desktop'));
            slots.deskCards.appendChild(s1);
            nodes.deskCards.push(s1);
        }
        if (slots.deskContent) {
            var s2 = el('div', 'swiper-slide');
            s2.appendChild(renderSummary(card, 'desktop'));
            slots.deskContent.appendChild(s2);
            nodes.deskContent.push(s2);
        }
        if (slots.mobCards) {
            var m1 = el('div', 'cc-mcard');
            m1.appendChild(renderCard(card, 'mobile'));
            slots.mobCards.appendChild(m1);
            nodes.mobCards.push(m1);
        }
        if (slots.mobContent) {
            var m2 = el('div', 'cc-mpane');
            m2.appendChild(renderSummary(card, 'mobile'));
            slots.mobContent.appendChild(m2);
            nodes.mobContent.push(m2);
        }
        // Inactive by default; activated by setActive below.
        [nodes.deskCards[i], nodes.deskContent[i], nodes.mobCards[i], nodes.mobContent[i]].forEach(function (n) {
            setInteractive(n, false);
        });
    });

    /* ----------------------------------------------------------------------
       Shared state + announcements
       ---------------------------------------------------------------------- */
    var state = { index: 0 };
    var live = $('[data-cc-live]');
    var announceTimer = null;

    function announce(msg) {
        if (!live) { return; }
        clearTimeout(announceTimer);
        live.textContent = '';
        announceTimer = setTimeout(function () { live.textContent = msg; }, 60);
    }

    var prevBtns = $$('[data-cc-prev]');
    var nextBtns = $$('[data-cc-next]');

    function updateNav() {
        var atStart = state.index <= 0;
        var atEnd = state.index >= CARDS.length - 1;
        var active = document.activeElement;
        var focusLost = false;

        prevBtns.forEach(function (b) {
            if (atStart && b === active) { focusLost = 'prev'; }
            b.disabled = atStart;
        });
        nextBtns.forEach(function (b) {
            if (atEnd && b === active) { focusLost = 'next'; }
            b.disabled = atEnd;
        });

        // Never strand keyboard focus on a button that just became disabled.
        if (focusLost) {
            var group = focusLost === 'prev' ? nextBtns : prevBtns;
            var target = group.filter(function (b) { return b.offsetParent !== null && !b.disabled; })[0];
            if (target) { target.focus(); }
        }

    }

    function updateDeskOffer() {
        if (!deskOffer) { return; }
        while (deskOffer.firstChild) { deskOffer.removeChild(deskOffer.firstChild); }
        var frag = renderOffer(CARDS[state.index], 'desktop');
        if (frag) { deskOffer.appendChild(frag); }
    }

    /**
     * Single entry point for changing the active card.
     * opts.source: 'swiper' | 'nav' | 'select' | 'init'
     */
    function setActive(index, opts) {
        opts = opts || {};
        var next = Math.max(0, Math.min(CARDS.length - 1, index | 0));
        var prev = state.index;
        if (next === prev && opts.source !== 'init') { return; }
        state.index = next;

        tooltip.hide();
        desktop.goTo(next, prev, opts);
        mobile.goTo(next, prev, opts);
        select.sync(next);
        updateNav();
        updateDeskOffer();

        if (opts.source && opts.source !== 'init') {
            announce('Showing ' + cardLabel(CARDS[next]) + ', ' + (next + 1) + ' of ' + CARDS.length);
        }
    }

    prevBtns.forEach(function (b) {
        b.addEventListener('click', function () { setActive(state.index - 1, { source: 'nav' }); });
    });
    nextBtns.forEach(function (b) {
        b.addEventListener('click', function () { setActive(state.index + 1, { source: 'nav' }); });
    });

    /* ----------------------------------------------------------------------
       Desktop: synchronised Swipers + "dip into the pouch" card transition
       - Swiper holds the card slides and the content slides (kept in sync).
       - GSAP drives the card motion: the current card slides right into the
         pouch, then the next card slides out of the pouch to the left
         (the horizontal version of the mobile dip).
       ---------------------------------------------------------------------- */
    var desktop = (function () {
        var cardsEl = $('[data-cc-desk-cards]');
        var contentEl = $('[data-cc-desk-content]');
        var cardsSwiper = null;
        var contentSwiper = null;
        var tl = null;
        var swipeStart = null;
        var CONTENT_SPEED = 600;

        function cardOf(i) {
            var slide = nodes.deskCards[i];
            return slide ? slide.querySelector('.cc-card') : null;
        }

        function allCards() {
            return nodes.deskCards.map(function (s, i) { return cardOf(i); }).filter(Boolean);
        }

        function markActive(i) {
            nodes.deskCards.forEach(function (n, k) { setInteractive(n, k === i); });
            nodes.deskContent.forEach(function (n, k) { setInteractive(n, k === i); });
        }

        function killTimeline() {
            // progress(1) fires the timeline's callbacks (slide swap), so keep a local ref.
            var running = tl;
            tl = null;
            if (running) {
                running.progress(1);
                running.kill();
            }
        }

        /* Simple swipe on the card area (touch laptops / tablets). */
        function onPointerDown(e) {
            if (e.pointerType === 'mouse' && e.button !== 0) { return; }
            swipeStart = { x: e.clientX, y: e.clientY };
        }

        function onPointerUp(e) {
            if (!swipeStart) { return; }
            var dx = e.clientX - swipeStart.x;
            var dy = e.clientY - swipeStart.y;
            swipeStart = null;
            if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
                setActive(state.index + (dx < 0 ? 1 : -1), { source: 'swipe' });
            }
        }

        function onPointerCancel() { swipeStart = null; }

        function init() {
            if (cardsSwiper || !cardsEl || !contentEl) { return; }
            if (typeof window.Swiper !== 'function') {
                // Fallback without Swiper: simple show/hide.
                root.classList.add('cc-no-swiper');
                markActive(state.index);
                nodes.deskCards.forEach(function (n, k) { n.hidden = k !== state.index; });
                nodes.deskContent.forEach(function (n, k) { n.hidden = k !== state.index; });
                return;
            }

            contentSwiper = new window.Swiper(contentEl, {
                effect: 'fade',
                fadeEffect: { crossFade: true },
                speed: reduceMotion() ? 0 : CONTENT_SPEED,
                allowTouchMove: false,
                initialSlide: state.index,
                a11y: { enabled: false },
                watchSlidesProgress: true
            });

            // Slides swap instantly; the visible motion is the GSAP timeline in goTo().
            cardsSwiper = new window.Swiper(cardsEl, {
                effect: 'fade',
                fadeEffect: { crossFade: true },
                speed: 0,
                allowTouchMove: false,
                initialSlide: state.index,
                a11y: { enabled: false },
                watchSlidesProgress: true
            });

            cardsEl.addEventListener('pointerdown', onPointerDown);
            cardsEl.addEventListener('pointerup', onPointerUp);
            cardsEl.addEventListener('pointercancel', onPointerCancel);

            markActive(state.index);
        }

        function destroy() {
            killTimeline();
            if (cardsEl) {
                cardsEl.removeEventListener('pointerdown', onPointerDown);
                cardsEl.removeEventListener('pointerup', onPointerUp);
                cardsEl.removeEventListener('pointercancel', onPointerCancel);
            }
            if (gsap) { gsap.set(allCards(), { clearProps: 'transform' }); }
            if (cardsSwiper) { cardsSwiper.destroy(true, true); cardsSwiper = null; }
            if (contentSwiper) { contentSwiper.destroy(true, true); contentSwiper = null; }
        }

        function swapSlides(next, contentSpeed) {
            if (cardsSwiper.activeIndex !== next) { cardsSwiper.slideTo(next, 0); }
            if (contentSwiper.activeIndex !== next) { contentSwiper.slideTo(next, contentSpeed); }
        }

        function goTo(next, prev) {
            markActive(next);
            if (root.classList.contains('cc-no-swiper')) {
                nodes.deskCards.forEach(function (n, k) { n.hidden = k !== next; });
                nodes.deskContent.forEach(function (n, k) { n.hidden = k !== next; });
                return;
            }
            if (!cardsSwiper || !contentSwiper) { return; }
            killTimeline();

            var oldCard = cardOf(prev);
            var newCard = cardOf(next);
            var animate = gsap && !reduceMotion() && typeof prev === 'number' && prev !== next && oldCard && newCard;

            if (!animate) {
                if (gsap) { gsap.set(allCards(), { clearProps: 'transform' }); }
                swapSlides(next, reduceMotion() ? 0 : CONTENT_SPEED);
                return;
            }

            // Content cross-fades across the whole dip, in parallel with the card.
            contentSwiper.slideTo(next, CONTENT_SPEED);

            tl = gsap.timeline({ onComplete: function () { tl = null; } });

            // 1. Current card slides right, into the pouch.
            tl.to(oldCard, { xPercent: 100, duration: 0.42, ease: 'power2.in' }, 0);

            // 2. Swap slides while both cards are hidden inside the pouch.
            tl.add(function () {
                gsap.set(newCard, { xPercent: 100 });
                swapSlides(next, CONTENT_SPEED);
            }, 0.42);

            // 3. Next card slides out of the pouch, to the left.
            tl.fromTo(newCard, { xPercent: 100 }, { xPercent: 0, duration: 0.6, ease: 'power3.out', immediateRender: false }, 0.42);

            // 4. Park the old (now hidden) card back in place for its next turn.
            tl.set(oldCard, { xPercent: 0 });
        }

        function setSpeed() {
            if (contentSwiper) { contentSwiper.params.speed = reduceMotion() ? 0 : CONTENT_SPEED; }
        }

        return { init: init, destroy: destroy, goTo: goTo, setSpeed: setSpeed };
    })();

    /* ----------------------------------------------------------------------
       Mobile: card emerging from the pouch (GSAP)
       ---------------------------------------------------------------------- */
    var mobile = (function () {
        var tl = null;
        var active = false;

        function show(node, on) {
            if (!node) { return; }
            if (gsap) {
                gsap.set(node, { autoAlpha: on ? 1 : 0, yPercent: on ? 0 : (node.classList.contains('cc-mcard') ? 100 : 0), y: 0 });
            } else {
                node.style.visibility = on ? '' : 'hidden';
            }
        }

        function placeStatic(i) {
            nodes.mobCards.forEach(function (n, k) { show(n, k === i); setInteractive(n, k === i); });
            nodes.mobContent.forEach(function (n, k) { show(n, k === i); setInteractive(n, k === i); });
        }

        function killTimeline() {
            // progress(1) fires onComplete (which nulls `tl`), so keep a local ref.
            var running = tl;
            tl = null;
            if (running) {
                running.progress(1);
                running.kill();
            }
        }

        function init() {
            if (active) { return; }
            active = true;
            placeStatic(state.index);

            // First paint: the active card rises out of the pouch.
            if (gsap && !reduceMotion()) {
                var card = nodes.mobCards[state.index];
                tl = gsap.timeline({ onComplete: function () { tl = null; } });
                tl.fromTo(card, { yPercent: 100 }, { yPercent: 0, duration: 0.8, ease: 'power3.out', delay: 0.15 });
            }
        }

        function destroy() {
            killTimeline();
            active = false;
            if (gsap) {
                gsap.set(nodes.mobCards.concat(nodes.mobContent), { clearProps: 'all' });
            }
        }

        function goTo(next, prev) {
            if (!active) {
                // Keep a11y state right even while the mobile view is hidden.
                nodes.mobCards.forEach(function (n, k) { setInteractive(n, k === next); });
                nodes.mobContent.forEach(function (n, k) { setInteractive(n, k === next); });
                return;
            }
            if (prev === next) { return; } // e.g. boot: keep the intro animation running
            killTimeline();

            var oldCard = nodes.mobCards[prev];
            var newCard = nodes.mobCards[next];
            var oldPane = nodes.mobContent[prev];
            var newPane = nodes.mobContent[next];

            setInteractive(oldCard, false);
            setInteractive(oldPane, false);
            setInteractive(newCard, true);
            setInteractive(newPane, true);

            if (!gsap || reduceMotion() || prev === next) {
                placeStatic(next);
                return;
            }

            // Card and pouch content run in parallel on one timeline.
            tl = gsap.timeline({
                defaults: { overwrite: 'auto' },
                onComplete: function () { tl = null; }
            });

            // 1. Current card sinks into the pouch.
            tl.to(oldCard, { yPercent: 100, duration: 0.42, ease: 'power2.in' }, 0)
              .set(oldCard, { autoAlpha: 0 });

            // 2. Next card emerges from the pouch, with a tiny settle.
            tl.fromTo(newCard,
                { yPercent: 100, autoAlpha: 1, rotation: next > prev ? 1.5 : -1.5 },
                { yPercent: 0, rotation: 0, duration: 0.7, ease: 'back.out(1.15)' },
                0.38);

            // 3. Pouch content cross-fades in sync.
            tl.to(oldPane, { autoAlpha: 0, y: -8, duration: 0.3, ease: 'power1.in' }, 0.05)
              .fromTo(newPane, { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.45, ease: 'power2.out' }, 0.42);
        }

        return { init: init, destroy: destroy, goTo: goTo };
    })();

    /* ----------------------------------------------------------------------
       Custom select (listbox pattern with aria-activedescendant)
       ---------------------------------------------------------------------- */
    var select = (function () {
        var wrap = $('[data-cc-select]');
        var trigger = wrap && $('.cc-select__trigger', wrap);
        var list = wrap && $('[data-cc-select-list]', wrap);
        var current = wrap && $('[data-cc-select-current]', wrap);
        // visible card name + masked number (shown in the mobile bar)
        var currentCard = wrap && $('[data-cc-select-card]', wrap);
        var options = [];
        var open = false;
        var activeIdx = 0;
        var anim = null;

        if (!wrap || !trigger || !list) {
            return { sync: function () {}, close: function () {}, isOpen: function () { return false; }, el: null };
        }

        CARDS.forEach(function (card, i) {
            var li = el('li', 'cc-select__option');
            li.id = 'cc-opt-' + safeId(card.id);
            li.setAttribute('role', 'option');
            li.setAttribute('aria-selected', 'false');
            var sw = el('span', 'cc-select__swatch');
            sw.setAttribute('aria-hidden', 'true');
            var g = stopColors(card);
            if (g[0]) { sw.style.setProperty('--cc-g1', g[0]); }
            if (g.length) { sw.style.setProperty('--cc-g2', g[g.length - 1]); }
            li.appendChild(sw);
            var label = el('span', '', card.name + ' ');
            label.appendChild(el('span', 'cc-select__num', '•• ' + card.last4));
            li.appendChild(label);
            li.setAttribute('aria-label', cardLabel(card));
            li.addEventListener('click', function () { choose(i); });
            li.addEventListener('mousemove', function () { if (activeIdx !== i) { highlight(i); } });
            list.appendChild(li);
            options.push(li);
        });

        function highlight(i) {
            activeIdx = Math.max(0, Math.min(options.length - 1, i));
            options.forEach(function (o, k) { o.classList.toggle('is-active', k === activeIdx); });
            list.setAttribute('aria-activedescendant', options[activeIdx].id);
            var o = options[activeIdx];
            if (o.offsetTop < list.scrollTop) {
                list.scrollTop = o.offsetTop;
            } else if (o.offsetTop + o.offsetHeight > list.scrollTop + list.clientHeight) {
                list.scrollTop = o.offsetTop + o.offsetHeight - list.clientHeight;
            }
        }

        function sync(i) {
            options.forEach(function (o, k) { o.setAttribute('aria-selected', k === i ? 'true' : 'false'); });
            if (current) { current.textContent = ', ' + cardLabel(CARDS[i]); }
            if (currentCard) { currentCard.textContent = CARDS[i].name + ': XXXX XXXX XXXX ' + CARDS[i].last4; }
        }

        function openList(focusIdx) {
            if (open) { return; }
            open = true;
            if (anim) { anim.kill(); }
            list.hidden = false;
            trigger.setAttribute('aria-expanded', 'true');
            highlight(typeof focusIdx === 'number' ? focusIdx : state.index);
            list.focus({ preventScroll: true });
            if (gsap && !reduceMotion()) {
                anim = gsap.fromTo(list, { autoAlpha: 0, y: -6 }, { autoAlpha: 1, y: 0, duration: 0.18, ease: 'power2.out' });
            }
        }

        function close(returnFocus) {
            if (!open) { return; }
            open = false;
            trigger.setAttribute('aria-expanded', 'false');
            list.removeAttribute('aria-activedescendant');
            if (anim) { anim.kill(); }
            var done = function () { list.hidden = true; if (gsap) { gsap.set(list, { clearProps: 'opacity,visibility,transform' }); } };
            if (gsap && !reduceMotion()) {
                anim = gsap.to(list, { autoAlpha: 0, y: -6, duration: 0.14, ease: 'power1.in', onComplete: done });
            } else {
                done();
            }
            if (returnFocus) { trigger.focus(); }
        }

        function choose(i) {
            close(true);
            setActive(i, { source: 'select' });
        }

        trigger.addEventListener('click', function () {
            if (open) { close(false); } else { openList(); }
        });

        trigger.addEventListener('keydown', function (e) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                openList(e.key === 'ArrowUp' ? state.index - 1 : state.index);
            }
        });

        list.addEventListener('keydown', function (e) {
            switch (e.key) {
                case 'ArrowDown': e.preventDefault(); highlight(activeIdx + 1); break;
                case 'ArrowUp': e.preventDefault(); highlight(activeIdx - 1); break;
                case 'Home': e.preventDefault(); highlight(0); break;
                case 'End': e.preventDefault(); highlight(options.length - 1); break;
                case 'Enter':
                case ' ':
                    e.preventDefault(); choose(activeIdx); break;
                case 'Escape':
                    e.preventDefault(); close(true); break;
                case 'Tab':
                    close(false); break;
                default:
                    // Type-ahead on first letter.
                    if (e.key && e.key.length === 1) {
                        var ch = e.key.toLowerCase();
                        for (var k = 1; k <= options.length; k++) {
                            var idx = (activeIdx + k) % options.length;
                            if (CARDS[idx].name.toLowerCase().charAt(0) === ch) { highlight(idx); break; }
                        }
                    }
            }
        });

        document.addEventListener('pointerdown', function (e) {
            if (open && !wrap.contains(e.target)) { close(false); }
        });

        list.addEventListener('focusout', function (e) {
            if (open && e.relatedTarget && !wrap.contains(e.relatedTarget)) { close(false); }
        });

        return { sync: sync, close: close, isOpen: function () { return open; }, el: wrap };
    })();

    /* ----------------------------------------------------------------------
       Mobile: reveal the select bar on upward scroll (GSAP)
       Shown only while scrolling UP *through this section*:
         - the section is on screen (below the fixed header), and
         - its top edge has scrolled up under the header.
       Hidden at the top of the page, when the section's own top is visible,
       when the section is off screen, and on downward scroll.
       ---------------------------------------------------------------------- */
    var scrollReveal = (function () {
        var bar = select.el;
        var header = document.querySelector('.main-header');
        var lastY = window.pageYOffset || 0;
        var shown = false;
        var ticking = false;
        var enabled = false;
        var THRESHOLD = 6;

        function setTop() {
            var top = 0;
            if (header) {
                var pos = window.getComputedStyle(header).position;
                if (pos === 'fixed' || pos === 'sticky') {
                    top = Math.max(0, Math.round(header.getBoundingClientRect().bottom));
                }
            }
            root.style.setProperty('--cc-select-top', top + 'px');
        }

        // Park the bar fully above the viewport (behind any fixed header).
        function hiddenY() {
            var top = parseFloat(root.style.getPropertyValue('--cc-select-top')) || 0;
            return -(top + (bar ? bar.offsetHeight : 0) + 12);
        }

        // Is the section on screen, and has its top scrolled under the header?
        function sectionAllowsBar() {
            var top = parseFloat(root.style.getPropertyValue('--cc-select-top')) || 0;
            var r = root.getBoundingClientRect();
            var vh = window.innerHeight || document.documentElement.clientHeight;
            var inView = r.bottom > top + 40 && r.top < vh;
            var pastTop = r.top < top - 1;
            return inView && pastTop && (window.pageYOffset || 0) > 0;
        }

        function keepForUser() {
            return select.isOpen() || bar.contains(document.activeElement);
        }

        function animate(on) {
            if (!bar || shown === on) { return; }
            shown = on;
            if (gsap) {
                gsap.to(bar, {
                    y: on ? 0 : hiddenY(),
                    duration: reduceMotion() ? 0 : (on ? 0.35 : 0.25),
                    ease: on ? 'power3.out' : 'power2.in',
                    overwrite: true
                });
            } else {
                bar.classList.toggle('is-shown', on);
            }
        }

        function onScroll() {
            if (ticking) { return; }
            ticking = true;
            window.requestAnimationFrame(function () {
                ticking = false;
                if (!enabled) { return; }
                var y = window.pageYOffset || 0;
                var delta = y - lastY;

                // Outside the section (or at the very top): always hide.
                if (!sectionAllowsBar()) {
                    lastY = y;
                    if (bar.contains(document.activeElement)) { return; } // never hide a focused control
                    if (select.isOpen()) { select.close(false); }
                    animate(false);
                    return;
                }

                if (Math.abs(delta) < THRESHOLD) { return; }
                lastY = y;
                if (delta < 0) {
                    animate(true);
                } else if (!keepForUser()) {
                    animate(false);
                }
            });
        }

        function enable() {
            if (!bar || enabled) { return; }
            enabled = true;
            setTop();
            lastY = window.pageYOffset || 0;
            shown = true;
            if (gsap) { gsap.set(bar, { y: hiddenY() }); }
            shown = false;
        }

        function disable() {
            if (!bar) { return; }
            enabled = false;
            shown = false;
            if (gsap) { gsap.set(bar, { clearProps: 'transform' }); }
            bar.classList.remove('is-shown');
        }

        if (bar) {
            window.addEventListener('scroll', onScroll, { passive: true });
            window.addEventListener('resize', function () {
                if (!enabled) { return; }
                setTop();
                if (!shown && gsap) { gsap.set(bar, { y: hiddenY() }); }
            });
            // Keyboard users: tabbing into the bar reveals it (a focused control
            // must never be hidden); leaving it re-applies the visibility rules.
            bar.addEventListener('focusin', function () { if (enabled) { animate(true); } });
            bar.addEventListener('focusout', function (e) {
                if (!enabled || (e.relatedTarget && bar.contains(e.relatedTarget))) { return; }
                window.setTimeout(function () {
                    if (!select.isOpen() && !bar.contains(document.activeElement) && !sectionAllowsBar()) { animate(false); }
                }, 0);
            });
        }

        return { enable: enable, disable: disable };
    })();

    /* ----------------------------------------------------------------------
       Tooltip (single bubble portalled to <body>; text duplicated from the
       visually-hidden description each trigger references via aria-describedby)
       ---------------------------------------------------------------------- */
    var tooltip = (function () {
        var bubble = el('div', 'cc-tooltip');
        bubble.setAttribute('aria-hidden', 'true');
        document.body.appendChild(bubble);

        var owner = null;
        var pinned = false;
        var hideTimer = null;

        function textFor(btn) {
            var id = btn.getAttribute('aria-describedby');
            var desc = id ? document.getElementById(id) : null;
            return desc ? desc.textContent : '';
        }

        function position() {
            if (!owner) { return; }
            var r = owner.getBoundingClientRect();
            var b = bubble.getBoundingClientRect();
            var vw = document.documentElement.clientWidth;
            var vh = document.documentElement.clientHeight;
            var gap = 8;
            var cx = r.left + r.width / 2;

            // Right-aligned to the icon (as in the design), clamped to the viewport.
            var left = cx + 18 - b.width;
            left = Math.max(8, Math.min(left, vw - b.width - 8));
            var top = r.bottom + gap;
            var placement = 'bottom';
            if (top + b.height > vh - 8 && r.top - gap - b.height > 8) {
                top = r.top - gap - b.height;
                placement = 'top';
            }
            bubble.setAttribute('data-placement', placement);
            bubble.style.setProperty('--cc-arrow-x', Math.max(10, Math.min(b.width - 10, cx - left)) + 'px');
            bubble.style.transform = 'translate(' + Math.round(left) + 'px,' + Math.round(top) + 'px)';
        }

        function show(btn, pin) {
            clearTimeout(hideTimer);
            var text = textFor(btn);
            if (!text) { return; }
            if (owner && owner !== btn) { owner.removeAttribute('aria-expanded'); }
            owner = btn;
            pinned = !!pin;
            bubble.textContent = text;
            bubble.classList.add('is-open');
            position();
            if (gsap && !reduceMotion()) {
                gsap.fromTo(bubble, { opacity: 0 }, { opacity: 1, duration: 0.16, ease: 'power1.out', overwrite: true });
            }
        }

        function hide() {
            clearTimeout(hideTimer);
            if (!owner) { return; }
            owner = null;
            pinned = false;
            bubble.classList.remove('is-open');
            if (gsap) { gsap.killTweensOf(bubble); gsap.set(bubble, { clearProps: 'opacity' }); }
        }

        function hideSoon() {
            if (pinned) { return; }
            clearTimeout(hideTimer);
            hideTimer = setTimeout(hide, 150);
        }

        // Event delegation keeps this working for slides rendered later.
        root.addEventListener('mouseover', function (e) {
            var btn = e.target.closest && e.target.closest('[data-cc-tip]');
            if (btn && root.contains(btn) && btn !== owner) { show(btn, false); }
            else if (btn && btn === owner) { clearTimeout(hideTimer); }
        });
        root.addEventListener('mouseout', function (e) {
            var btn = e.target.closest && e.target.closest('[data-cc-tip]');
            if (btn && btn === owner && !btn.contains(e.relatedTarget) && e.relatedTarget !== bubble) { hideSoon(); }
        });
        // WCAG 1.4.13: the bubble itself is hoverable.
        bubble.addEventListener('mouseenter', function () { clearTimeout(hideTimer); });
        bubble.addEventListener('mouseleave', hideSoon);

        root.addEventListener('focusin', function (e) {
            var btn = e.target.closest && e.target.closest('[data-cc-tip]');
            if (btn) { show(btn, false); }
        });
        root.addEventListener('focusout', function (e) {
            var btn = e.target.closest && e.target.closest('[data-cc-tip]');
            if (btn && btn === owner && !pinned) { hide(); }
        });
        root.addEventListener('click', function (e) {
            var btn = e.target.closest && e.target.closest('[data-cc-tip]');
            if (!btn) { return; }
            if (owner === btn && pinned) { hide(); } else { show(btn, true); }
        });

        document.addEventListener('pointerdown', function (e) {
            if (!owner) { return; }
            if (owner.contains(e.target) || bubble.contains(e.target)) { return; }
            hide();
        });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && owner) { hide(); }
        });
        window.addEventListener('resize', function () { if (owner) { position(); } });
        window.addEventListener('scroll', function () { if (owner) { position(); } }, { passive: true });

        return { hide: hide };
    })();

    /* ----------------------------------------------------------------------
       Combined credit limit progress bar
       ---------------------------------------------------------------------- */
    var limitUi = {
        available: $('[data-cc-limit-available]'),
        total: $('[data-cc-limit-total]'),
        bar: $('[data-cc-limit-bar]'),
        fill: $('[data-cc-limit-fill]')
    };

    /**
     * Update the combined limit UI from (backend) data.
     * Any two of total / available / utilized are enough; invalid values are
     * treated as missing and the bar is clamped to 0–100%.
     * @param {{total?: number|string, available?: number|string, utilized?: number|string}} data
     * @returns {{total: number, available: number, utilized: number, percent: number}}
     */
    function updateCreditLimit(data) {
        data = data || {};
        var total = toNumber(data.total);
        var available = toNumber(data.available);
        var utilized = toNumber(data.utilized);

        if (total !== null && total < 0) { total = null; }
        if (utilized === null && total !== null && available !== null) { utilized = total - available; }
        if (available === null && total !== null && utilized !== null) { available = total - utilized; }

        total = total === null ? 0 : total;
        utilized = utilized === null ? 0 : Math.max(0, utilized);
        available = available === null ? 0 : Math.max(0, available);

        var percent = total > 0 ? (utilized / total) * 100 : 0;
        percent = Math.max(0, Math.min(100, isFinite(percent) ? percent : 0));
        var rounded = Math.round(percent * 10) / 10;

        if (limitUi.available) { limitUi.available.textContent = inr(available); }
        if (limitUi.total) { limitUi.total.textContent = inr(total); }
        if (limitUi.fill) { limitUi.fill.style.width = rounded + '%'; }
        if (limitUi.bar) {
            limitUi.bar.setAttribute('aria-valuenow', String(Math.round(percent)));
            limitUi.bar.setAttribute('aria-valuetext',
                Math.round(percent) + '% utilised: ' + inr(utilized) + ' of ' + inr(total) + ', ' + inr(available) + ' available');
        }

        return { total: total, available: available, utilized: utilized, percent: rounded };
    }

    /* ----------------------------------------------------------------------
       Responsive mode switching + reduced motion
       ---------------------------------------------------------------------- */
    function applyMode() {
        select.close(false);
        tooltip.hide();
        if (isMobile()) {
            desktop.destroy();
            mobile.init();
            scrollReveal.enable();
        } else {
            mobile.destroy();
            scrollReveal.disable();
            desktop.init();
            desktop.goTo(state.index);
        }
    }

    /**
     * Read the amounts written in the HTML, e.g. "₹50,000.00" → 50000.
     * Returns null when neither amount can be parsed.
     */
    function readLimitFromHtml() {
        var available = limitUi.available ? toNumber(limitUi.available.textContent) : null;
        var total = limitUi.total ? toNumber(limitUi.total.textContent) : null;
        if (available === null && total === null) { return null; }
        return { total: total, available: available };
    }

    onMQChange(mqMobile, applyMode);
    onMQChange(mqReduce, function () { desktop.setSpeed(); });

    /* ----------------------------------------------------------------------
       Boot
       ---------------------------------------------------------------------- */
    // Combined limit source, in priority order:
    //   1. backend data: window.CC_DASHBOARD_DATA.combinedLimit
    //   2. the values written in the HTML ([data-cc-limit-available] / [data-cc-limit-total])
    //   3. built-in sample data
    var backendLimit = window.CC_DASHBOARD_DATA && window.CC_DASHBOARD_DATA.combinedLimit;
    updateCreditLimit(backendLimit || readLimitFromHtml() || SAMPLE_DATA.combinedLimit);
    state.index = 0;
    applyMode();
    setActive(0, { source: 'init' });
    root.classList.add('is-ready');

    // Public API for backend / admin-panel integration.
    window.ccDashboard = {
        updateCreditLimit: updateCreditLimit,
        goTo: function (indexOrId) {
            var i = typeof indexOrId === 'number'
                ? indexOrId
                : CARDS.map(function (c) { return c.id; }).indexOf(indexOrId);
            if (i >= 0) { setActive(i, { source: 'api' }); }
        },
        getActiveCard: function () { return CARDS[state.index]; }
    };
})();


/* ##########################################################################
   PAGE: Loan on Card (loan-on-card.html)
   Separate feature block in its own IIFE; it exits immediately on pages
   without [data-loc], just as the dashboard block above exits without
   [data-cc-dash].
   ########################################################################## */
/* ==========================================================================
   Loan on Card page
   - Sizes every EMI progress bar from the numbers written in the HTML
     ("<span data-loan-paid>2</span> of <span data-loan-total>8</span> EMIs Paid"),
     so editing those numbers (or rendering them from the backend) is enough.
   - Keeps the "Active Loans (n)" count in step with the loans on the page.
   Everything is scoped to [data-loc]; nothing outside the page content is touched.
   ========================================================================== */
(function () {
    'use strict';

    var root = document.querySelector('[data-loc]');
    if (!root) {
        return;
    }

    function toNumber(value) {
        if (value === null || value === undefined) { return null; }
        var n = parseFloat(String(value).replace(/[^0-9.-]/g, ''));
        return isFinite(n) ? n : null;
    }

    /**
     * Update one loan's progress bar.
     * @param {Element} loan  the [data-loan] article
     * @returns {{paid:number,total:number,percent:number}|null}
     */
    function updateLoanProgress(loan) {
        var bar = loan.querySelector('[data-loan-bar]');
        if (!bar) { return null; }
        var fill = bar.querySelector('.loan__fill');
        var paidEl = loan.querySelector('[data-loan-paid]');
        var totalEl = loan.querySelector('[data-loan-total]');

        var paid = paidEl ? toNumber(paidEl.textContent) : null;
        var total = totalEl ? toNumber(totalEl.textContent) : null;

        // Guard against missing, zero, negative or inconsistent values.
        if (total === null || total <= 0) { total = 0; }
        if (paid === null || paid < 0) { paid = 0; }
        if (total > 0 && paid > total) { paid = total; }

        var percent = total > 0 ? (paid / total) * 100 : 0;
        percent = Math.max(0, Math.min(100, percent));

        if (fill) { fill.style.width = (Math.round(percent * 10) / 10) + '%'; }
        bar.setAttribute('aria-valuemin', '0');
        bar.setAttribute('aria-valuemax', String(total));
        bar.setAttribute('aria-valuenow', String(paid));
        bar.setAttribute('aria-valuetext', paid + ' of ' + total + ' EMIs paid');

        return { paid: paid, total: total, percent: percent };
    }

    function updateAll() {
        var loans = root.querySelectorAll('[data-loan]');
        for (var i = 0; i < loans.length; i++) {
            updateLoanProgress(loans[i]);
        }

        // "Active Loans (n)": count the loan articles in the same section.
        var count = root.querySelector('[data-loc-count]');
        if (count) {
            var group = count.closest('section');
            if (group) {
                count.textContent = String(group.querySelectorAll('.loan').length);
            }
        }
    }

    /* ----------------------------------------------------------------------
       Collapsible loans: [data-loan-collapsible] articles with a
       [data-loan-toggle] button controlling a [data-loan-panel] region.
       Panels are open in the HTML (works without JS); collapsed here on load.
       ---------------------------------------------------------------------- */
    var reduceMotion = window.matchMedia
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : { matches: false };

    function setOpen(loan, open, animate) {
        var btn = loan.querySelector('[data-loan-toggle]');
        var panel = loan.querySelector('[data-loan-panel]');
        if (!btn || !panel) { return; }

        // Finish any running animation first (rapid clicks).
        if (panel._locAnim) { panel._locAnim.cancel(); panel._locAnim = null; }

        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        loan.classList.toggle('is-open', open);

        var canAnimate = animate && !reduceMotion.matches && typeof panel.animate === 'function';

        if (open) {
            panel.hidden = false;
            if (canAnimate) {
                var h = panel.scrollHeight;
                panel._locAnim = panel.animate(
                    [{ height: '0px', opacity: 0 }, { height: h + 'px', opacity: 1 }],
                    { duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
                );
                panel._locAnim.onfinish = function () { panel._locAnim = null; };
            }
        } else if (canAnimate) {
            var from = panel.offsetHeight;
            panel._locAnim = panel.animate(
                [{ height: from + 'px', opacity: 1 }, { height: '0px', opacity: 0 }],
                { duration: 200, easing: 'ease-in' }
            );
            panel._locAnim.onfinish = function () {
                panel._locAnim = null;
                // Only hide if still meant to be closed.
                if (btn.getAttribute('aria-expanded') === 'false') { panel.hidden = true; }
            };
        } else {
            panel.hidden = true;
        }
    }

    var collapsibles = root.querySelectorAll('[data-loan-collapsible]');
    for (var c = 0; c < collapsibles.length; c++) {
        (function (loan) {
            var btn = loan.querySelector('[data-loan-toggle]');
            if (!btn) { return; }
            setOpen(loan, false, false); // collapsed by default
            btn.addEventListener('click', function () {
                setOpen(loan, btn.getAttribute('aria-expanded') !== 'true', true);
            });
        })(collapsibles[c]);
    }

    updateAll();

    // Public hooks for backend integration.
    window.loanOnCard = {
        refresh: updateAll,
        /** Expand or collapse a collapsible loan, e.g. setOpen('loan-a4-title', true) */
        setOpen: function (titleId, open) {
            var title = document.getElementById(titleId);
            var loan = title && title.closest('[data-loan-collapsible]');
            if (loan) { setOpen(loan, !!open, true); }
        }
    };
})();


/* ##########################################################################
   PAGE: Pay Now (pay-now.html)
   Separate feature block in its own IIFE; exits on pages without [data-pn].
   - One radio group (name="payOption") across loans and the credit card.
   - Highlights the account that holds the checked option ("Select" column).
   - The decorative "Select" circle picks that account's first option.
   - "Enter Custom Amount": once chosen the tile becomes the amount field; validated on submit.
   ########################################################################## */
(function () {
    'use strict';

    var root = document.querySelector('[data-pn]');
    if (!root) {
        return;
    }

    var form = root.querySelector('[data-pn-form]');
    var radios = Array.prototype.slice.call(root.querySelectorAll('input[name="payOption"]'));
    var accts = Array.prototype.slice.call(root.querySelectorAll('[data-pn-acct]'));
    var customRow = root.querySelector('[data-pn-custom]');
    var customRadio = customRow ? customRow.querySelector('input[type="radio"]') : null;
    var amountInput = root.querySelector('[data-pn-amount]');
    var errorEl = root.querySelector('#pnCustomErr');
    var statusEl = root.querySelector('[data-pn-status]');
    if (!form || !radios.length) {
        return;
    }

    var fmt0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
    var fmt2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    var fmt = { format: function (n) { return n % 1 ? fmt2.format(n) : fmt0.format(n); } };

    function checkedRadio() {
        for (var i = 0; i < radios.length; i++) {
            if (radios[i].checked) { return radios[i]; }
        }
        return null;
    }

    function setError(msg) {
        if (!errorEl || !amountInput) { return; }
        errorEl.textContent = msg || '';
        if (msg) {
            amountInput.setAttribute('aria-invalid', 'true');
        } else {
            amountInput.removeAttribute('aria-invalid');
        }
    }

    /** Reflect the current choice: active account, custom field state. */
    function sync() {
        var current = checkedRadio();
        accts.forEach(function (acct) {
            acct.classList.toggle('is-active', !!(current && acct.contains(current)));
        });
        if (amountInput) {
            var customOn = !!(current && current === customRadio);
            amountInput.disabled = !customOn;
            if (!customOn) { setError(''); }
        }
    }

    radios.forEach(function (r) {
        r.addEventListener('change', function () {
            sync();
        });
    });

    // Decorative "Select" circle (mouse / touch): choose the account's first option.
    accts.forEach(function (acct) {
        var pick = acct.querySelector('[data-pn-pick]');
        if (!pick) { return; }
        pick.addEventListener('click', function () {
            var first = acct.querySelector('input[name="payOption"]');
            if (!first) { return; }
            first.checked = true;
            first.dispatchEvent(new Event('change', { bubbles: true }));
            first.focus();
        });
    });

    // Custom row: clicking anywhere on it (including the disabled field) selects
    // it. A mouse / touch pick also puts the cursor in the amount field; a
    // keyboard pick (arrow keys / Space, which fire no pointerdown) leaves focus
    // on the radio, so arrowing through the options isn't interrupted
    // (WCAG 3.2.2). Keyboard users reach the field with Tab.
    if (customRow && customRadio) {
        var pointerPick = false;
        customRow.addEventListener('pointerdown', function () { pointerPick = true; });
        customRow.addEventListener('click', function (e) {
            var byPointer = pointerPick;
            pointerPick = false;
            if (e.target === amountInput && !amountInput.disabled) { return; }
            if (!customRadio.checked) {
                customRadio.checked = true;
                customRadio.dispatchEvent(new Event('change', { bubbles: true }));
            }
            if (byPointer && amountInput) {
                // after the label's own default action (which may focus the radio)
                setTimeout(function () { amountInput.focus(); }, 0);
            }
        });
    }

    if (amountInput) {
        amountInput.addEventListener('input', function () {
            if (amountInput.getAttribute('aria-invalid') === 'true') { setError(''); }
        });
    }

    /** Returns the amount to pay, or null (with an error shown) when invalid. */
    function amountFor(radio) {
        if (radio !== customRadio) {
            return parseFloat(radio.getAttribute('data-amount')) || 0;
        }
        var raw = (amountInput.value || '').replace(/[,\s\u20B9]/g, '');
        var max = parseFloat(customRadio.getAttribute('data-max')) || Infinity;
        var n = parseFloat(raw);
        if (!raw) {
            setError('Enter the amount you want to pay.');
        } else if (!/^\d+(\.\d{1,2})?$/.test(raw) || !isFinite(n) || n <= 0) {
            setError('Enter a valid amount, for example 5000 or 5000.50.');
        } else if (n > max) {
            setError('Amount can\u2019t be more than \u20B9' + fmt.format(max) + ' (total outstanding).');
        } else {
            setError('');
            return n;
        }
        amountInput.focus();
        return null;
    }

    form.addEventListener('submit', function (e) {
        e.preventDefault();
        var radio = checkedRadio();
        if (!radio) {
            if (statusEl) { statusEl.textContent = 'Choose an amount to pay.'; }
            radios[0].focus();
            return;
        }
        var amount = amountFor(radio);
        if (amount === null) { return; }

        // Backend integration point: submit the chosen option + amount here
        // (e.g. form.submit() with a real action, or redirect to the gateway).
        var acct = radio.closest('[data-pn-acct]');
        var hd = acct ? acct.querySelector('.pn-acct__hd') : null;
        if (statusEl) {
            statusEl.textContent = 'Proceeding to pay \u20B9' + fmt.format(amount) +
                (hd ? ' for ' + (hd.innerText || hd.textContent).replace(/\s+/g, ' ').trim() : '') + '.';
        }
    });

    /**
     * Pre-select from the link, e.g. pay-now.html?pay=loan-2-emi.
     * The chosen tile moves to the top of its section (and its section to the
     * top of the receipt) in the DOM itself, so visual, keyboard and
     * screen-reader order all match. Unknown values are ignored.
     */
    function preselectFromUrl() {
        var wanted = null;
        try {
            wanted = new URLSearchParams(window.location.search).get('pay');
        } catch (err) {
            return;
        }
        if (!wanted) { return; }
        var target = radios.filter(function (r) { return r.value === wanted; })[0];
        if (!target) { return; }

        target.checked = true;

        var acct = target.closest('[data-pn-acct]');
        var section = acct ? acct.closest('fieldset') : null;
        if (!acct || !section) { return; }

        var firstAcct = section.querySelector('[data-pn-acct]');
        if (firstAcct && firstAcct !== acct) { section.insertBefore(acct, firstAcct); }

        var paper = section.parentElement;
        var firstSection = paper ? paper.querySelector('fieldset') : null;
        if (firstSection && firstSection !== section) { paper.insertBefore(section, firstSection); }
    }

    preselectFromUrl();
    sync();

    /* Desktop and mobile: keep the Proceed / Cancel bar fixed to the bottom of
       the screen until the page scrolls to its own place above the footer. A
       spacer holds that place, so the page doesn't jump when the bar is pinned.
       On desktop the pinned bar takes the spacer's left edge and width, so it
       stays over the content column (not the sidebar). */
    (function pinBar() {
        var bar = root.querySelector('.pn-bar');
        var mq = window.matchMedia ? window.matchMedia('(max-width: 767px)') : null;
        if (!bar || !mq || !('IntersectionObserver' in window)) { return; }

        var spacer = document.createElement('div');
        spacer.className = 'pn-bar-spacer';
        spacer.setAttribute('aria-hidden', 'true');
        bar.parentNode.insertBefore(spacer, bar);

        var below = false;

        function update() {
            var pin = below;
            spacer.style.height = pin ? bar.offsetHeight + 'px' : '';
            if (pin && !mq.matches) {
                var r = spacer.getBoundingClientRect();
                bar.style.left = r.left + 'px';
                bar.style.width = r.width + 'px';
            } else {
                bar.style.left = '';
                bar.style.width = '';
            }
            bar.classList.toggle('is-fixed', pin);
        }

        // The bar's place counts as "reached" only once the whole bar fits above
        // the bottom edge, so the pinned bar and its own place line up exactly.
        var io = null;
        function observe() {
            if (io) { io.disconnect(); }
            var h = bar.offsetHeight || 0;
            io = new IntersectionObserver(function (entries) {
                var e = entries[entries.length - 1];
                below = !e.isIntersecting && e.boundingClientRect.top > 0;
                update();
            }, { rootMargin: '0px 0px -' + h + 'px 0px' });
            io.observe(spacer);
        }

        function refresh() { update(); observe(); }

        observe();
        if (mq.addEventListener) { mq.addEventListener('change', refresh); }
        else if (mq.addListener) { mq.addListener(refresh); }
        window.addEventListener('resize', refresh);
    })();

    window.payNow = {
        /** Currently selected option value and amount (null if invalid / none). */
        getSelection: function () {
            var r = checkedRadio();
            if (!r) { return null; }
            var amount = r === customRadio
                ? parseFloat((amountInput.value || '').replace(/[,\s\u20B9]/g, '')) || null
                : parseFloat(r.getAttribute('data-amount')) || 0;
            return { option: r.value, amount: amount };
        }
    };
})();
