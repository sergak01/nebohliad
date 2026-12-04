'use strict';

// Runs in both pages before their own scripts (sandboxed preload, isolated
// world). Jobs:
//  1. Capture the page's MapLibre map and keep its view in sync with the other
//     page (via the main process).
//  2. Dismiss known dialogs/banners that cover the map.
//  3. Page modes from the main process: hide the site UI (HUD), targets only
//     (overlay page: no basemap, transparent), and the site language.

// CSS goes through webFrame.insertCSS: a <style> element would be blocked by
// war-monitor's Content-Security-Policy.
const { contextBridge, ipcRenderer, webFrame } = require('electron');

// --- Dialogs ---------------------------------------------------------------

// ukrainealarm's onboarding / terms while it waits for the user.
const ONBOARDING_SHOWN = '[data-detail-map-onboarding][aria-hidden="false"]';
// ukrainealarm's presence check ("Ви ще на мапі?", since 2026-11-25): its
// modal dialog, and the "Показати цілі" button the site leaves once the
// dialog is closed without the check (it opens the dialog again).
const PRESENCE_DIALOG = 'dialog[data-map-presence-dialog][open]';
const PRESENCE_RESUME = '[data-map-presence-resume]:not([hidden])';

const SITE_RULES = {
  // click / acceptedStorage: the site's safety notices (only after the app's
  // own notice is confirmed). hide / localStorage: promos and UI state.
  'map.war-monitor.org': {
    // The notice comes back daily; the targets panel state is remembered by
    // the site, so presetting it keeps the user's later choice.
    click: ['#wm-notice .notice-accept'],
    acceptedStorage: {},
    hide: [],
    localStorage: { 'wm.panel': 'closed' },
    // The sheet a click on a target opens (its details, close button), on
    // the base map and on the top layer alike.
    modals: ['dialog[open]', '#wm-details:not([hidden])'],
    // Cloudflare Turnstile's overlay: watched (never touched) to tell the user
    // when a check needs them.
    challenge: '.ts-overlay',
    overlayModals: ['#wm-details:not([hidden])'],
    still: [],
    // Shown while the site has no data ("Дані тимчасово недоступні", a
    // technical pause); its title only: the box also has a ticking clock.
    notice: { selector: '#wm-crit', text: '.crit-title' },
    // Style layers that draw targets: icons, trails, track points, routes.
    targetLayers: '^wm-(trail|route|arrows|icons|selected)',
    // The site stores its language and switches live with one button that
    // offers the other language.
    language: {
      storageKey: 'wm.lang',
      switchTo: { en: 'button.key[aria-label="English"]', uk: 'button.key[aria-label="Українська"]' },
    },
    // Stored as wm.theme; switched with buttons that exist only while the
    // "look" panel is open.
    theme: {
      storageKey: 'wm.theme',
      stored: { light: 'light', dark: 'dark' },
      current: () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'),
      switchTo(theme) {
        const look = document.querySelector('.look-key');
        if (!look) return;
        const wasOpen = look.getAttribute('aria-expanded') === 'true';
        if (!wasOpen) look.click();
        document.querySelector(`.look-theme.${theme}`)?.click();
        if (!wasOpen) look.click();
      },
    },
  },
  'map.ukrainealarm.com': {
    // Nothing accepted for the user: the onboarding (key
    // detailMapOnboardingAccepted:v3:main since 2026-11) is now also the
    // site's terms ("do not collect or spread target data … including
    // automatically"), which the user accepts on the site (decided
    // 2026-11-13). It stays visible in map-only mode (modals) and on the top
    // layer (overlayModals, with a toolbar chip that turns "interact" on).
    click: [],
    acceptedStorage: {},
    terms: '[data-detail-map-onboarding]',
    hide: ['.bottom-banner'],
    localStorage: {},
    // Dialogs the user opens (region alert history, help). The history one is
    // modal: while open the rest of the page is inert, so map-only mode must
    // not hide it. Not `.popup`: `.popup.region` is a permanent full-page
    // container, and shown above the map it takes every click.
    // #detail-target-tooltip: the hover card of a target (appended to <body>,
    // so map-only mode would hide it); on the top page it shows with
    // "interact" on.
    modals: ['dialog[open]', '#detail-target-tooltip:not([hidden])', ONBOARDING_SHOWN, PRESENCE_RESUME],
    overlayModals: ['#detail-target-tooltip:not([hidden])', ONBOARDING_SHOWN, PRESENCE_DIALOG, PRESENCE_RESUME],
    // The presence check: when the server answers the targets subscription
    // with `captcha_required`, the site clears its targets, sets
    // html.map-presence-required and opens a modal dialog with a checkbox
    // ("Так, я переглядаю мапу"); ticking it mounts a Cloudflare Turnstile
    // widget, whose answer the site sends itself. The site asks for a person
    // here: Nebohliad never ticks it, never touches the widget and does
    // nothing to keep the check from coming. It only keeps the dialog and
    // the resume button within the user's reach (modals / overlayModals) and
    // says that the site waits (`site-presence` → toolbar chip, stream strip).
    // `waiting`: any of these in the page; `widget`: the check itself is on
    // screen (it draws in its own frame, see "Paint signal").
    presence: {
      waiting: ['html.map-presence-required', PRESENCE_DIALOG, PRESENCE_RESUME],
      widget: `${PRESENCE_DIALOG} [data-map-presence-widget]:not([hidden])`,
    },
    // Animations that map-only mode hides but that run on: paused while
    // hidden. The radar sweep (an endless SVG transform animation in the
    // site's header) made the page restyle and lay itself out ~58 times a
    // second whatever the frame limit (measured 2026-11-17: 16 % of a core
    // in the browser's own rendering, next to 4 % of script).
    still: ['.mapRadarTrigger__sweep'],
    // Shown while the site's target data is paused (map maintenance).
    notice: '#public-target-data-status',
    // Targets only after signing in with Diia.Signature (since 2026-11). The
    // section says whether the sign-in is on and done; its status line
    // ("Авторизуйтеся через Дія.Підпис…", "Підтвердьте запит у застосунку
    // Дія.", …) follows the flow.
    signIn: { selector: 'section.diiaAuthorization', text: '[data-diia-status]' },
    // Targets are DOM markers inside the map container; no style layer is a
    // target except a possible heat layer.
    targetLayers: '(heat|target|cloud)',
    // Ukrainian only: no language switch.
    language: null,
    // Light is a class on <html> plus alarm-theme=light; dark is the default
    // (no stored value). One switch toggles between them.
    theme: {
      storageKey: 'alarm-theme',
      stored: { light: 'light', dark: null },
      current: () => (document.documentElement.classList.contains('light') ? 'light' : 'dark'),
      switchTo: () => document.querySelector('.theme-switcher')?.click(),
    },
  },
};

function presetStorage(values) {
  for (const [key, value] of Object.entries(values || {})) {
    try {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    } catch {
      // Storage can be unavailable; the click rules still apply.
    }
  }
}

// Promo banners and plain UI state: always.
function setupPageCleanup(rules) {
  presetStorage(rules.localStorage);
  if (rules.hide.length) webFrame.insertCSS(`${rules.hide.join(', ')} { display: none !important; }`);
}

// The sites' safety notices (`click`, `acceptedStorage`) are dismissed only
// after the user confirmed the app's own safety notice, which says the same
// (main process: settings.safetyNoticeVersion → page mode `dismissSafety`).
let safetyDismissalOn = false;

function enableSafetyDismissal(rules) {
  if (safetyDismissalOn) return;
  safetyDismissalOn = true;
  presetStorage(rules.acceptedStorage);
  const dismiss = () => {
    for (const selector of rules.click) {
      const el = document.querySelector(selector);
      if (el && el.offsetParent !== null) el.click();
    }
  };
  const start = () => {
    dismiss();
    new MutationObserver(dismiss).observe(document.body, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}

const rules = SITE_RULES[location.hostname];
if (rules) setupPageCleanup(rules);

// The site's own notice about its target data (e.g. ukrainealarm: "Ми
// оновлюємо карту. Відображення цілей буде відновлено найближчим часом.";
// war-monitor: "Дані тимчасово недоступні"). The rule is a selector, or
// { selector, text } to take the text from an element inside it.
// Map-only mode hides it, so its text goes to main, which shows it in the
// toolbar and the stream. Checked every few seconds; only changes are sent.
const SITE_NOTICE_MS = 3000;

function watchSiteNotice(rule) {
  const selector = typeof rule === 'string' ? rule : rule.selector;
  let last;
  const read = () => {
    const el = document.querySelector(selector);
    if (!el || el.hidden || getComputedStyle(el).display === 'none' || !el.getBoundingClientRect().height) return null;
    const source = (rule.text && el.querySelector(rule.text)) || el;
    // textContent: map-only mode makes it visibility:hidden, and innerText
    // skips hidden text.
    return source.textContent.replace(/\s+/g, ' ').trim() || null;
  };
  const check = () => {
    const text = read();
    if (text === last) return;
    last = text;
    ipcRenderer.send('site-notice', text);
  };
  const start = () => {
    check();
    setInterval(check, SITE_NOTICE_MS);
  };
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}

if (rules?.notice) watchSiteNotice(rules.notice);

// Something of the site's that waits for the user, on screen or not, sent to
// main on change: a Cloudflare Turnstile check (war-monitor, 'site-challenge')
// or the site's terms (ukrainealarm's onboarding, 'site-terms'). Only read,
// never touched. Both stay in the page with aria-hidden="true" once done, so
// "waiting" is a rendered element without it.
// A Cloudflare check on screen draws in its own frame, where nothing can be
// watched: while it shows, the page counts as changing (see "Paint signal").
let challengeShown = false;

function watchShown(selector, channel) {
  let last = false;
  const check = () => {
    const el = document.querySelector(selector);
    const on = Boolean(
      el && el.getAttribute('aria-hidden') !== 'true' && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0,
    );
    if (on === last) return;
    last = on;
    if (channel === 'site-challenge') challengeShown = on;
    ipcRenderer.send(channel, on);
  };
  const start = () => {
    check();
    setInterval(check, SITE_NOTICE_MS);
  };
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}

if (rules?.challenge) watchShown(rules.challenge, 'site-challenge');
if (rules?.terms) watchShown(rules.terms, 'site-terms');

// The site's presence check waits for the user (ukrainealarm, `presence`):
// sent to main on change. Only read, never touched. While its widget is on
// screen the page counts as changing, like a Cloudflare check.
let presenceWidgetShown = false;

function watchPresence(rule) {
  // The first reading always goes out: after a page load main may still hold
  // "waiting" from the page before.
  let last;
  const check = () => {
    const on = rule.waiting.some((selector) => document.querySelector(selector));
    presenceWidgetShown = Boolean(on && document.querySelector(rule.widget));
    if (on === last) return;
    last = on;
    ipcRenderer.send('site-presence', on);
  };
  const start = () => {
    check();
    setInterval(check, SITE_NOTICE_MS);
  };
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}

if (rules?.presence) watchPresence(rules.presence);

// A sign-in the site needs before it shows targets (ukrainealarm: Diia).
// Map-only mode hides its button and status, so the status goes to main
// (toolbar chip, stream strip); null once signed in or when the site has no
// sign-in. Only the site's own markup is read.
//
// "Refused" (seen 2026-12-04): the site's server renders the page signed in
// (data-authorized="true", data-expires-at days ahead) and seconds later
// refuses that session its targets; the site's script then marks the section
// not authorized and asks to sign in again, which its server answers with
// "already signed in" and a reload. Told apart by what the page itself says:
// it turns "not authorized" within REFUSED_WITHIN_MS of its load while the
// session it was rendered with has not run out (a page rendered signed out
// has an empty expires-at; checked 2026-12-04). A session that ends, a page
// rendered signed out and a sign-out later in the page's life are a plain
// sign-in.
const REFUSED_WITHIN_MS = 60_000;
const SESSION_LEFT_MS = 60_000;

function watchSignIn(rule) {
  let last;
  let wanted = false; // The section asked for a sign-in at the last look.
  let refused = false;
  const read = () => {
    const el = document.querySelector(rule.selector);
    if (!el || el.dataset.enabled !== 'true' || el.dataset.authorized === 'true') {
      wanted = false;
      refused = false;
      return null;
    }
    // Judged once, when the sign-in is first asked for.
    if (!wanted) {
      wanted = true;
      const sessionLeftMs = Number(el.dataset.expiresAt) * 1000 - Date.now();
      refused = performance.now() < REFUSED_WITHIN_MS && sessionLeftMs > SESSION_LEFT_MS;
    }
    // textContent: the desktop / mobile copies are display:none by turns.
    const status = [...document.querySelectorAll(rule.text)].map((s) => s.textContent.replace(/\s+/g, ' ').trim()).find(Boolean);
    return status || 'sign-in';
  };
  const check = () => {
    const text = read();
    const key = `${refused && text ? 'refused' : ''}|${text}`;
    if (key === last) return;
    last = key;
    ipcRenderer.send('site-sign-in', text, Boolean(refused && text));
  };
  const start = () => {
    check();
    setInterval(check, SITE_NOTICE_MS);
  };
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}

if (rules?.signIn) watchSignIn(rules.signIn);

// --- Map view sync -------------------------------------------------------

// Executed in the page's main world. MapLibre's Map constructor assigns
// `this._mapId`, so a one-shot setter on Object.prototype catches every map
// instance, whether maplibre-gl is a global or bundled into the page.
function installMapSync(sendView, sendReady, sendPainted) {
  // Our marks on the map (location rings and labels, the search pin) sit
  // just above the map canvas and below anything else the site draws over
  // the map: its cards, dialogs and notices (war-monitor's data box is
  // z-index 5; at 999 our ring was drawn on top of it).
  const LOCATIONS_Z = 1;
  const PIN_Z = 2;
  const USER_MOVE_MS = 1500; // Moves this soon after input are the user's (incl. inertia).
  const RENDER_NOTE_MS = 50;
  let renderNotedAt = 0;
  const maps = [];
  let applying = false;

  Object.defineProperty(Object.prototype, '_mapId', {
    configurable: true,
    get() {
      return undefined;
    },
    set(value) {
      Object.defineProperty(this, '_mapId', { value, writable: true, configurable: true, enumerable: true });
      // Called mid-constructor; finish wiring once the map is fully built.
      const map = this;
      if (typeof map.jumpTo === 'function' && typeof map.getContainer === 'function') queueMicrotask(() => onMap(map));
    },
  });

  // The largest visible map is the main one.
  function mainMap() {
    let best = null;
    let bestArea = 0;
    for (const map of maps) {
      const r = map.getContainer().getBoundingClientRect();
      const area = r.width * r.height;
      if (area > bestArea) {
        best = map;
        bestArea = area;
      }
    }
    return best;
  }

  function viewOf(map) {
    const r = map.getContainer().getBoundingClientRect();
    const c = map.getCenter();
    return {
      center: [c.lng, c.lat],
      zoom: map.getZoom(),
      bearing: map.getBearing(),
      pitch: map.getPitch(),
      // Container center in window coordinates; both windows share the same
      // client area, so the receiver can compensate for a different layout.
      cx: r.left + r.width / 2,
      cy: r.top + r.height / 2,
      minZoom: ownLimits.get(map)?.minZoom ?? map.getMinZoom(),
      maxZoom: ownLimits.get(map)?.maxZoom ?? map.getMaxZoom(),
      maxBounds: map.getMaxBounds()?.toArray() ?? null,
    };
  }

  // The page's own zoom limits, before we tighten them to match the other map.
  const ownLimits = new WeakMap();

  // Use the stricter of both maps' zoom limits, so neither map can go where
  // the other cannot follow.
  function matchLimits(map, view) {
    if (!ownLimits.has(map)) ownLimits.set(map, { minZoom: map.getMinZoom(), maxZoom: map.getMaxZoom() });
    const own = ownLimits.get(map);
    const minZoom = Math.max(own.minZoom, view.minZoom);
    const maxZoom = Math.min(own.maxZoom, view.maxZoom);
    if (minZoom <= maxZoom) {
      if (map.getMinZoom() !== minZoom) map.setMinZoom(minZoom);
      if (map.getMaxZoom() !== maxZoom) map.setMaxZoom(maxZoom);
    }
  }

  // The main map's container gets an attribute the HUD CSS keys on.
  function markMainMap() {
    const main = mainMap();
    for (const map of maps) map.getContainer().toggleAttribute('data-nebohliad-main', map === main);
  }

  function onMap(map) {
    maps.push(map);
    markMainMap();
    renderAttribution();
    map.on('styledata', scheduleLayerFilter);
    // A new style (the site's theme switch) drops our alert-area layers.
    map.on('styledata', () => {
      if (alertAreas && map === mainMap() && !map.getSource(AREA_SOURCE)) placeAlertAreas();
    });
    map.on('load', scheduleLayerFilter);
    // The map drew a frame: what the page shows may have changed (see "Paint
    // signal" below). Told at most every RENDER_NOTE_MS; a burst's later
    // frames fall well inside the time the stream waits after a signal.
    map.on('render', () => {
      const now = performance.now();
      if (now - renderNotedAt < RENDER_NOTE_MS) return;
      renderNotedAt = now;
      sendPainted();
    });
    // `user`: the move came right after the user's input on this map (a
    // drag, wheel, touch, double-click, keys, MapLibre's zoom buttons); moves
    // made by code (our commands, the site's own) do not. MapLibre's own
    // originalEvent is not enough: wheel-zoom animation frames carry none.
    let inputAt = 0;
    const markInput = () => {
      inputAt = Date.now();
    };
    const container = map.getContainer();
    const capture = { capture: true, passive: true };
    container.addEventListener('wheel', markInput, capture);
    container.addEventListener('pointermove', (event) => event.buttons && markInput(), capture);
    container.addEventListener('touchmove', markInput, capture);
    container.addEventListener('dblclick', markInput, capture);
    container.addEventListener('keydown', markInput, capture);
    container.addEventListener('click', (event) => event.target?.closest?.('.maplibregl-ctrl') && markInput(), capture);
    map.on('move', () => {
      if (map !== mainMap()) return;
      placePin();
      placeDemoTarget();
      placeLocations();
      if (!applying) sendView({ ...viewOf(map), user: Date.now() - inputAt < USER_MOVE_MS });
    });
    map.on('resize', () => {
      markMainMap();
      placePin();
      placeDemoTarget();
      placeLocations();
    });
    const ready = () => sendReady();
    if (map.loaded()) ready();
    else map.once('load', ready);
  }

  function setView(view) {
    const map = mainMap();
    if (!map) return false;
    const r = map.getContainer().getBoundingClientRect();
    applying = true;
    try {
      matchLimits(map, view);
      map.jumpTo({ center: view.center, zoom: view.zoom, bearing: view.bearing, pitch: view.pitch });
      // Shift so the source center lands on the same window pixel here.
      const dx = r.left + r.width / 2 - view.cx;
      const dy = r.top + r.height / 2 - view.cy;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        map.jumpTo({ center: map.unproject([r.width / 2 + dx, r.height / 2 + dy]) });
      }
    } finally {
      applying = false;
    }
    // If this map clamped the view (zoom limits, max bounds), send the actual
    // view back once so the source snaps to it instead of drifting apart.
    const p = map.project(view.center);
    const clamped =
      Math.abs(map.getZoom() - view.zoom) > 1e-6 ||
      Math.abs(r.left + p.x - view.cx) > 1 ||
      Math.abs(r.top + p.y - view.cy) > 1;
    if (clamped && !view.bounce) sendView({ ...viewOf(map), bounce: true });
    return true;
  }

  // Re-sent on request (realign, resize): `echo` tells main it is not a move.
  function emitView() {
    const map = mainMap();
    if (map) sendView({ ...viewOf(map), echo: true });
  }

  // Animated move requested by the user (search). Its move events are
  // synced to the other map like any other move.
  function runCommand(command) {
    const map = mainMap();
    if (!map) return;
    // Following a target (follow.js): centered on the location, zoomed from
    // "the whole circle in view" (closeness 0) to as close as this map goes
    // (1), but never so close that `keep` (the target) leaves the view.
    if (command.follow) {
      const { center, bbox, keep, closeness } = command.follow;
      const maxZoom = map.getMaxZoom();
      const zoomFor = (box) => Math.min(maxZoom, map.cameraForBounds(box, { padding: 60 })?.zoom ?? map.getZoom());
      const fitZoom = zoomFor(bbox);
      let zoom = fitZoom + (maxZoom - fitZoom) * Math.min(1, Math.max(0, closeness || 0));
      if (keep) zoom = Math.min(zoom, zoomFor(keep));
      map.flyTo({ center, zoom, duration: 800 });
      return;
    }
    // Remote control (stream viewers): steps without animation, since a
    // window hidden in the tray draws ~1 frame/s. `around`: the point in
    // container pixels that stays put while zooming (the streamed area's
    // center), else the map's center.
    if (command.zoomBy) {
      const zoom = Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), map.getZoom() + command.zoomBy));
      map.zoomTo(zoom, { duration: 0, ...(command.around ? { around: map.unproject(command.around) } : {}) });
      return;
    }
    if (command.panBy) {
      map.panBy(command.panBy, { duration: 0 });
      return;
    }
    if (command.bbox) map.fitBounds(command.bbox, { padding: 60, maxZoom: 12, duration: 800 });
    // Restoring a saved view at start-up: no animation.
    else if (command.jump) {
      map.jumpTo({ center: command.center, zoom: command.zoom, bearing: command.bearing ?? map.getBearing(), pitch: command.pitch ?? map.getPitch() });
    } else map.flyTo({ center: command.center, zoom: command.zoom ?? map.getZoom(), duration: 800 });
  }

  // A marker for the searched place, drawn as a plain element in the map
  // container so it does not depend on the page's MapLibre build.
  let pin = null;
  let pinEl = null;

  function setPin(value) {
    pin = value;
    pinEl?.remove();
    pinEl = null;
    const map = mainMap();
    if (!pin || !map) return;
    pinEl = document.createElement('div');
    pinEl.style.cssText = [
      'position:absolute', 'left:0', 'top:0', 'width:14px', 'height:14px', 'margin:-10px 0 0 -10px',
      'border-radius:50%', 'background:#ff2d55', 'border:3px solid #fff', 'pointer-events:none', `z-index:${PIN_Z}`,
      'box-shadow:0 0 0 2px rgba(0,0,0,.7),0 0 14px 5px rgba(255,45,85,.75)',
    ].join(';');
    map.getContainer().appendChild(pinEl);
    placePin();
  }

  function placePin() {
    const map = mainMap();
    if (!pinEl || !map) return;
    const p = map.project(pin.center);
    pinEl.style.transform = `translate(${p.x}px, ${p.y}px)`;
  }

  // The follow demonstration's made-up target (demo.js), base page only:
  // a violet UFO labelled "DEMO", unlike any site's target icon.
  let demoTarget = null;
  let demoEl = null;

  // Built element by element: no innerHTML (a site's Trusted Types policy
  // could refuse it).
  function ufoIcon() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 32 22');
    svg.setAttribute('width', '32');
    svg.setAttribute('height', '22');
    svg.style.cssText = 'position:absolute;margin:-11px 0 0 -16px;overflow:visible;filter:drop-shadow(0 0 1.5px rgba(0,0,0,.8)) drop-shadow(0 0 6px rgba(142,92,255,.9))';
    const shape = (tag, attrs) => {
      const el = document.createElementNS(ns, tag);
      for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
      svg.appendChild(el);
    };
    shape('path', { d: 'M9 12.5a7 7 0 0 1 14 0z', fill: '#d9c9ff', stroke: '#fff', 'stroke-width': '1.5' }); // Dome.
    shape('ellipse', { cx: '16', cy: '14', rx: '15', ry: '5', fill: '#8e5cff', stroke: '#fff', 'stroke-width': '1.5' }); // Saucer.
    for (const cx of [8, 16, 24]) shape('circle', { cx: String(cx), cy: '14.5', r: '1.6', fill: '#fff' }); // Lights.
    return svg;
  }

  function setDemoTarget(value) {
    demoTarget = value?.center ? value : null;
    const map = mainMap();
    if (!demoTarget || !map) {
      demoEl?.remove();
      demoEl = null;
      return;
    }
    if (!demoEl || !demoEl.isConnected) {
      demoEl?.remove();
      demoEl = document.createElement('div');
      demoEl.style.cssText = `position:absolute;left:0;top:0;pointer-events:none;z-index:${PIN_Z}`;
      const mark = ufoIcon();
      const label = document.createElement('div');
      label.style.cssText = [
        'position:absolute', 'transform:translate(-50%,14px)', 'white-space:nowrap', 'padding:1px 6px', 'border-radius:4px',
        'background:#8e5cff', 'color:#fff', 'font:700 11px "Segoe UI",system-ui,sans-serif',
      ].join(';');
      demoEl.append(mark, label);
      map.getContainer().appendChild(demoEl);
    }
    demoEl.lastChild.textContent = demoTarget.label || 'DEMO';
    placeDemoTarget();
  }

  function placeDemoTarget() {
    const map = mainMap();
    if (!demoEl || !demoTarget || !map) return;
    const p = map.project(demoTarget.center);
    demoEl.style.transform = `translate(${p.x}px, ${p.y}px)`;
  }

  // Targets-only mode: hide every style layer whose id does not match
  // `keepPattern` (the basemap, labels, boundaries). Layers added later are
  // caught through 'styledata'.
  let keepPattern = null;
  const ownVisibility = new Map();
  let filterScheduled = false;

  function scheduleLayerFilter() {
    if (!keepPattern || filterScheduled) return;
    filterScheduled = true;
    requestAnimationFrame(() => {
      filterScheduled = false;
      applyLayerFilter();
    });
  }

  // A custom layer draws through its implementation's render (and
  // prerender); muted, those do nothing until it is unmuted. Returns whether
  // anything changed.
  const mutedLayers = new WeakMap(); // implementation -> { render, prerender }

  function muteCustomLayer(layer, mute) {
    const impl = layer.implementation;
    if (!impl) return false;
    const saved = mutedLayers.get(impl);
    if (mute && !saved) {
      mutedLayers.set(impl, { render: impl.render, prerender: impl.prerender });
      impl.render = () => {};
      if (impl.prerender) impl.prerender = () => {};
      return true;
    }
    if (!mute && saved) {
      impl.render = saved.render;
      if (saved.prerender) impl.prerender = saved.prerender;
      mutedLayers.delete(impl);
      return true;
    }
    return false;
  }

  function applyLayerFilter() {
    const map = mainMap();
    // Not isStyleLoaded(): it stays false while sources update, which on a
    // live map is most of the time. Layers exist once the style is parsed.
    let ids;
    try {
      ids = map ? map.getLayersOrder() : [];
    } catch {
      return; // Style not parsed yet; 'styledata' will call again.
    }
    for (const id of ids) {
      const layer = map.getLayer(id);
      // Custom layers (ukrainealarm's alert regions) are muted instead: they
      // throw from setLayoutProperty when shown again, and in MapLibre 5.15
      // setting their `visibility` field no longer hides them (isHidden()
      // stays false; found 2026-10-21, the regions covered the base page).
      if (layer?.type === 'custom') {
        const keep = !keepPattern || keepPattern.test(id);
        if (muteCustomLayer(layer, !keep)) map.triggerRepaint();
        continue;
      }
      // One odd layer must not stop the rest.
      const current = layer?.visibility ?? map.getLayoutProperty(id, 'visibility') ?? 'visible';
      if (!ownVisibility.has(id)) ownVisibility.set(id, current);
      const wanted = !keepPattern || keepPattern.test(id) ? ownVisibility.get(id) : 'none';
      if (current === wanted) continue;
      try {
        map.setLayoutProperty(id, 'visibility', wanted);
      } catch (error) {
        if (layer) {
          layer.visibility = wanted;
          map.triggerRepaint();
        } else {
          console.warn(`[nebohliad] layer ${id}: ${error.message}`);
        }
      }
    }
  }

  function setLayerFilter(patternSource) {
    keepPattern = patternSource ? new RegExp(patternSource) : null;
    applyLayerFilter();
  }

  // Saved locations (base page only): a dot, a label and the alert radius.
  let locationsData = null;
  let locationsEl = null;

  function setLocations(data) {
    locationsData = data && data.locations.length ? data : null;
    locationsEl?.remove();
    locationsEl = null;
    const map = mainMap();
    if (!locationsData || !map) return;
    locationsEl = document.createElement('div');
    locationsEl.style.cssText = `position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:${LOCATIONS_Z}`;
    for (const loc of locationsData.locations) {
      const item = document.createElement('div');
      item.style.cssText = 'position:absolute;left:0;top:0';
      const ring = document.createElement('div');
      ring.style.cssText = [
        'position:absolute', 'border-radius:50%', 'border:2px dashed rgba(245,179,1,.9)',
        'background:rgba(245,179,1,.06)', `display:${loc.radiusKm ? 'block' : 'none'}`,
      ].join(';');
      const dot = document.createElement('div');
      dot.style.cssText = [
        'position:absolute', 'width:10px', 'height:10px', 'margin:-7px 0 0 -7px', 'border-radius:50%',
        `background:${loc.primary ? '#f5b301' : '#ffffff'}`, 'border:2px solid #111318',
        'box-shadow:0 0 0 2px rgba(255,255,255,.7)',
      ].join(';');
      const label = document.createElement('div');
      label.textContent = (loc.primary ? '⌂ ' : '') + loc.name;
      label.style.cssText = [
        'position:absolute', 'transform:translate(-50%,9px)', 'white-space:nowrap',
        'font:600 12px "Segoe UI",system-ui,sans-serif', 'color:#fff', 'text-shadow:0 0 3px #000,0 0 3px #000',
      ].join(';');
      item.append(ring, dot, label);
      locationsEl.appendChild(item);
    }
    map.getContainer().appendChild(locationsEl);
    placeLocations();
  }

  function placeLocations() {
    const map = mainMap();
    if (!locationsEl || !map) return;
    [...locationsEl.children].forEach((item, i) => {
      const loc = locationsData.locations[i];
      const p = map.project(loc.center);
      item.style.transform = `translate(${p.x}px, ${p.y}px)`;
      if (loc.radiusKm) {
        // Radius in pixels: project a point radiusKm to the north.
        const north = map.project([loc.center[0], loc.center[1] + loc.radiusKm / 111.32]);
        const r = Math.abs(p.y - north.y);
        Object.assign(item.firstChild.style, { width: `${2 * r}px`, height: `${2 * r}px`, left: `${-r}px`, top: `${-r}px` });
      }
    });
  }

  // Targets the page's map currently has, as [{ id, kind, center }], read
  // from the page itself. war-monitor keeps them in its GeoJSON source
  // 'wm-icons'; ukrainealarm draws them as DOM markers in the map container.
  // From an icon file name or the icon's label (Ukrainian or English).
  function kindOfIcon(iconType) {
    const t = iconType.toLowerCase();
    if (/ballist|балісти/.test(t)) return 'ballistic';
    if (/kab|bomb|guided|каб|бомб/.test(t)) return 'kab';
    if (/cruise|missile|rocket|kalibr|banderol|крилат|ракет|калібр/.test(t)) return 'cruise';
    if (/jet|reactive|реактив/.test(t)) return 'jet';
    if (/shahed|drone|uav|geran|gerbera|zala|orlan|supercam|lancet|шахед|бпла|дрон|ланцет|гербер/.test(t)) return 'uav';
    if (/aviation|plane|aircraft|tactical|авіац|літак/.test(t)) return 'aviation';
    return 'unknown';
  }

  // ukrainealarm's targets as [{ kind, x, y }] in map container pixels. The
  // site draws them in one of two ways (seen 2026-10-31, it switches between
  // them without a reload): MapLibre DOM markers, or icons inside an SVG
  // layer over the map, each an accessible button with its type as label.
  // Only where the page has drawn them is read, never the site's data.
  function ukrainealarmTargets(map) {
    const container = map.getContainer();
    const markers = [...container.querySelectorAll('.detailSatelliteTarget.maplibregl-marker')].flatMap((el) => {
      // MapLibre positions markers with the last translate(x px, y px).
      const match = [...el.style.transform.matchAll(/translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/g)].pop();
      if (!match) return [];
      const icon = el.querySelector('svg');
      const type = el.dataset.iconType || icon?.dataset.targetIconSource || icon?.getAttribute('aria-label') || '';
      return [{ kind: kindOfIcon(type), x: Number(match[1]), y: Number(match[2]) }];
    });
    if (markers.length) return markers;
    const box = container.getBoundingClientRect();
    return [...container.querySelectorAll('svg [role="button"][aria-label]')].flatMap((el) => {
      const rect = el.getBoundingClientRect();
      if (!rect.width && !rect.height) return [];
      return [{
        kind: kindOfIcon(el.getAttribute('aria-label')),
        x: rect.left + rect.width / 2 - box.left,
        y: rect.top + rect.height / 2 - box.top,
      }];
    });
  }

  async function readTargets() {
    const map = mainMap();
    if (!map) return [];
    if (window.location.hostname === 'map.war-monitor.org') {
      const source = map.getSource('wm-icons');
      if (!source?.getData) return [];
      const data = await source.getData();
      return (data?.features || [])
        .filter((f) => f.geometry?.type === 'Point' && !f.properties?.stale && f.properties?.main !== false)
        .map((f) => ({ id: String(f.properties.tid), kind: f.properties.cls || 'unknown', center: f.geometry.coordinates.slice(0, 2) }));
    }
    if (window.location.hostname === 'map.ukrainealarm.com') {
      return ukrainealarmTargets(map).map(({ kind, x, y }) => {
        const { lng, lat } = map.unproject([x, y]);
        // No ids on the page: type plus a ~20 km cell, so a moving target
        // keeps its id for a while.
        return { id: `${kind}:${Math.round(lat * 5)}:${Math.round(lng * 5)}`, kind, center: [lng, lat] };
      });
    }
    return [];
  }

  // Map data attribution, on the base page only: OpenStreetMap (ODbL) and
  // OpenMapTiles (CC BY) require it, and map-only modes hide the sites' own.
  // `value`: { parts: [{ text, href? }] } or null.
  let attribution = null;
  let attributionEl = null;

  function setAttribution(value) {
    attribution = value;
    renderAttribution();
  }

  function renderAttribution() {
    attributionEl?.remove();
    attributionEl = null;
    const map = mainMap();
    if (!attribution || !map) return;
    attributionEl = document.createElement('div');
    attributionEl.style.cssText = [
      'position:absolute', 'right:0', 'bottom:0', 'z-index:1001', 'padding:2px 6px',
      'font:11px/1.4 "Segoe UI",system-ui,sans-serif', 'color:#1d2026',
      'background:rgba(255,255,255,.78)', 'border-top-left-radius:4px', 'pointer-events:auto',
    ].join(';');
    attribution.parts.forEach((part, i) => {
      if (i) attributionEl.append(' · ');
      if (part.href) {
        const link = document.createElement('a');
        link.href = part.href;
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = part.text;
        link.style.cssText = 'color:inherit;text-decoration:underline';
        attributionEl.append(link);
      } else {
        attributionEl.append(part.text);
      }
    });
    map.getContainer().appendChild(attributionEl);
  }

  // Official air alerts for given points (ukrainealarm only). The page keeps
  // the current alerts in window.ukraineAlarmLatestAlerts (per State /
  // District / Community regionId, with level and reason) and loads the
  // region polygons through window.detailMapGeometry.load() (its own cached
  // static GeoJSON). Which regions contain a point is computed once.
  let geometryLoad = null;
  const regionsByPoint = new Map();
  const featureBox = new WeakMap();

  function ringContains(ring, x, y) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  function polygonContains(polygon, x, y) {
    if (!ringContains(polygon[0], x, y)) return false;
    return !polygon.slice(1).some((hole) => ringContains(hole, x, y));
  }

  function boxOf(feature) {
    if (!featureBox.has(feature)) {
      let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
      const polygons = feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
      for (const polygon of polygons) {
        for (const [x, y] of polygon[0]) {
          if (x < w) w = x;
          if (x > e) e = x;
          if (y < s) s = y;
          if (y > n) n = y;
        }
      }
      featureBox.set(feature, [w, s, e, n]);
    }
    return featureBox.get(feature);
  }

  function regionsContaining(collection, [x, y]) {
    return collection.features
      .filter((f) => {
        const type = f.geometry?.type;
        if (type !== 'Polygon' && type !== 'MultiPolygon') return false;
        const [w, s, e, n] = boxOf(f);
        if (x < w || x > e || y < s || y > n) return false;
        const polygons = type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
        return polygons.some((polygon) => polygonContains(polygon, x, y));
      })
      .map((f) => ({ regionId: String(f.properties?.regionId ?? f.id), name: f.properties?.name || '', rank: f.properties?.rank || 0 }));
  }

  // points: [{ id, center }] → [{ id, regions: [name], alerts: [{ region, rank, level, reason }] }],
  // or null when this page has no such data.
  async function readAirAlerts(points) {
    if (window.location.hostname !== 'map.ukrainealarm.com') return null;
    const alerts = window.ukraineAlarmLatestAlerts;
    if (!window.detailMapGeometry?.load || !Array.isArray(alerts)) return null;
    geometryLoad ||= window.detailMapGeometry.load();
    const collection = await geometryLoad;
    const byRegion = new Map(alerts.map((a) => [String(a.regionId), a]));
    return points.map(({ id, center }) => {
      const key = center.join(',');
      if (!regionsByPoint.has(key)) regionsByPoint.set(key, regionsContaining(collection, center));
      const regions = regionsByPoint.get(key);
      const active = regions.flatMap((r) =>
        (byRegion.get(r.regionId)?.activeAlerts || [])
          .filter((x) => x.type === 'AIR')
          .map((x) => ({
            region: byRegion.get(r.regionId).regionName || r.name,
            rank: r.rank,
            level: x.activeAlertLevels?.[0]?.alertLevel || null,
            reason: x.activeAlertLevels?.[0]?.reason || null,
          })),
      );
      return { id, regions: regions.map((r) => r.name), alerts: active };
    });
  }

  // The regions with an official air alert now (ukrainealarm only), as
  // GeoJSON features { rank, level }, from the same already loaded data as
  // readAirAlerts. `known`: the key the caller has; unchanged → { key } only.
  // A region inside an alerted larger one is left out (no double fill).
  async function readAlertAreas(known) {
    if (window.location.hostname !== 'map.ukrainealarm.com') return null;
    const alerts = window.ukraineAlarmLatestAlerts;
    if (!window.detailMapGeometry?.load || !Array.isArray(alerts)) return null;
    geometryLoad ||= window.detailMapGeometry.load();
    const collection = await geometryLoad;
    const levels = new Map();
    for (const a of alerts) {
      const air = (a.activeAlerts || []).find((x) => x.type === 'AIR');
      if (air) levels.set(String(a.regionId), air.activeAlertLevels?.[0]?.alertLevel || '');
    }
    const key = [...levels].map(([id, level]) => `${id}:${level}`).sort().join('|');
    if (key === known) return { key };
    const idOf = (f) => String(f.properties?.regionId ?? f.id);
    const alerted = collection.features
      .filter((f) => levels.has(idOf(f)) && /Polygon$/.test(f.geometry?.type || ''))
      .sort((a, b) => (a.properties?.rank || 0) - (b.properties?.rank || 0));
    const kept = [];
    for (const f of alerted) {
      const [w, s, e, n] = boxOf(f);
      const middle = [(w + e) / 2, (s + n) / 2];
      const inside = kept.some((k) => {
        const polygons = k.geometry.type === 'Polygon' ? [k.geometry.coordinates] : k.geometry.coordinates;
        return (k.properties?.rank || 0) < (f.properties?.rank || 0) && polygons.some((p) => polygonContains(p, middle[0], middle[1]));
      });
      if (!inside) kept.push(f);
    }
    const features = kept.map((f) => ({
      type: 'Feature',
      geometry: f.geometry,
      properties: { rank: f.properties?.rank || 0, level: levels.get(idOf(f)) },
    }));
    return { key, features };
  }

  // Those areas drawn inside this page's main map (war-monitor as the base):
  // a light fill and an outline, under its targets and labels, so the site's
  // own panels and cards stay above them. `data`: a FeatureCollection or null.
  const AREA_SOURCE = 'nebohliad-alert-areas';
  const AREA_LAYERS = ['nebohliad-alert-areas-fill', 'nebohliad-alert-areas-line'];
  const AREA_COLOR = ['match', ['get', 'level'], 'Red', '#e5484d', '#f5b301'];
  let alertAreas = null;

  function placeAlertAreas() {
    const map = mainMap();
    if (!map) return;
    try {
      const source = map.getSource(AREA_SOURCE);
      if (!alertAreas) {
        for (const id of AREA_LAYERS) if (map.getLayer(id)) map.removeLayer(id);
        if (source) map.removeSource(AREA_SOURCE);
        return;
      }
      if (source) {
        source.setData(alertAreas);
        return;
      }
      map.addSource(AREA_SOURCE, { type: 'geojson', data: alertAreas });
      // Below the first label or target layer (war-monitor's are "wm-…").
      const before = map.getLayersOrder().find((id) => /^wm-/.test(id) || map.getLayer(id)?.type === 'symbol');
      map.addLayer({ id: AREA_LAYERS[0], type: 'fill', source: AREA_SOURCE, paint: { 'fill-color': AREA_COLOR, 'fill-opacity': 0.16 } }, before);
      map.addLayer(
        {
          id: AREA_LAYERS[1],
          type: 'line',
          source: AREA_SOURCE,
          paint: { 'line-color': AREA_COLOR, 'line-opacity': 0.8, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.6, 10, 1.6] },
        },
        before,
      );
    } catch (error) {
      console.warn(`[nebohliad] alert areas: ${error.message}`);
    }
  }

  function setAlertAreas(data) {
    alertAreas = data?.type === 'FeatureCollection' ? data : null;
    placeAlertAreas();
  }

  return { setView, emitView, runCommand, setPin, setDemoTarget, setLayerFilter, setLocations, readTargets, setAttribution, readAirAlerts, readAlertAreas, setAlertAreas };
}

// Executed in the page's main world before its scripts: caps how often
// requestAnimationFrame callbacks run, which is what MapLibre (and most page
// animation) draws through. Returns a setter; 0 or >= 60 means no limit.
function installFrameLimit() {
  const nativeRaf = window.requestAnimationFrame.bind(window);
  let intervalMs = 0;
  let queue = new Map();
  let nextId = 1;
  let scheduled = false;
  let lastRun = 0;

  function run(timestamp) {
    scheduled = false;
    lastRun = performance.now();
    const callbacks = queue;
    queue = new Map();
    for (const callback of callbacks.values()) {
      try {
        callback(timestamp);
      } catch (error) {
        setTimeout(() => {
          throw error;
        });
      }
    }
  }

  // The native frame after the timer adds up to one display frame (~16 ms);
  // waiting half a frame less keeps the average close to the limit.
  const HALF_FRAME_MS = 8;

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    const wait = lastRun + intervalMs - HALF_FRAME_MS - performance.now();
    if (intervalMs && wait > 1) setTimeout(() => nativeRaf(run), wait);
    else nativeRaf(run);
  }

  window.requestAnimationFrame = function requestAnimationFrame(callback) {
    const id = nextId++;
    queue.set(id, callback);
    schedule();
    return id;
  };
  window.cancelAnimationFrame = function cancelAnimationFrame(id) {
    queue.delete(id);
  };

  return {
    setFrameLimit(fps) {
      intervalMs = fps > 0 && fps < 60 ? 1000 / fps : 0;
    },
  };
}

const frameLimit = contextBridge.executeInMainWorld({ func: installFrameLimit });

// Executed in the page's main world before its scripts: the map pages always
// see themselves as visible. They must stay live while the windows sit in
// the tray, but a page loaded in a hidden window starts as hidden, and the
// sites stop their data then (ukrainealarm closes its socket and stops its
// polling; war-monitor pauses). ukrainealarm reloads itself every 2 h; in the
// tray the reloaded page stayed hidden and showed no new targets until the
// user reloaded it (found 2026-10-22). The real state stays readable from
// this preload's own world.
function installAlwaysVisible() {
  const define = (name, get) => Object.defineProperty(Document.prototype, name, { get, configurable: true });
  define('hidden', () => false);
  define('visibilityState', () => 'visible');
  define('webkitHidden', () => false);
  define('webkitVisibilityState', () => 'visible');
  // Captured first at the window, so no page listener hears the change.
  window.addEventListener('visibilitychange', (event) => event.stopImmediatePropagation(), true);
  window.addEventListener('webkitvisibilitychange', (event) => event.stopImmediatePropagation(), true);
}

contextBridge.executeInMainWorld({ func: installAlwaysVisible });

// Executed in the page's main world before its scripts: notes when a message
// last arrived on any of the page's WebSockets (ukrainealarm's targets come
// over one), how many are open, and how many attempts failed in the last
// 2 min (closed without ever opening). Only times and counts, never the
// contents or addresses.
function installSocketWatch() {
  const NativeWebSocket = window.WebSocket;
  const FAILURES_KEPT_MS = 120_000;
  const DATA_MESSAGE_MIN = 200; // bytes
  let lastMessageAt = 0;
  let open = 0;
  const failures = [];
  class WebSocket extends NativeWebSocket {
    constructor(...args) {
      super(...args);
      let opened = false;
      this.addEventListener('open', () => {
        opened = true;
        open++;
      });
      this.addEventListener('close', () => {
        if (opened) open--;
        else failures.push(Date.now());
        opened = false;
      });
      // Only messages big enough to carry data count (ukrainealarm's map
      // updates are ~5 KB every ~10 s); a socket that only keeps pinging
      // while its data stopped must not look alive. Only the size is used.
      this.addEventListener('message', (event) => {
        const data = event.data;
        const size = typeof data === 'string' ? data.length : data?.byteLength ?? data?.size ?? 0;
        if (size >= DATA_MESSAGE_MIN) lastMessageAt = Date.now();
      });
    }
  }
  window.WebSocket = WebSocket;
  return {
    lastMessageAt: () => lastMessageAt,
    state: () => {
      const since = Date.now() - FAILURES_KEPT_MS;
      while (failures.length && failures[0] < since) failures.shift();
      return { open, failed: failures.length };
    },
  };
}

const socketWatch = contextBridge.executeInMainWorld({ func: installSocketWatch });

// Diagnostics for main's log: the page's own visibility (ukrainealarm stops
// its socket and its polling while document.hidden), and on ukrainealarm how
// many targets the map shows next to the threat count the site displays.
// Counts only.
// The page itself is told it is always visible (installAlwaysVisible); this
// world still reads the real state, polled because the event is stopped.
let realHidden = document.hidden;
if (realHidden) ipcRenderer.send('page-visibility', true);
setInterval(() => {
  if (document.hidden === realHidden) return;
  realHidden = document.hidden;
  ipcRenderer.send('page-visibility', realHidden);
}, 5000);
if (location.hostname === 'map.ukrainealarm.com') {
  let lastTargetsReport = '';
  setInterval(() => {
    // Either way the site draws them (see ukrainealarmTargets).
    const markers =
      document.querySelectorAll('[data-nebohliad-main] .detailSatelliteTarget').length ||
      document.querySelectorAll('[data-nebohliad-main] svg [role="button"][aria-label]').length;
    const label = [...document.querySelectorAll('body *')].find((e) => e.children.length === 0 && /^Загрози:?$/.test(e.textContent.trim()));
    const threats = Number((label?.parentElement?.textContent.match(/\d+/) || [])[0]);
    const report = JSON.stringify({ markers, threats: Number.isFinite(threats) ? threats : null });
    if (report === lastTargetsReport) return;
    lastTargetsReport = report;
    ipcRenderer.send('page-targets', JSON.parse(report));
  }, 30_000);
}

// Tells main (site-health.js) every 15 s whether data arrived on the page's
// sockets, and their state when it changed.
let socketReported = 0;
let socketStateSent = '';
setInterval(() => {
  const at = socketWatch.lastMessageAt();
  if (at > socketReported) {
    socketReported = at;
    ipcRenderer.send('site-data');
  }
  const state = socketWatch.state();
  const text = JSON.stringify(state);
  if (text !== socketStateSent) {
    socketStateSent = text;
    ipcRenderer.send('site-socket', state);
  }
}, 15_000);

const mapSync = contextBridge.executeInMainWorld({
  func: installMapSync,
  args: [
    (view) => ipcRenderer.send('map-view', view),
    () => ipcRenderer.send('map-ready'),
    () => pagePainted(),
  ],
});

ipcRenderer.on('set-map-view', (_event, view) => mapSync.setView(view));
ipcRenderer.on('emit-map-view', () => mapSync.emitView());
ipcRenderer.on('map-command', (_event, command) => mapSync.runCommand(command));
// A temporary frame limit (main.js boostFrames, while the remote is used).
ipcRenderer.on('frame-limit', (_event, fps) => frameLimit.setFrameLimit(fps));
ipcRenderer.on('map-pin', (_event, pin) => mapSync.setPin(pin));
ipcRenderer.on('map-demo-target', (_event, target) => mapSync.setDemoTarget(target));
ipcRenderer.on('map-locations', (_event, data) => mapSync.setLocations(data));
ipcRenderer.on('map-alert-areas', (_event, data) => mapSync.setAlertAreas(data));
ipcRenderer.on('read-alert-areas', async (_event, known) => {
  let result = null;
  try {
    result = await mapSync.readAlertAreas(known);
  } catch {
    // Page not ready or changed: report nothing.
  }
  ipcRenderer.send('map-alert-areas', result);
});
ipcRenderer.on('read-air-alerts', async (_event, points) => {
  let result = null;
  try {
    result = await mapSync.readAirAlerts(points);
  } catch {
    // Page not ready or changed: report nothing.
  }
  ipcRenderer.send('map-air-alerts', result);
});
ipcRenderer.on('read-targets', async () => {
  let targets = [];
  try {
    targets = await mapSync.readTargets();
  } catch {
    // Map not ready or the site changed: report nothing.
  }
  ipcRenderer.send('map-targets', targets);
});

// --- Page modes ------------------------------------------------------------

const MAIN_MAP = '[data-nebohliad-main]';

// --- Paint signal ------------------------------------------------------------

// Tells main ('page-painted') that what this page shows may have changed, so
// the LAN stream captures and encodes a page again only then (stream-server.js;
// each frame used to cost a PNG and a JPEG of the whole page on main's
// thread, changed or not). Signs, never contents:
//  - the main map drew a frame (MapLibre 'render', from the page's world);
//  - something changed in the DOM inside the main map or in a popup that
//    map-only mode keeps visible (markers, cards, our own marks);
//  - a CSS animation or transition runs on something visible;
//  - the user touched the page;
//  - a Cloudflare check is on screen (it draws in its own frame);
//  - the page mode changed, or the page just loaded.
// Only map-only mode is judged this closely: with the site's interface shown
// the page always counts as changing. A missed sign costs little: the stream
// takes a fresh capture every couple of seconds anyway.
const PAINT_SEND_MS = 100; // At most this often.
const PAINT_TICK_MS = 250;
const ANIMATION_WATCH_MS = 3000;
let mapOnlyNow = false;
let paintSentAt = 0;
let paintTimer = null;

function sendPainted() {
  paintTimer = null;
  paintSentAt = Date.now();
  ipcRenderer.send('page-painted');
}

// The first sign goes at once; more within PAINT_SEND_MS make one later one.
function pagePainted() {
  if (paintTimer) return;
  const wait = paintSentAt + PAINT_SEND_MS - Date.now();
  if (wait <= 0) sendPainted();
  else paintTimer = setTimeout(sendPainted, wait);
}

// What map-only mode shows besides the main map.
const SHOWN_BESIDE_MAP = [...new Set([...(rules?.modals || []), ...(rules?.overlayModals || []), rules?.challenge, '.ts-overlay'].filter(Boolean))].join(', ');

function shownInMapOnly(node) {
  const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  return Boolean(el && (el.closest(MAIN_MAP) || el.closest(SHOWN_BESIDE_MAP)));
}

new MutationObserver((records) => {
  if (!mapOnlyNow) return; // The tick below reports such a page all the time.
  for (const record of records) {
    if (shownInMapOnly(record.target) || [...record.addedNodes].some(shownInMapOnly)) {
      pagePainted();
      return;
    }
  }
}).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });

// Animations are looked at for a while after one starts or repeats, and for
// as long as a visible one runs.
let animationWatchUntil = Date.now() + ANIMATION_WATCH_MS;
const watchAnimations = () => {
  animationWatchUntil = Date.now() + ANIMATION_WATCH_MS;
};
for (const type of ['transitionrun', 'animationstart', 'animationiteration']) window.addEventListener(type, watchAnimations, true);

function visibleAnimationRuns() {
  return document.getAnimations().some((animation) => {
    if (animation.playState !== 'running') return false;
    const target = animation.effect?.target;
    return !target || getComputedStyle(target).visibility !== 'hidden';
  });
}

setInterval(() => {
  if (!mapOnlyNow || challengeShown || presenceWidgetShown) {
    pagePainted();
  } else if (Date.now() < animationWatchUntil && visibleAnimationRuns()) {
    watchAnimations();
    pagePainted();
  }
}, PAINT_TICK_MS);

for (const type of ['wheel', 'pointerdown', 'pointermove', 'keydown', 'scroll']) {
  window.addEventListener(type, pagePainted, { capture: true, passive: true });
}

// Map only: the site's animations in `still` are paused while hidden.
function stillCss(selectors) {
  return selectors?.length ? `${selectors.join(', ')} { animation-play-state: paused !important; }` : '';
}

// For main's log: endless animations that run on elements nobody sees (names
// only, on change). A site that renames what `still` pauses shows up here.
const HIDDEN_ANIMATIONS_MS = 60_000;
let hiddenAnimationsSent = '[]';

function hiddenAnimations() {
  const names = new Set();
  for (const animation of document.getAnimations()) {
    const target = animation.effect?.target;
    if (animation.playState !== 'running' || !target) continue;
    if (animation.effect.getComputedTiming().iterations !== Infinity) continue;
    if (getComputedStyle(target).visibility === 'hidden') names.add(animation.animationName || 'animation');
  }
  return [...names].sort().slice(0, 5);
}

setInterval(() => {
  let names = [];
  try {
    names = hiddenAnimations();
  } catch {
    return;
  }
  const text = JSON.stringify(names);
  if (text === hiddenAnimationsSent) return;
  hiddenAnimationsSent = text;
  ipcRenderer.send('page-hidden-animations', names);
}, HIDDEN_ANIMATIONS_MS);

// Map only (HUD hidden, and always in targets-only mode): everything but the
// main map is invisible, and the map fills the page. The view sync works from
// the container's position, so the changed layout is fine. Turnstile's
// overlay stays visible and above the map.
const MAP_ONLY_CSS = `
  body * { visibility: hidden !important; }
  ${MAIN_MAP}, ${MAIN_MAP} * { visibility: visible !important; }
  ${MAIN_MAP} {
    position: fixed !important; inset: 0 !important; width: auto !important; height: auto !important;
    max-width: none !important; max-height: none !important; margin: 0 !important;
    transform: none !important; z-index: 2147483000 !important;
  }
  ${MAIN_MAP} .maplibregl-control-container { display: none !important; }
  .ts-overlay { z-index: 2147483647 !important; }
  .ts-overlay, .ts-overlay * { visibility: visible !important; }
`;

// Map only: the site's own popups stay visible and above the map. Hidden, an
// open one would still lock the map with no way to close it. On the overlay
// page only `overlayModals`: clicks pass through it unless "interact" is on,
// so only popups that are opened (and closed) with interact belong there.
function modalsCss(selectors) {
  if (!selectors?.length) return '';
  const all = selectors.join(', ');
  const withChildren = selectors.map((s) => `${s}, ${s} *`).join(', ');
  return `${withChildren} { visibility: visible !important; }\n  ${all} { z-index: 2147483001 !important; }`;
}

// Overlay page: a modal dialog of the site's that stays visible there must
// not dim the base map under it with its backdrop.
function clearBackdropCss(selectors) {
  const dialogs = (selectors || []).filter((s) => s.startsWith('dialog'));
  return dialogs.length ? `${dialogs.map((s) => `${s}::backdrop`).join(', ')} { background: transparent !important; backdrop-filter: none !important; }` : '';
}

// Targets only (overlay page): no page backgrounds, so the base map shows
// through wherever no target is drawn.
const TRANSPARENT_CSS = `
  html, body, ${MAIN_MAP}, ${MAIN_MAP} .maplibregl-canvas-container { background: transparent !important; }
`;

// Top layer (overlay page): only its map is see-through, at the user's
// opacity, so the base map shows under it; the site's panels, cards and the
// Cloudflare check stay opaque (the whole window used to be translucent).
// The page and every element around the map lose their backgrounds.
function topLayerCss(opacity) {
  return `
  html, body, :has(${MAIN_MAP}), ${MAIN_MAP}, ${MAIN_MAP} .maplibregl-canvas-container { background: transparent !important; }
  ${MAIN_MAP} { opacity: ${opacity} !important; }
`;
}

const cssKeys = {};
const cssTexts = {};

function toggleCss(name, css, enabled) {
  if (enabled && cssKeys[name] && cssTexts[name] !== css) toggleCss(name, null, false);
  if (enabled && !cssKeys[name]) {
    cssKeys[name] = webFrame.insertCSS(css);
    cssTexts[name] = css;
  }
  if (!enabled && cssKeys[name]) {
    webFrame.removeInsertedCSS(cssKeys[name]);
    delete cssKeys[name];
    delete cssTexts[name];
  }
}

// Language and theme are stored where the site reads them on start-up; that
// covers page loads. Later changes also flip the site's own switch (`live`).
function setLanguage(lang, live) {
  const language = rules?.language;
  if (!language) return;
  try {
    localStorage.setItem(language.storageKey, lang);
  } catch {
    // Storage unavailable: the live switch still works.
  }
  // The button for `lang` is only there while the page shows the other one.
  if (live) document.querySelector(language.switchTo[lang])?.click();
}

// `theme` is 'light' or 'dark' (the main process resolves 'system').
function setTheme(theme, live) {
  const rule = rules?.theme;
  if (!rule) return;
  try {
    const value = rule.stored[theme];
    if (value === null) localStorage.removeItem(rule.storageKey);
    else localStorage.setItem(rule.storageKey, value);
  } catch {
    // Storage unavailable: the live switch still works.
  }
  if (live && rule.current() !== theme) rule.switchTo(theme);
}

function setPageMode(mode, live) {
  const targetsOnly = Boolean(mode.targetsOnly && rules?.targetLayers);
  // Each step on its own: a failure in one (a site changed) must not leave
  // the others (attribution, safety, theme…) unapplied.
  const mapOnly = Boolean(mode.hudHidden || targetsOnly);
  mapOnlyNow = mapOnly;
  const steps = [
    () => toggleCss('mapOnly', MAP_ONLY_CSS, mapOnly),
    () => toggleCss('still', stillCss(rules?.still), Boolean(mapOnly && rules?.still?.length)),
    () => toggleCss('modals', modalsCss(rules?.modals), Boolean(mode.isBase && mode.hudHidden && rules?.modals?.length)),
    () => toggleCss('overlayModals', modalsCss(rules?.overlayModals), Boolean(!mode.isBase && (mode.hudHidden || targetsOnly) && rules?.overlayModals?.length)),
    () => toggleCss('overlayBackdrop', clearBackdropCss(rules?.overlayModals), Boolean(mode.isBase === false && clearBackdropCss(rules?.overlayModals))),
    () => toggleCss('transparent', TRANSPARENT_CSS, targetsOnly),
    () => toggleCss('topLayer', topLayerCss(Number(mode.opacity) || 1), mode.isBase === false),
    () => mapSync.setLayerFilter(targetsOnly ? rules.targetLayers : null),
    () => mapSync.setAttribution(mode.attribution || null),
    () => mode.dismissSafety && rules && enableSafetyDismissal(rules),
    () => setLanguage(mode.lang, live),
    () => setTheme(mode.theme, live),
    () => frameLimit.setFrameLimit(mode.fps),
  ];
  for (const step of steps) {
    try {
      step();
    } catch (error) {
      console.warn(`[nebohliad] page mode: ${error.message}`);
    }
  }
  pagePainted(); // A new mode shows the page differently.
}

ipcRenderer.on('page-mode', (_event, mode) => setPageMode(mode, document.readyState !== 'loading'));
// Apply before the page paints, so nothing flashes over the base map, and
// before its scripts read the stored language and theme.
setPageMode(ipcRenderer.sendSync('get-page-mode'), false);
