/**
 * Movies - Stash UI plugin
 *
 * Stash's groups can only be scraped from a URL, one at a time, and nothing
 * groups scenes into the movie they came from. This finds those movies in
 * the library (a scene's IAFD / data18 / Adult Empire / ThePornDB movie
 * link, or a "Title - Scene 3" file name), makes them with covers and
 * details through Stash's own group scrapers and ThePornDB, numbers the
 * scenes, and fills in movies that already exist. A movie's page gets what
 * is owned and missing, its total time and a play-all; full-movie files get
 * chapters where each scene starts, kept in the scene's "chapters" custom
 * field (1.1.0; they were [Chapter] markers, which Stash makes previews for).
 *
 * Nothing is written until the user applies it. Every write is logged first
 * in the plugin config, with what it replaced, so History can undo it.
 * Scenes keep every group they are already in; only empty scene fields are
 * filled.
 */
(function () {
  "use strict";
  if (window.__MoviesLoaded) return;
  window.__MoviesLoaded = true;

  const PLUGIN_ID = "MoviesToolkit";
  // Only authored interface text goes through this helper. Never rewrite library data.
  let uiLanguage = "en";
  try { if (localStorage.getItem("movies.ui.language") === "fr") uiLanguage = "fr"; } catch (_) {}
  function uiText(en, fr) { return uiLanguage === "fr" ? fr : en; }
  // The server part (Movies.py) says its version in ping; one older than
  // SERVER_MIN gets a plain warning (Scenes Toolkit's handshake). validate.sh
  // checks this, the .py and the .yml agree.
  const PLUGIN_VERSION = "3.0.2";
  // The suite runtime (audit 2026-11-03, scripts/shared/suiteRuntime.js): the one
  // toast, the keyboard owner, GraphQL with a timeout, "ago" and the route signal.
  const RT = suiteRuntime({ id: PLUGIN_ID });
  // The suite's shared runtime (audit 2026-11-03, docs/audit-2026-11-03.md, Ideas 1).
  // Every plugin carries this same copy, checked by scripts/check_shared.py against
  // scripts/shared/suiteRuntime.js. The first copy to load publishes it as
  // window.StashSuite and every other plugin uses that one, so there is one toast
  // stack, one keyboard owner, one route signal and one GraphQL helper with a
  // timeout. A copy with a higher RT_VER replaces an older one. Nothing here writes
  // data, and nothing here can start a device. o: { id: the plugin's id }.
  function suiteRuntime(o) {
    const RT_VER = 3;
    const W = typeof window !== "undefined" ? window : null;
    const have = W && W.StashSuite;
    let R = have;
    if (!(have && typeof have.ver === "number" && have.ver >= RT_VER && typeof have.toast === "function")) {
      // merged into what is there: the toolkits keep their registry on
      // window.StashSuite.toolkits, and replacing the object lost it
      const m = make();
      R = have && typeof have === "object" ? Object.assign(have, m) : m;
    }
    if (W && R !== have) { try { W.StashSuite = R; } catch (_) {} }
    const id = String((o && o.id) || "plugin");
    return {
      ver: R.ver,
      // toast(text, kind "info"|"done"|"warn"|"error", { action: { label, fn }, ms, id })
      // -> { close }. One design (THEME: Feedback); an `id` replaces that toast
      toast: (text, kind, opts) => R.toast(text, kind, { ...(opts || {}), from: id }),
      isTextEntry: (el) => R.isTextEntry(el),
      // the keyboard: one owner at a time, on <html data-owns-keys>
      keysOwner: () => R.keysOwner(),
      keysFree: () => R.keysFree(id),
      claimKeys: () => R.claimKeys(id),
      releaseKeys: () => R.releaseKeys(id),
      // gql(query, variables, { timeout ms }) -> data; throws a readable Error
      gql: (q, v, op) => R.gql(q, v, op),
      ago: (at, now) => R.ago(at, now),
      // onRoute(fn(location)) -> unsubscribe: after every SPA navigation
      onRoute: (fn) => R.onRoute(fn),
      // onPage("StudioPage", fn(props)) -> unsubscribe | false: after every render
      // of a patchable Stash page (0.32: PerformerPage, StudioPage, TagPage, GroupPage...)
      onPage: (name, fn) => R.onPage(name, fn),
      uiHost: () => R.uiHost(),
      // pageTitle(path, name): the browser tab reads "<name> | Stash" on the plugin's
      // own page (RT_VER 3, 2026-12-15; it read "Stash")
      pageTitle: (path, name) => R.pageTitle(path, name),
    };

    function make() {
      const D = typeof document !== "undefined" ? document : null;
      const later = (f, ms) => setTimeout(f, ms);
      // ── what counts as typing: text entry only. A range input keeps focus after
      // a drag, and treating it as typing made Stop (IntifaceSync's 0) do nothing.
      const NOT_TEXT = new Set(["range", "checkbox", "radio", "button", "submit", "reset", "color", "file", "image"]);
      function isTextEntry(el) {
        if (!el || !el.tagName) return false;
        const t = el.tagName;
        if (t === "INPUT") return !NOT_TEXT.has(String(el.type || "text").toLowerCase());
        return t === "TEXTAREA" || t === "SELECT" || !!el.isContentEditable;
      }
      // a fullscreen <video> paints none of its children: then the body
      function uiHost() {
        const fs = D && D.fullscreenElement;
        return fs && fs.tagName !== "VIDEO" ? fs : D && D.body;
      }
      // ── the toast. RT_VER 2 (2026-12-03, the user: "not dismissable", and
      // Funscript Toolkit's sat on the player's seek bar and blocked seeking):
      // a pill at the top centre under Stash's menu bar, away from every
      // player's controls; a dot in the kind's colour, the action as a quiet
      // button, a close button on every toast; the timer stops while the
      // pointer or focus is on it.
      const LIFE = { info: 3000, done: 3000, warn: 8000, error: 8000 };
      const CSS = "#sx-toasts { position: fixed; left: 50%; top: 12px; transform: translateX(-50%); z-index: 2147483000; display: flex;" +
        " flex-direction: column; align-items: center; gap: 6px; pointer-events: none; width: max-content; max-width: calc(100vw - 16px); }" +
        " #sx-toasts .sx-toast { pointer-events: auto; display: flex; align-items: center; gap: 8px; max-width: min(520px, calc(100vw - 16px));" +
        " min-height: 34px; padding: 4px 4px 4px 12px; color: var(--sx-tx, #CECDC3); font: 13px/1.4 system-ui, sans-serif; text-align: left;" +
        " box-sizing: border-box; background: var(--sx-raise, #343331); border: 1px solid var(--sx-line, #403E3C); border-top-color: var(--sx-edge, #575653);" +
        " border-radius: 18px; box-shadow: 0 1px 0 rgba(0,0,0,.45), 0 10px 28px -10px rgba(0,0,0,.6); animation: sx-toast-in .16s ease-out; }" +
        " #sx-toasts .sx-toast::before { content: \"\"; flex: none; width: 8px; height: 8px; border-radius: 8px; background: var(--tk, var(--sx-bl, #4385BE)); }" +
        " #sx-toasts .sx-toast[data-kind=done] { --tk: var(--sx-gr, #879A39); } #sx-toasts .sx-toast[data-kind=warn] { --tk: var(--sx-ye, #D0A215); }" +
        " #sx-toasts .sx-toast[data-kind=error] { --tk: var(--sx-re, #D14D41); }" +
        " #sx-toasts .sx-toast > span { min-width: 0; padding: 3px 0; overflow-wrap: anywhere; }" +
        " #sx-toasts .sx-toast button { flex: none; font: inherit; margin: 0; border: 0; background: none; cursor: pointer; border-radius: 12px; }" +
        " #sx-toasts .sx-toast .sx-act { padding: 3px 9px; font-size: 13px; font-weight: 600; color: var(--sx-bl-tx, var(--sx-bl, #4385BE)); }" +
        " #sx-toasts .sx-toast .sx-act:hover, #sx-toasts .sx-toast .sx-act:focus-visible { background: rgba(67,133,190,.16); }" +
        " #sx-toasts .sx-toast .sx-x { position: relative; width: 26px; height: 26px; padding: 0; color: var(--sx-tx2, #878580); }" +
        " #sx-toasts .sx-toast .sx-x::before, #sx-toasts .sx-toast .sx-x::after { content: \"\"; position: absolute; left: 8px; right: 8px; top: 12.25px;" +
        " height: 1.5px; border-radius: 1px; background: currentColor; transform: rotate(45deg); }" +
        " #sx-toasts .sx-toast .sx-x::after { transform: rotate(-45deg); }" +
        " #sx-toasts .sx-toast .sx-x:hover, #sx-toasts .sx-toast .sx-x:focus-visible { color: var(--sx-tx, #CECDC3); background: rgba(255,255,255,.08); }" +
        " #sx-toasts button:focus-visible { outline: 2px solid var(--sx-bl, #4385BE); outline-offset: 2px; }" +
        " @keyframes sx-toast-in { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }" +
        " @media (prefers-reduced-motion: reduce) { #sx-toasts .sx-toast { animation: none; } }" +
        " @media (max-width: 575.98px) { #sx-toasts .sx-toast .sx-x { width: 32px; height: 32px; } #sx-toasts .sx-toast .sx-x::before," +
        " #sx-toasts .sx-toast .sx-x::after { left: 10px; right: 10px; top: 15.25px; } }";
      let host = null;
      const named = new Map();
      // Under Stash's menu bar when it is at the top (it sits at the bottom
      // on some phone layouts); 12 px down in fullscreen. Pure, tested.
      function toastTop(nav, fs) {
        if (fs || !nav || !(nav.height > 0)) return 12;
        return nav.top < 24 && nav.bottom < 200 ? Math.round(nav.bottom + 10) : 12;
      }
      function ensureHost() {
        if (!D || typeof D.createElement !== "function" || !D.body) return null;
        if (!host) {
          // an older runtime's stack and style may be on the page already: take them over
          host = (D.getElementById && D.getElementById("sx-toasts")) || D.createElement("div");
          host.id = "sx-toasts";
          let st = D.getElementById && D.getElementById("sx-toasts-css");
          if (!st) {
            st = D.createElement("style");
            st.id = "sx-toasts-css";
            (D.head || D.body).appendChild(st);
          }
          if (st.getAttribute && st.getAttribute("data-v") !== String(RT_VER)) { st.textContent = CSS; st.setAttribute("data-v", String(RT_VER)); }
          try { D.addEventListener("fullscreenchange", () => { const p = uiHost(); if (host && p && host.parentNode !== p) p.appendChild(host); place(); }); } catch (_) {}
        }
        const p = uiHost();
        if (p && host.parentNode !== p) p.appendChild(host);
        place();
        return host;
      }
      function place() {
        if (!host || !host.style) return;
        let nav = null;
        try { const n = D.querySelector && D.querySelector(".top-nav, nav.navbar"); nav = n && n.getBoundingClientRect ? n.getBoundingClientRect() : null; } catch (_) {}
        host.style.top = `${toastTop(nav, host.parentNode !== D.body)}px`;
        host.style.bottom = "";
      }
      function closeToast(el) {
        if (!el) return;
        clearTimeout(el.__sxT);
        if (el.parentNode) el.parentNode.removeChild(el);
        for (const [k, v] of named) if (v === el) named.delete(k);
      }
      // the timer: stopped while the pointer or focus is on the toast, the rest after
      function arm(el, ms) {
        clearTimeout(el.__sxT);
        el.__sxLeft = ms;
        el.__sxEnd = Date.now() + ms;
        el.__sxT = ms > 0 && !el.__sxHold ? later(() => closeToast(el), ms) : null;
      }
      function hold(el, on) {
        if (on === !!el.__sxHold) return;
        el.__sxHold = on;
        if (!(el.__sxLeft > 0)) return;
        if (on) { clearTimeout(el.__sxT); el.__sxLeft = Math.max(800, el.__sxEnd - Date.now()); }
        else arm(el, Math.max(1500, el.__sxLeft));
      }
      function toast(text, kind, opts) {
        const k = LIFE[kind] ? kind : "info", op = opts || {};
        const h = ensureHost();
        if (!h) return { close() {} };
        const key = op.id ? `${op.from || ""}:${op.id}` : "";
        let el = key ? named.get(key) : null;
        if (!el || el.parentNode !== h) {
          el = D.createElement("div");
          el.className = "sx-toast";
          h.appendChild(el);
          if (key) named.set(key, el);
          el.addEventListener("mouseenter", () => hold(el, true));
          el.addEventListener("mouseleave", () => hold(el, false));
          el.addEventListener("focusin", () => hold(el, true));
          el.addEventListener("focusout", () => hold(el, false));
        }
        // three at most: the oldest goes
        while (h.children && h.children.length > 3) closeToast(h.firstChild);
        el.setAttribute("role", k === "error" ? "alert" : "status");
        el.setAttribute("data-kind", k);
        if (op.from) el.setAttribute("data-from", op.from);
        while (el.firstChild) el.removeChild(el.firstChild);
        const span = D.createElement("span");
        span.textContent = String(text == null ? "" : text);
        el.appendChild(span);
        const act = op.action && op.action.label && typeof op.action.fn === "function" ? op.action : null;
        if (act) {
          const b = D.createElement("button");
          b.type = "button";
          b.className = "sx-act";
          b.textContent = String(act.label);
          b.addEventListener("click", (ev) => { if (ev && ev.stopPropagation) ev.stopPropagation(); closeToast(el); try { act.fn(); } catch (_) {} });
          el.appendChild(b);
        }
        const x = D.createElement("button");
        x.type = "button";
        x.className = "sx-x";
        x.setAttribute("aria-label", "Close");
        x.setAttribute("title", "Close");
        x.addEventListener("click", (ev) => { if (ev && ev.stopPropagation) ev.stopPropagation(); closeToast(el); });
        el.appendChild(x);
        arm(el, typeof op.ms === "number" ? op.ms : act ? 8000 : LIFE[k]);
        return { close: () => closeToast(el), el };
      }
      // ── the keyboard owner
      const root = () => (D && D.documentElement) || null;
      const keysOwner = () => { const r = root(); return (r && r.getAttribute && r.getAttribute("data-owns-keys")) || ""; };
      const keysFree = (who) => { const w = keysOwner(); return !w || w === who; };
      const claimKeys = (who) => { const r = root(); if (r && r.setAttribute) r.setAttribute("data-owns-keys", who); };
      const releaseKeys = (who) => { const r = root(); if (r && r.removeAttribute && keysOwner() === who) r.removeAttribute("data-owns-keys"); };
      // ── GraphQL, with a timeout: a hung request used to freeze a page and
      // stall its plugin's saves until a reload
      function httpWords(st) {
        if (st === 401) return "Stash returned 401: logged out?";
        if (st === 403) return "Stash refused this address (403): check public_whitelist in Stash's settings";
        return `Stash returned ${st}`;
      }
      async function gql(query, variables, op) {
        const ms = (op && op.timeout) || (/runPlugin(Operation|Task)/.test(String(query)) ? 180000 : 60000);
        const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
        let timer = null;
        const late = new Promise((_, no) => {
          timer = later(() => { try { if (ac) ac.abort(); } catch (_) {} no(new Error(`Stash did not answer in ${Math.round(ms / 1000)} s`)); }, ms);
        });
        const run = (async () => {
          const res = await fetch("/graphql", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ query, variables: variables || {} }), signal: ac ? ac.signal : undefined });
          let json = null;
          try { json = await res.json(); } catch (_) {}
          if (!json) throw new Error(httpWords(res.status));
          if (json.errors && json.errors.length) throw new Error((json.errors[0] && json.errors[0].message) || "Stash error");
          return json.data == null ? null : json.data;
        })();
        try { return await Promise.race([run, late]); } finally { clearTimeout(timer); }
      }
      // ── "how long ago", one wording for the suite
      function ago(at, now) {
        const m = Math.floor(((now == null ? Date.now() : now) - at) / 60000);
        if (!(m >= 1)) return "just now";
        if (m < 60) return `${m} min ago`;
        if (m < 24 * 60) return `${Math.round(m / 60)} h ago`;
        if (m < 48 * 60) return "yesterday";
        return `${Math.round(m / 1440)} days ago`;
      }
      // ── one route signal: history's push/replace, Back/Forward, and a 1 s
      // look as a fallback (instead of every plugin's own poll and body observer)
      const routeSubs = new Set();
      let routeOn = false, lastHref = "";
      function fireRoute() {
        const loc = W && W.location;
        if (!loc || loc.href === lastHref) return;
        lastHref = loc.href;
        for (const f of [...routeSubs]) { try { f(loc); } catch (_) {} }
      }
      function routeInstall() {
        if (routeOn || !W || !W.history) return;
        routeOn = true;
        lastHref = W.location ? W.location.href : "";
        for (const m of ["pushState", "replaceState"]) {
          const orig = W.history[m];
          if (typeof orig !== "function") continue;
          try { W.history[m] = function () { const r = orig.apply(this, arguments); Promise.resolve().then(fireRoute); return r; }; } catch (_) {}
        }
        try { W.addEventListener("popstate", () => Promise.resolve().then(fireRoute)); } catch (_) {}
        try { setInterval(fireRoute, 1000); } catch (_) {}
      }
      function onRoute(fn) {
        if (typeof fn !== "function") return () => {};
        routeInstall();
        routeSubs.add(fn);
        return () => { routeSubs.delete(fn); };
      }
      // ── a patchable Stash page, once per page however many plugins ask: a host
      // after it that calls each subscriber after every render (never changing what
      // Stash draws). Performers Toolkit's PerformerPage host, made shared.
      const pages = new Map();
      function onPage(name, fn) {
        const api = W && W.PluginApi;
        if (typeof fn !== "function" || !api || !api.patch || typeof api.patch.after !== "function" || !api.React) return false;
        let set = pages.get(name);
        if (!set) {
          set = new Set();
          pages.set(name, set);
          const Rc = api.React, subs = set;
          const Host = function SuiteRuntimePageHost(p) {
            Rc.useEffect(() => { for (const f of [...subs]) { try { f(p.pageProps || {}); } catch (_) {} } });
            return null;
          };
          try {
            api.patch.after(name, function () {
              const props = arguments[0], result = arguments[arguments.length - 1];
              try { return Rc.createElement(Rc.Fragment, null, result, Rc.createElement(Host, { key: "sx-page-host", pageProps: props })); } catch (_) { return result; }
            });
          } catch (_) { pages.delete(name); return false; }
        }
        set.add(fn);
        return () => { set.delete(fn); };
      }
      // ── the tab's title on a plugin's own page. Stash names its own pages
      // ("Scenes | Stash") and leaves a plugin's route at its default, "Stash". A
      // title Stash made (that one, or one ending " | Stash") is replaced there by
      // "<name> | Stash"; any other title (Lockdown's run title) is left alone. On
      // leaving, ours goes back to "Stash" for Stash to name the next page. Checked
      // after every route change and whenever the page's <title> changes.
      const titles = new Map();
      let titleMine = "", titleWatch = false;
      function syncTitle() {
        if (!D || !W || !W.location) return;
        const p = String(W.location.pathname || "");
        let name = "";
        for (const [path, n] of titles) if (p === path || p.startsWith(path + "/")) { name = n; break; }
        const cur = String(D.title || "");
        if (name) {
          const want = `${name} | Stash`;
          if (cur !== want && (cur === "" || cur === "Stash" || / \| Stash$/.test(cur) || cur === titleMine)) { D.title = want; titleMine = want; }
        } else if (titleMine && cur === titleMine) { D.title = "Stash"; titleMine = ""; }
        else if (titleMine && cur !== titleMine) titleMine = "";
      }
      function pageTitle(path, name) {
        if (!path || !name) return () => {};
        titles.set(String(path), String(name));
        onRoute(syncTitle);
        if (!titleWatch && D && D.head && typeof MutationObserver === "function") {
          titleWatch = true;
          try { new MutationObserver(syncTitle).observe(D.head, { childList: true, subtree: true, characterData: true }); } catch (_) {}
        }
        syncTitle();
        return () => { titles.delete(String(path)); syncTitle(); };
      }
      return { ver: RT_VER, toast, toastTop, isTextEntry, keysOwner, keysFree, claimKeys, releaseKeys, gql, ago, onRoute, onPage, uiHost, pageTitle };
    }
  }
  // What this plugin keeps in Suite Data's store when that plugin is
  // installed (the same list as DATA_KEYS in Movies.py)
  const DATA_KEYS = ["log", "sceneDefaults", "run", "runStop", "runJob"];
  const SERVER_MIN = "1.2.0";          // leaves out tags Tags Toolkit parked; Scenes Toolkit's ThePornDB key
  const SCAN_MIN = "1.3.0";            // the scan as a Stash task, and its results
  const PAGE_PATH = "/movies";
  const DEBUG = false;
  const log = (m, lvl = "log") => { if (DEBUG || lvl === "error") console[lvl](`[${PLUGIN_ID}]`, m); };
  const LOG_MAX = 40;                  // undo batches kept in the plugin config
  const FULL_SEC = 70 * 60;            // a file this long is a whole movie (or several scenes)
  const LOOK_DAYS = 30;                // a looked-up movie is reused this long
  const CACHE_V = 5;
  const CHAPTER_TAG = "[Chapter]";     // 1.0 kept chapters as markers with this tag; read only to move them
  const CHAPTER_FIELD = "chapters";    // the scene custom field chapters live in since 1.1.0
  const TPDB_API = "https://api.theporndb.net";

  // ═══ Pure (tested in scripts/test_movies.js) ════════════════════════════════

  const lc = (s) => String(s ?? "").trim().toLowerCase();
  const norm = (s) => lc(s).replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
  const SRC_NAME = { get tpdb_scene(){return uiText("TPDB · Scene entry", "TPDB · Fiche de scène")}, adm: "Adult DVD Marketplace", afdb: "Adult Film Database", stashdb: "StashDB", ade: "Adult Empire", data18: "data18", iafd: "IAFD", tpdb: "ThePornDB", name: "file names" };
  // a group scraper is preferred in this order: richest covers and details first
  const SRC_ORDER = ["adm", "afdb", "ade", "data18", "iafd", "tpdb"];

  // A movie's page on a site that has movies. Scene pages on the same sites
  // (data18 /scenes, Adult Empire /clip) are not the movie and are ignored.
  function movieKeyOf(url) {
    const u = String(url || "").trim();
    let m;
    if ((m = u.match(/^https?:\/\/(?:www\.)?adultdvdmarketplace\.com\/(?:dvd_view_(\d+)\.html|xcart\/adult_dvd\/dvd_view\.php\?adult_dvd_id=(\d+))(?:[&#?].*)?$/i))) {
      const id = m[1] || m[2];
      return { src: "adm", key: "adm:" + id, url: "https://www.adultdvdmarketplace.com/dvd_view_" + id + ".html" };
    }
    if ((m = u.match(/^https?:\/\/(?:www\.)?adultfilmdatabase\.com\/video\/([a-z0-9._~%/-]+)(?:[?#].*)?$/i)))
      return { src: "afdb", key: "afdb:" + m[1].toLowerCase().replace(/\/+$/, ""), url: u };
    if ((m = u.match(/iafd\.com\/title\.rme\/(.+?)\/?(?:[?#]|$)/i))) return { src: "iafd", key: `iafd:${lc(m[1]).replace(/\.htm$/, "")}`, url: u };
    if ((m = u.match(/data18\.com\/movies\/(\d+)/i))) return { src: "data18", key: `data18:${m[1]}`, url: u };
    if ((m = u.match(/adult(?:dvd)?empire\.com\/(\d+)\//i))) return { src: "ade", key: `ade:${m[1]}`, url: u };
    if ((m = u.match(/theporndb\.net\/movies\/([^/?#]+)/i))) return { src: "tpdb", key: `tpdb:${lc(m[1])}`, url: u };
    return null;
  }
  const tpdbSceneOf = (url) => { const m = String(url || "").match(/theporndb\.net\/scenes\/([^/?#]+)/i); return m ? m[1] : null; };

  // "Some Movie 2 - Scene 3 - Names.mp4", "Some.Movie.2.Sc3", "Some Movie
  // 2 scene 03": the movie's title and the scene's number.
  const SCENE_RX = /^(.*?[a-z0-9)\]!?'])\s*(?:[-_.,:|~]+\s*|\s+)(?:scene|sc|szene|escena)\s*[-_.#]?\s*0*(\d{1,2})(?!\d)/i;
  function sceneNumberOf(text) {
    const t = String(text || "").replace(/\.[a-z0-9]{2,4}$/i, "").replace(/[._]+/g, " ").replace(/\s+/g, " ").trim();
    const m = t.match(SCENE_RX);
    if (!m) return null;
    const title = cleanTitle(m[1]);
    const n = Number(m[2]);
    if (norm(title).length < 2 || !n) return null;
    return { title, n };
  }
  // A title as file names carry it: no leading date or [site] tag, no
  // half-open bracket, dashes for spaces only when there are no spaces.
  function cleanTitle(t) {
    let x = String(t || "").trim();
    if (!/\s/.test(x)) x = x.replace(/-/g, " ");
    x = x.replace(/^\d{4}(\s+\d{1,2}){1,2}\b\s*/, "").replace(/^(\[[^\]]*\]\s*)+/, "");
    if ((x.match(/\(/g) || []).length > (x.match(/\)/g) || []).length) x = x.slice(x.lastIndexOf("(") + 1);
    return x.replace(/[\s\-:|,~]+$/, "").replace(/\s+/g, " ").trim();
  }
  function sceneNameOf(s) {
    for (const t of [s.title, ...(s.files || []).map((f) => f.basename)]) { const r = sceneNumberOf(t); if (r) return r; }
    return null;
  }
  const durOf = (s) => Math.max(0, ...(s.files || []).map((f) => f.duration || 0));

  // Scenes into movies. Movie links join scenes first; a file name then
  // joins scenes with no link to the one movie its other scenes point at.
  // When the same name points at two different movies ("Escort" from two
  // studios), names join nothing beyond the scenes that have no link.
  // `groups` are Stash's existing groups: a movie one of them has a link to,
  // or the same name, adds to that group rather than making another.
  function sharedMovie(rows, groups) {
    if (!rows.length) return null;
    const ids = new Set((rows[0].groups || []).map(x => String(x.group.id)));
    const common = (groups || []).filter(g => ids.has(String(g.id)) &&
      rows.every(s => (s.groups || []).some(x => String(x.group.id) === String(g.id))));
    const linked = common.find(g => (g.urls || []).some(movieKeyOf));
    if (linked || rows.length < 2) return linked || null;
    const members = new Set(rows.map(s => String(s.id)));
    return common.find(g => members.size === rows.length && g.scenes?.length === members.size &&
      g.scenes.every(s => members.has(String(s.id)))) || null;
  }
  function buildCandidates(scenes, groups) {
    const parent = new Map();
    const add = (k) => { if (!parent.has(k)) parent.set(k, k); };
    const find = (k) => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
    const union = (a, b) => { add(a); add(b); const ra = find(a), rb = find(b); if (ra !== rb) parent.set(rb, ra); };
    const rows = [];
    for (const s of scenes) {
      const links = [];
      for (const u of s.urls || []) { const m = movieKeyOf(u); if (m && !links.some((x) => x.key === m.key)) links.push(m); }
      const nm = sceneNameOf(s);
      if (!links.length && !nm) continue;
      links.forEach((l) => add(l.key));
      for (let i = 1; i < links.length; i++) union(links[0].key, links[i].key);
      rows.push({ s, links, nm });
    }
    // names: the link clusters each name touches
    const byName = new Map();
    for (const r of rows) if (r.nm) { const k = `n:${norm(r.nm.title)}`; if (!byName.has(k)) byName.set(k, []); byName.get(k).push(r); }
    for (const [k, list] of byName) {
      add(k);
      const roots = new Set(list.filter((r) => r.links.length).map((r) => find(r.links[0].key)));
      if (roots.size <= 1) for (const r of list) union(k, r.links.length ? r.links[0].key : k);
    }
    const out = new Map();
    for (const r of rows) {
      const root = find(r.links.length ? r.links[0].key : `n:${norm(r.nm.title)}`);
      if (!out.has(root)) out.set(root, { key: root, links: [], names: [], scenes: [] });
      const c = out.get(root);
      for (const l of r.links) if (!c.links.some((x) => x.key === l.key)) c.links.push(l);
      if (r.nm) c.names.push(r.nm.title);
      c.scenes.push({ id: String(r.s.id), n: r.nm ? r.nm.n : null, scene: r.s });
    }
    // existing groups, by their movie links and by name
    const gByKey = new Map(), gByName = new Map();
    for (const g of groups || []) {
      for (const u of g.urls || []) { const m = movieKeyOf(u); if (m) gByKey.set(m.key, g); }
      gByName.set(norm(g.name), g);
    }
    const list = [];
    for (const c of out.values()) {
      const counts = new Map();
      for (const n of c.names) counts.set(n, (counts.get(n) || 0) + 1);
      const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
      c.title = best ? best[0] : titleFromScenes(c.scenes);
      c.group = sharedMovie(c.scenes.map(x => x.scene), groups) || c.links.map((l) => gByKey.get(l.key)).find(Boolean) || gByName.get(norm(c.title)) || null;
      for (const x of c.scenes) x.inGroup = !!c.group && (x.scene.groups || []).some((sg) => String(sg.group.id) === String(c.group.id));
      // IAFD lists long web scenes as titles too, so a long file with only
      // an IAFD link is usually one long scene; a DVD site or a "Scene N"
      // name says it is a movie (checked against its length once looked up)
      c.full = c.scenes.some((x) => durOf(x.scene) >= FULL_SEC) && (c.names.length > 0 || c.links.some((l) => l.src !== "iafd"));
      c.byName = !c.links.length;
      c.studios = [...new Set(c.scenes.map((x) => x.scene.studio && x.scene.studio.name).filter(Boolean))];
      c.scenes.sort((a, b) => (a.n ?? 99) - (b.n ?? 99) || String(a.scene.title || "").localeCompare(String(b.scene.title || "")));
      list.push(c);
    }
    return list.sort((a, b) => b.scenes.length - a.scenes.length || a.title.localeCompare(b.title));
  }
  // a scene's title, or its file name, without "Scene N" and the file type
  function titleFromScenes(scenes) {
    const s = scenes[0] && scenes[0].scene;
    if (!s) return "";
    const t = s.title || (s.files && s.files[0] && s.files[0].basename) || "";
    return String(t).replace(/\.[a-z0-9]{2,4}$/i, "").replace(/[._]+/g, " ").trim();
  }
  // What a movie still needs: none = nothing to do here.
  let markedDone=new Set(), savingDone=false, doneRevision=0;
  const doneKey=c=>c.scenes.map(x=>String(x.id)).sort().join(",");
  const isMarked=c=>markedDone.has(doneKey(c));
  function candidateState(c) {
    if(isMarked(c))return "done";
    const todo = c.scenes.filter((x) => !x.inGroup).length;
    if (!todo) return "done";
    if (c.group) return "add";
    if (c.scenes.length >= 2) return "multi";
    if (c.full) return "full";
    return "single";
  }
  // Find lists these: something left to make, and more than one lone short scene.
  const visible = (c) => { const st = candidateState(c); return st !== "done" && st !== "single"; };

  // Durations as scrapers and sites write them: "1:58:00", "118 min",
  // "1h 58m", "7080". A bare number up to 600 is minutes.
  function parseDuration(v) {
    if (v == null || v === "") return null;
    if (typeof v === "number") return v > 0 ? Math.round(v) : null;
    const s = String(v).trim().toLowerCase();
    let m;
    if ((m = s.match(/^(\d+):(\d{1,2}):(\d{1,2})$/))) return +m[1] * 3600 + +m[2] * 60 + +m[3];
    if ((m = s.match(/^(\d+):(\d{1,2})$/))) return +m[1] * 60 + +m[2];
    if ((m = s.match(/^(?:(\d+)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?|s)?)?)?\s*(?:(\d+)\s*s(?:ec(?:onds?)?)?)?$/)) && (m[1] || m[2] || m[3]))
      return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
    if (/^\d+(\.\d+)?$/.test(s)) { const n = Number(s); return n <= 600 ? Math.round(n * 60) : Math.round(n); }
    return null;
  }
  const pad2 = (n) => String(n).padStart(2, "0");
  function fmtTime(sec) {
    const s = Math.max(0, Math.round(sec || 0)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h ? `${h}:${pad2(m)}:${pad2(s % 60)}` : `${m}:${pad2(s % 60)}`;
  }
  function fmtLong(sec) {
    const m = Math.round((sec || 0) / 60);
    return m >= 60 ? `${Math.floor(m / 60)}h ${pad2(m % 60)}m` : `${m}m`;
  }
  function parseTime(text) {
    const s = String(text || "").trim();
    let m;
    if ((m = s.match(/^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/))) return +m[1] * 3600 + +m[2] * 60 + +m[3];
    if ((m = s.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/))) return +m[1] * 60 + +m[2];
    if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
    return null;
  }

  // ThePornDB's movie, in the shape the rest of this file uses.
  function tpdbMovie(d) {
    if (!d) return null;
    const names = (list) => (list || []).map((p) => p && (p.name || p.full_name)).filter(Boolean);
    return {
      id: String(d.id ?? d._id ?? ""), slug: d.slug || "", title: d.title || "", date: d.date || "", duration: parseDuration(d.duration),
      synopsis: d.description || "", director: names(d.directors)[0] || "", studio: (d.site && d.site.name) || "",
      url: d.slug ? `https://theporndb.net/movies/${d.slug}` : "",
      front: d.poster || d.image || "", back: d.back_image || "",
      scenes: (d.scenes || []).map((x) => ({ ids: [x.id, x._id, x.slug, x.uuid].filter((v) => v != null && v !== "").map((v) => lc(v)),
        title: x.title || "", duration: parseDuration(x.duration), performers: names(x.performers), url: x.url || "" })),
      markers: (d.markers || []).map((x) => ({ title: x.title || "", start: parseDuration(x.start_time) ?? Number(x.start_time) })).filter((x) => Number.isFinite(x.start)),
    };
  }
  // A library scene's place in ThePornDB's list: its ThePornDB id (a link
  // or a stash-box id), else the number in its file name.
  function tpdbIndexOf(scene, n, movie) {
    if (!movie || !movie.scenes.length) return null;
    const ids = new Set();
    for (const u of scene.urls || []) { const t = tpdbSceneOf(u); if (t) ids.add(lc(t)); }
    for (const sid of scene.stash_ids || []) if (/theporndb/i.test(sid.endpoint)) ids.add(lc(sid.stash_id));
    const i = movie.scenes.findIndex((x) => x.ids.some((v) => ids.has(v)));
    if (i >= 0) return i + 1;
    return n && n <= movie.scenes.length ? n : null;
  }
  // Scene numbers: ThePornDB's order, the file names' numbers, then
  // whatever is left in the order shown, never reusing a number.
  function sceneOrder(c, movie) {
    const used = new Set(), out = new Map();
    for (const x of c.scenes) {
      const i = tpdbIndexOf(x.scene, x.n, movie) ?? x.n;
      if (i && !used.has(i)) { used.add(i); out.set(x.id, i); }
    }
    let next = 1;
    for (const x of c.scenes) {
      if (out.has(x.id)) continue;
      while (used.has(next)) next += 1;
      used.add(next); out.set(x.id, next);
    }
    return out;
  }
  function missingScenes(c, movie, order) {
    if (!movie || !movie.scenes.length) return [];
    const have = new Set(order.values());
    return movie.scenes.map((x, i) => ({ ...x, n: i + 1 })).filter((x) => !have.has(x.n));
  }

  // The group's fields from what was found: a Stash group scraper first,
  // ThePornDB for what it lacks. Studio and tags only when Stash already
  // has them (stored_id); nothing is made on the side.
  // `parked`: tag ids no match may add, Tags Toolkit's own and parked tags
  // (parkedTags); they are left out of tag_ids and named in parked_tags.
  function mergeDetails(title, links, scraped, movie, parked) {
    const sc = scraped || {}, mv = movie || {};
    const pk = new Set([...(parked || [])].map(String));
    const tags = (sc.tags || []).filter((t) => t.stored_id);
    const urls = [];
    const addUrl = (u) => { if (u && !urls.includes(u)) urls.push(u); };
    (sc.urls || []).forEach(addUrl);
    links.forEach((l) => addUrl(l.url));
    addUrl(mv.url);
    return {
      name: String(sc.name || mv.title || title || "").trim(),
      aliases: sc.aliases || "",
      date: sc.date || mv.date || "",
      duration: parseDuration(sc.duration) || mv.duration || null,
      director: sc.director || mv.director || "",
      synopsis: sc.synopsis || mv.synopsis || "",
      studio_id: sc.studio && sc.studio.stored_id ? String(sc.studio.stored_id) : mv.studio_id ? String(mv.studio_id) : null,
      studio_name: (sc.studio && sc.studio.name) || mv.studio || "",
      tag_ids: tags.filter((t) => !pk.has(String(t.stored_id))).map((t) => String(t.stored_id)),
      parked_tags: tags.filter((t) => pk.has(String(t.stored_id))).map((t) => t.name || String(t.stored_id)),
      urls,
      front_image: sc.front_image || mv.front || "",
      back_image: sc.back_image || mv.back || "",
    };
  }
  const hasCover = (path) => !!path && !/[?&]default=true/.test(path);
  // Only what the group lacks. A name, a date or a cover the user set is
  // never replaced; links and tags are added to, not swapped.
  function gapFill(group, d) {
    const up = {}, what = [];
    const empty = (v) => v == null || v === "" || v === 0;
    if (empty(group.date) && d.date) { up.date = d.date; what.push("date"); }
    if (empty(group.duration) && d.duration) { up.duration = d.duration; what.push("length"); }
    if (empty(group.director) && d.director) { up.director = d.director; what.push("director"); }
    if (empty(group.synopsis) && d.synopsis) { up.synopsis = d.synopsis; what.push("synopsis"); }
    if (empty(group.aliases) && d.aliases) { up.aliases = d.aliases; what.push("aliases"); }
    if (!group.studio && d.studio_id) { up.studio_id = d.studio_id; what.push("studio"); }
    if (!hasCover(group.front_image_path) && d.front_image) { up.front_image = d.front_image; what.push("cover"); }
    if (!hasCover(group.back_image_path) && d.back_image) { up.back_image = d.back_image; what.push("back cover"); }
    const urls = [...(group.urls || [])];
    for (const u of d.urls || []) if (!urls.includes(u)) urls.push(u);
    if (urls.length > (group.urls || []).length) { up.urls = urls; what.push("links"); }
    const tags = (group.tags || []).map((t) => String(t.id));
    const more = (d.tag_ids || []).filter((t) => !tags.includes(t));
    if (more.length) { up.tag_ids = tags.concat(more); what.push("tags"); }
    return { up, what };
  }
  // What a group update replaced, for undo (covers cannot be taken back).
  function groupBefore(group, up) {
    const b = {};
    for (const k of Object.keys(up)) {
      if (k === "front_image" || k === "back_image") continue;
      if (k === "studio_id") b.studio_id = group.studio ? String(group.studio.id) : null;
      else if (k === "tag_ids") b.tag_ids = (group.tags || []).map((t) => String(t.id));
      else if (k === "urls") b.urls = group.urls || [];
      else b[k] = group[k] ?? null;
    }
    return b;
  }
  // A scene's groups with this one added or renumbered; the others ride
  // through untouched.
  function withGroup(sceneGroups, groupId, index) {
    const out = (sceneGroups || []).map((g) => ({ group_id: String(g.group ? g.group.id : g.group_id), scene_index: g.scene_index ?? null }));
    const i = out.findIndex((g) => g.group_id === String(groupId));
    if (i >= 0) out[i] = { group_id: String(groupId), scene_index: index ?? out[i].scene_index };
    else out.push({ group_id: String(groupId), scene_index: index ?? null });
    return out;
  }
  // The movie's studio, date and director on a scene that has none.
  function sceneFill(scene, d, groupStudioId) {
    const up = {};
    const studio = d.studio_id || groupStudioId || null;
    if (!scene.studio && studio) up.studio_id = studio;
    if (!scene.date && d.date) up.date = d.date;
    if (!scene.director && d.director) up.director = d.director;
    return up;
  }
  const sceneBefore = (scene) => ({
    groups: (scene.groups || []).map((g) => ({ group_id: String(g.group.id), scene_index: g.scene_index ?? null })),
    studio_id: scene.studio ? String(scene.studio.id) : null, date: scene.date || null, director: scene.director || null,
  });
  // A scene read fresh for Undo in the shape Movies.py's scene_before logs.
  const sceneNow = (scene) => ({ ...sceneBefore(scene), title: scene.title || "", details: scene.details || "",
    urls: [...(scene.urls || [])], performer_ids: (scene.performers || []).map((p) => String(p.id)),
    tag_ids: (scene.tags || []).map((t) => String(t.id)),
    stash_ids: (scene.stash_ids || []).map((x) => ({ endpoint: x.endpoint, stash_id: x.stash_id })) });

  // Undo by difference (audit 2026-11-03, the toolkits' shared rule): Undo
  // used to write `before` back whole, so a tag, link or movie the scene got
  // after the save was lost with it (rule 5). Now a list loses only what the
  // save added and gets back what it removed, in the order it has now; a
  // single value goes back only while it is still what the save wrote, and
  // is otherwise left and named. `entry` is {before, after, fields}; `now`
  // the item read fresh, in the same shape. Entries without `after` (saved
  // before 1.6.2) keep the old whole write: the caller does that.
  const undoKey = (f, x) => (f === "groups" ? String(x && x.group_id) : f === "stash_ids" ? `${x && x.endpoint}|${x && x.stash_id}`
    : x && typeof x === "object" ? String(x.id) : f === "aliases" ? String(x).trim().toLowerCase() : String(x));
  const undoSame = (a, b) => String(a ?? "").trim() === String(b ?? "").trim();
  function undoList(f, before, after, now) {
    const k = (x) => undoKey(f, x);
    const bk = new Set(before.map(k)), ak = new Set(after.map(k)), nk = new Set(now.map(k));
    let changed = false;
    const out = now.filter((x) => bk.has(k(x)) || !ak.has(k(x))).map((x) => {
      // a movie the scene was in before: its number goes back only while
      // it is still the one the save wrote (renumbering is a single value)
      if (f !== "groups" || !bk.has(k(x)) || !ak.has(k(x))) return x;
      const b = before.find((y) => k(y) === k(x)), a = after.find((y) => k(y) === k(x));
      if (undoSame(a.scene_index, b.scene_index)) return x;
      if (undoSame(x.scene_index, a.scene_index)) return { ...x, scene_index: b.scene_index ?? null };
      changed = true;
      return x;
    });
    for (const x of before) if (!ak.has(k(x)) && !nk.has(k(x))) out.push(x);
    return { list: out, changed };
  }
  function undoInput(entry, now) {
    const input = {}, changed = [];
    for (const f of entry.fields || Object.keys(entry.before || {})) {
      if (!(f in (entry.before || {})) || !(f in (entry.after || {}))) continue;
      const b = entry.before[f], a = entry.after[f], n = now[f];
      if (Array.isArray(b) || Array.isArray(a)) {
        const r = undoList(f, b || [], a || [], n || []);
        if (r.changed) changed.push(f);
        if (JSON.stringify(r.list) !== JSON.stringify(n || [])) input[f] = r.list;
      } else if (undoSame(n, a)) { if (!undoSame(n, b)) input[f] = b ?? null; }
      else if (!undoSame(n, b)) changed.push(f);
    }
    return { input, changed };
  }
  // A studio a run made is removed by Undo only while nothing uses it.
  const studioUnused = (st) => !!st && !(st.scene_count || st.image_count || st.gallery_count || st.performer_count || st.group_count ||
    st.scene_marker_count || (st.child_studios || []).length);
  // 1.0's chapter markers that may move into the custom field: the chapter
  // tag as their primary tag and no other tag. A marker the user tagged
  // further is a marker of theirs; it stays (audit 2026-11-03).
  const legacyChapter = (x, tagId) => !!x && !!x.primary_tag && String(x.primary_tag.id) === String(tagId) &&
    (x.tags || []).every((t) => String(t.id) === String(tagId));
  // A movie's own page: /groups/12 and /groups/12/scenes, not /groups/123.
  const onGroupPage = (path, id) => new RegExp(`^/groups/${id}(/|$)`).test(path);

  // Where each scene starts in a full-movie file: ThePornDB's markers, else
  // its scene lengths added up and stretched to the file (a DVD rip rarely
  // matches the listed lengths exactly). The user nudges them while watching.
  function chapterGuess(movie, fileSec) {
    if (!movie) return [];
    const label = (i, perf) => `Scene ${i + 1}${perf && perf.length ? ` · ${perf.slice(0, 3).join(", ")}` : ""}`;
    if (movie.markers && movie.markers.length >= 2)
      return movie.markers.slice().sort((a, b) => a.start - b.start).map((m, i) => ({ title: m.title || label(i), seconds: Math.round(m.start) }));
    const lens = movie.scenes.map((x) => x.duration || 0);
    if (!lens.length || lens.some((x) => !x)) return [];
    const total = lens.reduce((a, b) => a + b, 0);
    const k = fileSec && Math.abs(fileSec - total) / total > 0.03 ? fileSec / total : 1;
    let at = 0;
    return movie.scenes.map((x, i) => { const r = { title: label(i, x.performers), seconds: Math.round(at * k) }; at += lens[i]; return r; });
  }
  // C adds a chapter where the player is: "Scene n", n its place among the
  // scene's chapters; none within 3 s of another.
  function chapterTitleAt(chapters, seconds) {
    if (chapters.some((x) => Math.abs(x.seconds - seconds) < 3)) return null;
    return `Scene ${chapters.filter((x) => x.seconds < seconds).length + 1}`;
  }
  // Shift+C removes the chapter being watched: the last one at or before
  // the player's time (a second of slack for a press right on it).
  function nearestChapter(chapters, seconds) {
    const before = chapters.filter((x) => x.seconds <= seconds + 1).sort((a, b) => b.seconds - a.seconds);
    return before[0] || null;
  }
  // Stash places a timeline dot at "calc(<percent>% - 3px)"; its time back.
  function dotSeconds(left, duration) {
    const m = String(left || "").match(/(-?[\d.]+)%/);
    return m && duration ? (Number(m[1]) / 100) * duration : null;
  }
  // A scene's chapter changes, gathered into one History entry. Undo takes
  // them back: made ones go, changed ones get their first values back,
  // removed ones come back as they were before the batch. A chapter made
  // and then removed in the same batch leaves nothing to undo.
  // Chapters in a scene's custom field: a JSON string of [{t, s}] (title,
  // seconds). User, 1.0.x: chapters as markers made Stash generate marker
  // previews for every one; a custom field is just data. Reading accepts
  // the parsed array too, and drops anything malformed rather than failing.
  function parseChapters(customFields) {
    let v = customFields && customFields[CHAPTER_FIELD];
    if (typeof v === "string") { try { v = JSON.parse(v); } catch (_) { return []; } }
    if (!Array.isArray(v)) return [];
    return v.map((x) => ({ title: String((x && (x.t ?? x.title)) || "").trim(), seconds: Number(x && (x.s ?? x.seconds)) }))
      .filter((x) => x.title && Number.isFinite(x.seconds) && x.seconds >= 0)
      .sort((a, b) => a.seconds - b.seconds);
  }
  function chaptersValue(list) {
    const rows = (list || []).filter((x) => x && x.title && Number.isFinite(Number(x.seconds)))
      .map((x) => ({ t: String(x.title), s: Math.round(Number(x.seconds) * 10) / 10 })).sort((a, b) => a.s - b.s);
    return rows.length ? JSON.stringify(rows) : null;
  }
  // Two lists into one: a chapter within a second of one already there is
  // the same chapter (the first list's name wins).
  function mergeChapters(a, b) {
    const out = (a || []).map((x) => ({ title: x.title, seconds: x.seconds }));
    for (const x of b || []) if (!out.some((y) => Math.abs(y.seconds - x.seconds) < 1)) out.push({ title: x.title, seconds: x.seconds });
    return out.sort((p, q) => p.seconds - q.seconds);
  }
  // The update for a scene: `partial` keeps every other custom field the
  // scene has; no chapters removes the field.
  function chaptersUpdate(sceneId, list) {
    const v = chaptersValue(list);
    return { id: String(sceneId), custom_fields: v ? { partial: { [CHAPTER_FIELD]: v } } : { remove: [CHAPTER_FIELD] } };
  }


  // Is this file the whole movie (chapters make sense), or one scene of it
  // (they do not)? A single 75-minute scene of a movie was offered chapters
  // and a guess from the movie's scene list (user report, 0.3.2). A file
  // named "... Scene 5" is a scene; a whole movie runs an hour or more; then
  // by the movie's length when known (ThePornDB's is sometimes short: it
  // gives one movie 45 min, so length alone let a 35-min scene in), else
  // only when it is the movie's only scene.
  function wholeMovie(fileSec, groupSec, groupScenes, numbered) {
    if (!fileSec || numbered || fileSec < 3600) return false;
    if (groupSec > 0) return fileSec >= groupSec * 0.7;
    return groupScenes === 1 && fileSec >= FULL_SEC;
  }
  // Where a pin sits on the timeline, in percent of the file's length.
  const pinPct = (seconds, dur) => (dur > 0 ? Math.round(Math.max(0, Math.min(100, (seconds / dur) * 100)) * 1000) / 1000 : 0);
  // Suggested chapters for a whole-movie file, best source first:
  // Adult Empire's scene times when the file is the movie's length (exact),
  // ThePornDB's markers (exact), Adult Empire's times stretched to the
  // file, ThePornDB's scene lengths added up (both estimated).
  function suggestChapters(ae, movie, fileSec) {
    const name = (i, perf) => `Scene ${i + 1}${perf && perf.length ? ` · ${perf.slice(0, 3).join(", ")}` : ""}`;
    const sc = ((ae && ae.scenes) || []).filter((x) => x.start != null).sort((a, b) => a.start - b.start);
    const aeLen = (ae && ae.length) || (sc.length ? sc[sc.length - 1].end : 0);
    const aeRows = (k) => sc.map((x, i) => ({ title: name(i, x.performers), seconds: Math.round(x.start * k) }));
    const close = sc.length >= 2 && fileSec && aeLen && Math.abs(fileSec - aeLen) / aeLen <= 0.03;
    if (close) return { rows: aeRows(1), kind: "exact", from: "Adult Empire's scene times" };
    if (movie && movie.markers && movie.markers.length >= 2) return { rows: chapterGuess(movie, fileSec), kind: "exact", from: "ThePornDB's markers" };
    if (sc.length >= 2 && fileSec && aeLen) return { rows: aeRows(fileSec / aeLen), kind: "estimated", from: "Adult Empire's scene times, stretched to your file" };
    const g = chapterGuess(movie, fileSec);
    if (g.length) return { rows: g, kind: "estimated", from: "ThePornDB's scene lengths" };
    return { rows: [], kind: "none", from: "" };
  }
  // Markers to make, change and remove so the scene's chapters match `rows`.
  function chapterOps(existing, rows) {
    const make = [], change = [], keep = new Set();
    for (const r of rows) {
      if (r.id) { keep.add(r.id); const e = existing.find((x) => x.id === r.id); if (e && (e.title !== r.title || Math.abs(e.seconds - r.seconds) > 0.4)) change.push(r); }
      else make.push(r);
    }
    return { make, change, remove: existing.filter((x) => !keep.has(x.id)) };
  }

  // The Chapters tab's list: the one picked, unless it has emptied (Find
  // chapters empties "Not looked up", and its chip goes: the tab showed
  // "Nothing here" with 31 to review, 1.0.0), then what needs doing next.
  function chapterFilter(kinds, cur) {
    if (kinds[cur] && kinds[cur].length) return cur;
    return kinds.review.length ? "review" : kinds.todo.length ? "todo" : "done";
  }

  function trimLog(list, max) { return list.length > max ? list.slice(list.length - max) : list; }

  // Tags Toolkit (another plugin here) parks unused tags under its "Unused"
  // tag and marks the group and category tags it makes with this at the
  // start of their description. A match never adds those (audit A5); a tag
  // a scene or movie already has stays (rule 5). Movies.py and Scene
  // Toolkit do the same (tag_atlas_parked).
  const ORG_MARK = "Made by Tag Atlas";
  const PARKED_UNDER = "Unused";
  function parkedTags(tags) {
    const out = new Set();
    for (const t of tags || []) {
      if (!String(t.description || "").startsWith(ORG_MARK)) continue;
      out.add(String(t.id));
      if (lc(t.name) === lc(PARKED_UNDER)) for (const c of t.children || []) if (c && c.id != null) out.add(String(c.id));
    }
    return out;
  }
  // A JSON value kept in the plugin config, or `dflt` when there is none.
  // One that does not parse stops the write (rule 5): writing over it would
  // lose what it held (audit C3).
  function storedJson(mine, key, dflt, ok) {
    const raw = mine ? mine[key] : null;
    if (raw == null || raw === "") return dflt;
    let v;
    try { v = typeof raw === "string" ? JSON.parse(raw) : raw; } catch (_) { v = undefined; }
    if (v === undefined || (ok && !ok(v))) throw new Error(`the stored “${key}” could not be read; nothing was changed`);
    return v;
  }
  const isMap = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  // "0.10.2" against "0.9": numbers part by part (Scenes Toolkit's, the same)
  function verAtLeast(v, want) {
    const a = String(v || "0").split(".").map((x) => parseInt(x, 10) || 0), b = String(want).split(".").map((x) => parseInt(x, 10) || 0);
    for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
    return true;
  }
  // The page asked a background run to stop, the run goes on, and the
  // stored runStop is not its id: the ask was lost (the run's own write
  // landed over it, audit A10), so the page asks again.
  // How long a message stays (THEME: done 3 s, error 8 s; one with an Undo
  // 8 s, long enough to reach the button): the review bar's status slot. The
  // toast is the suite runtime's (RT.toast), which times its kinds the same.
  function toastSpec(kind, undo) {
    const k = ["info", "done", "warn", "error"].includes(kind) ? kind : "info";
    return { kind: k, ms: k === "error" || k === "warn" || undo ? 8000 : 3000 };
  }
  // "/movies?tab=chapters" (Insights' links, a new tab or a reload) opens
  // that tab; only a tab the page has counts, and ?g= (one movie) wins.
  // 1.8.0 (audit 2026-11-10): the tab stays in the address (it was stripped
  // after use) and a click on a tab writes it there (tabUrl), so a reload or
  // a copied link opens the same tab.
  const TAB_NAMES = ["find", "folder", "movies", "full", "chapters", "audit", "history", "sources"];
  function tabFromUrl(search) {
    const q = new URLSearchParams(search || "");
    const t = q.get("tab");
    return { tab: !q.get("g") && TAB_NAMES.includes(t) ? t : null };
  }
  // The address's query with this tab in it, every other parameter kept;
  // only ?g= goes: a tab is the whole list, not the one movie.
  function tabUrl(search, tab) {
    const q = new URLSearchParams(search || "");
    q.delete("g");
    q.set("tab", tab);
    return `?${q.toString()}`;
  }
  // 1.8.0 (audit 2026-11-10, S3): the scene reads that find movies run three
  // at a time and land in any order. Put together in the finders' own order
  // (a later finder's copy of a scene wins, as when they ran one after the
  // other), so the movies' keys, which the look-ups and the scan's results
  // are kept under, never depend on which read answered first.
  function foundScenes(parts) {
    const all = new Map();
    for (const list of parts || []) for (const s of list || []) all.set(String(s.id), s);
    return [...all.values()];
  }
  // 1.8.0 (audit 2026-11-10, MV6): History said "0 movies made, 0 scenes
  // changed" under a chapter batch. A batch is worded by what it did, the
  // parts that are zero left out.
  function batchWords(b) {
    const n = (k, w, ws) => `${k.toLocaleString()} ${k === 1 ? w : ws || `${w}s`}`;
    const out = [], x = b || {};
    const groups = x.groups || [], made = groups.filter((g) => g && g.made).length, other = groups.length - made;
    if (made) out.push(`${n(made, "movie")} made`);
    if (other) out.push(`${n(other, "movie")} ${x.kind === "link" ? "given a link" : "filled in"}`);
    const sc = (x.scenes || []).length;
    if (sc) out.push(x.kind === "order" ? `order saved for ${n(sc, "scene")}` : `${n(sc, "scene")} changed`);
    const st = (x.studios || []).length;
    if (st) out.push(`${n(st, "studio")} added`);
    const ch = x.chapters || [], mk = x.markers || {};
    if ((mk.removed || []).length) out.push(`${n(mk.removed.length, "chapter")} moved out of markers`);
    else if (ch.length) out.push(`chapters ${ch.every((c) => !((c && c.before) || []).length) ? "added to" : "changed in"} ${n(ch.length, "scene")}`);
    // 1.0 kept chapters as markers
    if ((mk.made || []).length) out.push(`${n(mk.made.length, "chapter")} added`);
    if ((mk.changed || []).length) out.push(`${n(mk.changed.length, "chapter")} changed`);
    return out.length ? out.join(", ") : "nothing changed";
  }
  // Click again (THEME, audit 2026-11-10): armed for 6 s, and the second
  // click counts only 400 ms after the first, so a double-click never confirms.
  const ARM_MS = 6000, ARM_MIN_MS = 400;
  const armReady = (at, now) => now - (at || 0) >= ARM_MIN_MS;
  // 1.8.0 (audit 2026-11-10, S1): the two switches Stash's own pages need
  // ("Keep the name Groups", "Turn off the C key") as kept in sessionStorage
  // for ten minutes: { keep, nokey, at }, or null when there is none. One
  // older than that is still shown at once (no flicker) and read again.
  const NAME_TTL = 10 * 60000;
  function nameCacheOf(raw, now) {
    let v = null;
    try { v = JSON.parse(raw || "null"); } catch (_) { return null; }
    if (!v || typeof v !== "object" || typeof v.at !== "number") return null;
    return { keep: !!v.keep, nokey: !!v.nokey, at: v.at, fresh: now - v.at >= 0 && now - v.at < NAME_TTL };
  }
  const stopLost = (mine, run) => !!(run && run.stopAsked && !run.here && !run.finishedAt && run.id && String((mine || {}).runStop || "") !== run.id);
  // C and Shift+C while watching (audit A3, THEME's keyboard rules): not
  // while typing, not with Ctrl/Meta/Alt, not when someone else already
  // used the key, not held down.
  // An open sheet on /movies owns the keyboard (THEME, as the toolkits'
  // sheets): Esc closes it, Tab, Enter and the scrolling keys keep their
  // default but go no further, every other unmodified key outside a text
  // box is stopped, so nothing behind it acts (Stash's shortcuts,
  // IntifaceSync's output keys). Before 1.5.3 the sheet took no keys at all
  // and Esc only worked with focus inside the page (2026-10-20 audit MV2).
  const SHEET_PASS = new Set(["Tab", "Enter", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);
  function sheetKeyFate(ev) {
    if (!ev || ev.ctrlKey || ev.metaKey || ev.altKey) return "ignore";
    const t = ev.target;
    if (RT.isTextEntry(t)) return "ignore";
    if (/^(Shift|Control|Alt|Meta|CapsLock)$/.test(String(ev.key || ""))) return "ignore";
    if (ev.key === "Escape") return "close";
    return SHEET_PASS.has(ev.key) ? "pass" : "swallow";
  }
  function chapterKey(ev) {
    if (!ev || ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey || ev.repeat) return null;
    if (ev.key !== "c" && ev.key !== "C") return null;
    const t = ev.target;
    if (RT.isTextEntry(t)) return null;
    return ev.shiftKey ? "remove" : "add";
  }

  // Labels only: Stash's own text, so "Sub-Groups" and the like stay.
  function movieLabel(text) {
    const t = String(text);
    if (/^\s*Groupes\s*$/.test(t)) return t.replace("Groupes","Films");
    if (/^\s*Groupe\s*$/.test(t)) return t.replace("Groupe","Film");
    if (/^\s*Groups\s*$/.test(t)) return t.replace("Groups", "Movies");
    if (/^\s*Group\s*$/.test(t)) return t.replace("Group", "Movie");
    return null;
  }

  // ── 1.3.0: Find as Scan -> Review -> Done ────────────────────────────
  // What a look-up was made from: a scan's result is used only while the
  // movie's title and links are the same (Movies.py stores it as `sig`).
  const scanSig = (c) => [c.title || "", (c.links || []).map((l) => l.url).sort().join(",")].join("|");
  // A movie's pile on Find, in Galleries Toolkit's words: ready (found, or
  // matched by name), needs a pick, nothing found, not scanned.
  const PILE = { found: "ready", byname: "ready", pick: "pick", notfound: "notfound", linked: "todo", names: "todo", done: "done" };
  const pileOf = (status) => PILE[status] || "todo";
  // Where Find's step card is: Scan before anything was scanned, Review
  // while something is ready, needs a pick or is not scanned, else Done.
  function flowStep(n) {
    if (n.scanning) return "scan";
    if (n.todo && !((n.ready || 0) + (n.pick || 0) + (n.notfound || 0))) return "scan";
    if (n.ready || n.pick || n.todo) return "review";
    return "done";
  }
  // The one primary button on the Review step: the first of these there is.
  const flowPrimary = (n) => (n.ready ? "ready" : n.pick ? "pick" : n.todo ? "scan" : "");
  // A scan's results into the page's look-ups: one made from the movie as
  // the page reads it now (`sig`), and newer than what the page has.
  function mergeScan(look, entries, sigFor) {
    const took = [];
    for (const key of Object.keys(entries || {})) {
      const e = entries[key];
      if (!e || e.v !== CACHE_V) continue;
      const sig = sigFor(key);
      if (sig == null || e.sig !== sig) continue;
      const cur = look.get(key);
      if (cur && (cur.state === "busy" || (cur.state === "ok" && (cur.at || 0) >= (e.at || 0)))) continue;
      look.set(key, { state: "ok", scraped: e.scraped || null, movie: e.movie || null, pick: e.pick || null, notes: e.notes || [], choices: e.choices || [],
        searched: e.searched || [], at: e.at || 0, bg: true });
      took.push(key);
    }
    return took;
  }
  // A focused match card picks on Enter or Space.
  const pickKey = (ev) => !!ev && (ev.key === "Enter" || ev.key === " ") && !ev.ctrlKey && !ev.metaKey && !ev.altKey;

  // ── 1.6.0: the scan's plan, pure, so the server can plan the same ──────
  // Where a movie stands from its look-up `r` (S.look's entry) and whether
  // a make run said it needs a pick (statusOf reads both from S).
  function statusFor(c, r, pickKeyed) {
    if (candidateState(c) === "done") return "done";
    if (r && r.state === "ok") {
      const p = r.pick;
      if (p && !p.none && p.auto) return "byname";
      if (r.scraped || r.movie) return "found";
      if ((r.choices || []).length && !p) return "pick";
      return "notfound";
    }
    if (pickKeyed) return "pick";
    return c.links.length ? "linked" : "names";
  }
  // What the server part needs to know about a movie: its title, links,
  // the pick, and per scene what tells it apart (links, studio, date, cast,
  // file names and lengths).
  function candPayloadOf(c, pick) {
    return { key: c.key, title: c.title, links: c.links, pick: pick || null,
      group: c.group ? { studio: c.group.studio ? { name: c.group.studio.name } : null } : null,
      scenes: c.scenes.map((x) => ({ id: x.id, n: x.n, urls: x.scene.urls || [], stash_ids: x.scene.stash_ids || [],
        studio: x.scene.studio ? { name: x.scene.studio.name } : null, date: x.scene.date || "",
        performers: (x.scene.performers || []).map(({id,name,alias_list,stash_ids})=>({id,name,alias_list,stash_ids})),
        files: (x.scene.files || []).map((f) => ({ duration: f.duration, basename: f.basename, folder:(f.path||"").split(/[\\/]/).at(-2)||"" })) })) };
  }
  // Which movies a scan takes: Scan (and the hub's scan) the ones not
  // scanned yet (pileList("todo")), Scan again every one Find lists.
  const scanList = (cands, look, again) => (again ? cands.filter(visible)
    : cands.filter((c) => visible(c) && pileOf(statusFor(c, look.get(c.key), false)) === "todo"));
  // The scan's plan as startScan hands it to the task. Mirrored in
  // Movies.py's server_plan (the "Scan for movies" task plans on the
  // server); scripts/fixtures/scanplan_movies.json keeps them aligned.
  function scanPlanOf(list, again, now, pickOf) {
    const label = again ? "Scan again" : "Movies in your scenes";
    return { id: `r${now}`, kind: "scan", label, again: !!again, items: list.map((c) => ({ ...candPayloadOf(c, pickOf ? pickOf(c.key) : null), sig: scanSig(c) })) };
  }

  // ── The suite's to-do hub (1.4.0) ───────────────────────────────────────
  // Insights' Actions tab lists what each toolkit can do next. These are the
  // piles Find's step card counts (`n`: ready, pick, todo, plus `byname`,
  // the ready ones grouped by file name only, and `gaps`, your movies
  // missing details), as the hub's items. Only the ready pile gets a quick
  // action: the background make the ready sheet starts, every row ticked.
  // Filling in your movies looks each one up afresh, so it keeps its sheet.
  function hubItems(n, page) {
    const find = `${page}?tab=find`;
    const N = (k) => n[k] || 0, one = (k) => N(k) === 1;
    const mv = (k) => (one(k) ? "movie" : "movies");
    const byName = N("byname")
      ? ` ${N("byname").toLocaleString()} of them ${N("byname") === 1 ? "is" : "are"} grouped by file name only: Find's list lets you check ${N("byname") === 1 ? "it is" : "they are"} one movie first.` : "";
    return [
      { key: "ready", label: `${mv("ready")} ready to make`, count: N("ready"), tone: "ready", url: find,
        action: { kind: "run", label: "Make in the background",
                  confirm: `Make the ${N("ready").toLocaleString()} ${mv("ready")} ready to make, as a Stash task? Each gets its cover and details from what was found, and its scenes go in, numbered, with your saved options. Scenes keep the movies they are in and only their empty fields are filled; movies that need a pick are left alone.${byName} History can undo it.` } },
      { key: "pick", label: `${mv("pick")} need${one("pick") ? "s" : ""} a pick`, count: N("pick"), tone: "look", action: { kind: "open", url: find } },
      { key: "todo", label: `${mv("todo")} not scanned yet`, count: N("todo"), tone: "info", action: { kind: "open", url: find } },
      { key: "gaps", label: `${mv("gaps")} missing details`, count: N("gaps"), tone: "info", action: { kind: "open", url: `${page}?tab=movies` } },
    ].filter((x) => x.count > 0);
  }
  // The background job as the hub shows it (config key `run`): the scan,
  // or making or filling in movies (Movies.py writes its kind).
  function hubJob(R) {
    if (!R) return null;
    return { kind: R.kind || "make", label: R.label || "", done: R.done || 0, total: R.total || 0,
             finished: !!R.finishedAt, lost: !!R.lost, at: R.finishedAt || R.startedAt || 0 };
  }
  // One background job at a time (one `run` key): the hub is refused the
  // same way Find is.
  const hubBusy = (R) => (R && !R.finishedAt ? "Another Movies Toolkit job is running: wait for it to finish, or stop it on its page." : "");

  // ── 1.9.0: By folder (a forum request: "an 'All scenes by folder' search ...
  // like your Scenes Toolkit has, to search through the files in a specific
  // folder to see if they have matches to the various movie scrape sources").
  // The folders and the folder filter are Scenes Toolkit's own code, the same
  // copy (check_shared.py): fold, groupOf, groupScenes, folderHit, normDir.
  const fold = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  // The pack a file came in: the folder it sits in.
  function groupOf(path) {
    const parts = String(path || "").replace(/\\/g, "/").split("/").filter(Boolean);
    parts.pop();
    return parts.join("/");
  }
  function groupScenes(scenes) {
    const m = new Map();
    for (const s of scenes) {
      const path = ((s.files || [])[0] || {}).path || "";
      const key = groupOf(path) || "/";
      if (!m.has(key)) m.set(key, { key, label: key.split("/").slice(-2).join(" / ") || key, scenes: [] });
      m.get(key).scenes.push(s);
    }
    return [...m.values()].sort((a, b) => b.scenes.length - a.scenes.length || a.key.localeCompare(b.key));
  }
  function folderHit(key, q) {
    const words = fold(lc(q)).split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    const k = fold(lc(key));
    return words.every((w) => k.includes(w));
  }
  const normDir = (p) => String(p || "").replace(/\\/g, "/").replace(/\/+$/, "");
  // The folders a list offers (pure): every folder with its scenes (the
  // most first), narrowed by the words typed; a path typed in (with a slash)
  // that is a parent of folders is offered too, every scene under it.
  // With `paths` (Stash's own folder list, findFolders: read in a second where
  // every scene's path took over half a minute on the user's 26,000 scenes)
  // the folders come from there, by path, without a count.
  function folderList(scenes, q, paths) {
    if (Array.isArray(paths)) {
      const keys = [...new Set(paths.map((p) => normDir(p).replace(/^\/+/, "")).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      const typed = /[\\/]/.test(q || "") ? normDir(q).replace(/^\/+/, "") : "";
      const out = keys.filter((k) => folderHit(k, q) || (typed && (k === typed || k.startsWith(`${typed}/`))))
        .map((k) => ({ key: k, label: k.split("/").slice(-2).join(" / "), n: null }));
      // the folder typed first, and with every folder in it
      if (typed && keys.includes(typed)) out.unshift({ key: typed, label: `${typed.split("/").pop()} (and the folders in it)`, n: null, under: true });
      return out;
    }
    const groups = groupScenes(scenes || []);
    const list = groups.filter((g) => folderHit(g.key, q)).map((g) => ({ key: g.key, label: g.label, n: g.scenes.length }));
    const typed = /[\\/]/.test(q || "") ? normDir(q).replace(/^\/+/, "") : "";
    if (typed && !groups.some((g) => g.key === typed)) {
      const n = (scenes || []).filter((s) => { const p = groupOf(((s.files || [])[0] || {}).path || ""); return p === typed || p.startsWith(`${typed}/`); }).length;
      if (n) list.unshift({ key: typed, label: `${typed.split("/").pop() || typed} (and the folders in it)`, n, under: true });
    }
    return list;
  }
  // a folder's scenes (pure): one of whose files is directly in it, or with `under` anywhere below it
  function folderScenes(scenes, key, under) {
    const k = normDir(key).replace(/^\/+/, "");
    return (scenes || []).filter((s) => (s.files || []).some((f) => { const p = groupOf(f.path || ""); return p === k || (under && p.startsWith(`${k}/`)); }));
  }
  // A folder named after the movie: its last part, without [tags], a year or
  // a resolution in brackets; a folder like "1080p" or "Scenes" is its parent's.
  // A folder at the top of the library, or named with one of these words, names no movie.
  const FOLDER_GENERIC = /^(videos?|vids?|scenes?|clips?|sd|hd|fullhd|4k|\d{3,4}p|cd ?\d+|dis[ck] ?\d+|part ?\d+|movies?|full|new|web-?dl|dvd|data|media|downloads?|torrents?|incoming|complete|done|misc|other|sorted|unsorted|library|xxx|porn)$/i;
  // a performer's pack or a site rip names no movie either
  const FOLDER_PACK = /mega ?pack|site ?rip|\bpack\b|\bcollection\b/i;
  function folderTitle(key) {
    const parts = normDir(key).split("/").filter(Boolean);
    // "03.Movie Scenes", "02 - Scenes": the numbering of a pack's own folders aside
    const bare = (x) => String(x || "").replace(/^\s*\d{1,2}\s*[-_.)]\s*/, "").replace(/^(?:movie|dvd|full)[ ._-]+(?=scenes?$)/i, "").trim();
    let name = parts.pop() || "";
    if (FOLDER_GENERIC.test(bare(name))) name = parts.pop() || "";
    if (!parts.length || FOLDER_GENERIC.test(bare(name)) || FOLDER_PACK.test(name)) return "";
    const t = name.replace(/[._]+/g, " ").replace(/\[[^\]]*\]|\{[^}]*\}/g, " ")
      .replace(/\((?:\d{4}|\d{3,4}p|4k|[^)]*(?:rip|web-?dl|dvd|blu-?ray|x26[45])[^)]*)\)/gi, " ").replace(/\s+/g, " ");
    return FOLDER_GENERIC.test(t.trim()) ? "" : cleanTitle(t);
  }
  // "04.mp4", "04 - Title", "2019-05-01 - 03", "Scene 2.mp4": the scene's number in a movie's own folder
  const LEAD_NUM = /^\s*(?:\d{4}[-. ]\d\d[-. ]\d\d\s*[-_. ]\s*|(?:scene|sc|part|clip)\s*[-_.#]?\s*)?0*(\d{1,2})(?=\s*(?:[-_.)\]]|$))/i;
  // A folder's loose files are one movie only when they look like one: two
  // to FOLDER_LOOSE_MAX of them, or most of them numbered (a studio's or a
  // performer's folder of clips is not a movie)
  const FOLDER_LOOSE_MAX = 12;
  function leadNumber(basename) {
    const m = String(basename || "").replace(/\.[a-z0-9]{2,4}$/i, "").match(LEAD_NUM);
    return m && Number(m[1]) ? Number(m[1]) : null;
  }
  // The movies a folder's scenes may be (pure). First what Find would see:
  // movie links and "Movie - Scene 3" names (buildCandidates), each as Find
  // has it when Find lists that movie (`cands`, so making it takes all its
  // scenes); then the scenes left: a whole-movie-length file is a movie named
  // by its file; the shorter ones are one movie named after the folder,
  // numbered by a leading number in their names. `fromFolder` marks those two.
  function folderCands(scenes, groups, cands, key) {
    const own = buildCandidates(scenes || [], groups || []);
    const byKey = new Map((cands || []).map((c) => [c.key, c]));
    const out = [], seen = new Set();
    for (const c of own) { out.push(byKey.get(c.key) || c); for (const x of c.scenes) seen.add(String(x.scene.id)); }
    const loose = (scenes || []).filter((s) => !seen.has(String(s.id)));
    const gByName = new Map((groups || []).map((g) => [norm(g.name), g]));
    const mk = (k, title, list, full) => {
      const group = sharedMovie(list, groups) || gByName.get(norm(title)) || null;
      const sc = list.map((s) => ({ id: String(s.id), n: full ? null : leadNumber(((s.files || [])[0] || {}).basename), scene: s,
        inGroup: !!group && (s.groups || []).some((sg) => String(sg.group.id) === String(group.id)) }));
      sc.sort((a, b) => (a.n ?? 99) - (b.n ?? 99) || String(((a.scene.files || [])[0] || {}).basename || "").localeCompare(String(((b.scene.files || [])[0] || {}).basename || "")));
      // 1.11.0 (forum, Movies Toolkit #8: "an atrocious job matching ... even the ones that already have multiple URLs
      // identifying the movie from my manual work"): a folder's movie that is already one of your groups carries
      // the group's movie links (and any on its scenes), so the look-up reads them first, as Find does, instead of
      // searching by the folder's or file's name
      const links = [];
      const add = (u) => { const m = movieKeyOf(u); if (m && !links.some((x) => x.key === m.key)) links.push(m); };
      for (const u of (group && group.urls) || []) add(u);
      for (const s of list) for (const u of s.urls || []) add(u);
      return { key: k, title, links, names: [], scenes: sc, group, full, byName: true, fromFolder: true,
        studios: [...new Set(list.map((s) => s.studio && s.studio.name).filter(Boolean))] };
    };
    for (const s of loose.filter((x) => durOf(x) >= FULL_SEC)) {
      const t = cleanTitle(titleFromScenes([{ scene: s }]));
      if (norm(t).length >= 2) out.push(mk(`f:s${s.id}`, t, [s], true));
    }
    const short = loose.filter((x) => durOf(x) < FULL_SEC), title = folderTitle(key);
    // (one short file alone is a scene, not a movie: as Find, which lists no lone short scene)
    const numbered = short.filter((s) => leadNumber(((s.files || [])[0] || {}).basename) != null).length;
    if (short.length >= 2 && (short.length <= FOLDER_LOOSE_MAX || numbered * 2 >= short.length) && norm(title).length >= 2) out.push(mk(`f:${normDir(key).replace(/^\/+/, "")}`, title, short, false));
    return out;
  }
  // Where a folder's movies stand after their look-ups (pure): the piles Find
  // uses, and how many of the folder's scenes are in one of them.
  function folderCounts(fc, look, scenes) {
    const n = { ready: 0, pick: 0, notfound: 0, todo: 0, done: 0, scenes: (scenes || []).length, covered: 0 };
    const ids = new Set((scenes || []).map((s) => String(s.id)));
    for (const c of fc || []) {
      const k = pileOf(statusFor(c, look && look.get(c.key), false));
      n[k] = (n[k] || 0) + 1;
      n.covered += c.scenes.filter((x) => ids.has(String(x.id))).length;
    }
    return n;
  }

  // 1.9.3 (plan 2026-12-05, 1.10): a poll that failed was tried again every 6 s for ever, on any
  // page. Now 6 s only on this page and for the first two failures in a row; off the page, or
  // from the third, as slowly as off the page (30 s; opening the page asks at once: pollSlow).
  // A poll that works starts the count again.
  const POLL_FAIL_MS = 6000, POLL_FAILS = 3;
  const pollRetryMs = (fails, away, slow) => (away || fails >= POLL_FAILS ? slow : POLL_FAIL_MS);
  // 1.9.3 (plan 2026-12-05, 3.4): where the 800 ms check has work: this plugin's page, Groups
  // pages, a scene's page, or something of its own still held (`o`)
  const partHere = (path, o) => !!((o && (o.page || o.sid || o.chip || o.menu)) || /^\/(groups(\/|$)|scenes\/\d+)/.test(String(path || "")) || path === PAGE_PATH);

  if (window.__MOVIES_TEST__) {
    window.__MoviesTest = { sheetKeyFate, fmtAgo, suiteData, DATA_KEYS, chapterFilter, suggestChapters, wholeMovie, pinPct, chapterTitleAt, nearestChapter, dotSeconds, cleanTitle, movieKeyOf, tpdbSceneOf, sceneNumberOf, sceneNameOf, buildCandidates, candidateState, parseDuration, fmtTime, fmtLong,
      parseTime, tpdbMovie, tpdbIndexOf, sceneOrder, missingScenes, mergeDetails, hasCover, gapFill, groupBefore, withGroup, sceneFill, sceneBefore,
      sceneNow, undoInput, studioUnused, onGroupPage, legacyChapter,
      chapterGuess, chapterOps, trimLog, movieLabel, FULL_SEC, parseChapters, chaptersValue, mergeChapters, chaptersUpdate,
      parkedTags, storedJson, verAtLeast, stopLost, chapterKey, tabFromUrl, PLUGIN_VERSION, SERVER_MIN, toastSpec,
      scanSig, pileOf, flowStep, flowPrimary, mergeScan, pickKey, SCAN_MIN, CACHE_V, hubItems, hubJob, hubBusy,
      visible, statusFor, candPayloadOf, scanList, scanPlanOf, pendingScan,
      tabUrl, TAB_NAMES, foundScenes, batchWords, armReady, ARM_MS, ARM_MIN_MS, nameCacheOf, NAME_TTL,
      fold, groupOf, groupScenes, folderHit, normDir, folderList, folderScenes, folderTitle, leadNumber, folderCands, folderCounts,
      pollRetryMs, partHere, labelMuts, fullRow,
      // 1.10.0 (audit 2026-12-10, T1): the real Undo, chapter saves and placing, run against a stub Stash
      undo, saveChapters, flushChapterLog, loadChapters, readFolders, renameLabels, chaptersTick, placeChapters, ensureStrip, spot, spotGone,
      get CH() { return CH; }, get S() { return S; }, get noFindFolders() { return noFindFolders; }, get labelObs() { return labelObs; },
      get chapterQueue() { return chapterQueue; } };
    // 1.10.0 (T1): `__MOVIES_TEST_LIVE__` runs the whole script too (a stub Stash), the hook kept
    if (!window.__MOVIES_TEST_LIVE__) return;
  }

  // ═══ Stash ═════════════════════════════════════════════════════════════════

  // RT.gql (the suite runtime, audit 2026-11-03): the same request with a
  // timeout (60 s; plugin operations 180 s), so a hung one cannot freeze the page.
  async function gql(query, variables) {
    return RT.gql(query, variables);
  }

  const SCENE_FIELDS = `id title date director studio { id name } urls files { basename duration path } groups { group { id name } scene_index }
    stash_ids { endpoint stash_id } performers { id name alias_list stash_ids { endpoint stash_id } }`;
  // Only the scenes that can belong to a movie: a movie link, "Scene N" in
  // the name, or a whole-movie length. Several small reads, not all 20,000.
  const FINDERS = [
    { url: { value: "iafd.com/title.rme", modifier: "INCLUDES" } },
    { url: { value: "data18.com/movies/", modifier: "INCLUDES" } },
    { url: { value: "adultdvdmarketplace.com/", modifier: "INCLUDES" } },
    { url: { value: "adultfilmdatabase.com/video/", modifier: "INCLUDES" } },
    { url: { value: "adultempire.com/", modifier: "INCLUDES" } },
    { url: { value: "adultdvdempire.com/", modifier: "INCLUDES" } },
    { url: { value: "theporndb.net/movies/", modifier: "INCLUDES" } },
    { path: { value: "(?i)(scene|sc|szene|escena)[ ._#-]*0*[0-9]{1,2}([^0-9]|$)", modifier: "MATCHES_REGEX" } },
    { title: { value: "(?i)(scene|sc|szene|escena)[ ._#-]*0*[0-9]{1,2}([^0-9]|$)", modifier: "MATCHES_REGEX" } },
    { duration: { value: FULL_SEC, modifier: "GREATER_THAN" } },
  ];
  // what each finder looks for, as Find says it while they are being read
  const FINDER_NAMES = ["IAFD links", "data18 links", "Adult Empire links", "Adult DVD Empire links", "ThePornDB links",
    "“Scene 3” in file names", "“Scene 3” in titles", "whole-movie files"];
  // 1.8.0 (audit 2026-11-10, S3): the finder reads ran one after the other on
  // every page load (two of them a regex over every path and title). Now three
  // at a time, and what each found is kept for the page's life (FOUND): coming
  // back to the page reads none of them again. "Read again" does, and so does
  // a reload after this plugin's own writes (a run, Undo, a saved order).
  // A read that failed is never kept: its place stays as it was (empty the
  // first time, so it is asked again; the earlier answer on a re-read).
  const FIND_AT_ONCE = 3;
  const FOUND = { parts: FINDERS.map(() => null), at: 0 };
  let foundP = null;
  async function readFoundNow(again, progress) {
    const todo = FINDERS.map((_, i) => i).filter((i) => again || !FOUND.parts[i]);
    let next = 0, n = FINDERS.length - todo.length, err = null;
    const worker = async () => {
      while (next < todo.length) {
        const i = todo[next++];
        try {
          const d = await gql(`query ($f: SceneFilterType) { findScenes(scene_filter: $f, filter: {per_page: -1}) { scenes { ${SCENE_FIELDS} } } }`, { f: FINDERS[i] });
          if (!d || !d.findScenes || !Array.isArray(d.findScenes.scenes)) throw new Error("Stash gave no scenes");
          FOUND.parts[i] = d.findScenes.scenes;
          n += 1;
        } catch (e) { err = err || e; }
        try { progress && progress(n, FINDERS.length); } catch (_) {}
      }
    };
    await Promise.all(Array.from({ length: Math.min(FIND_AT_ONCE, todo.length) }, worker));
    if (err) throw err;
    FOUND.at = Date.now();
  }
  // One set of reads at a time: a second caller waits for the same ones; a
  // caller that wants them fresh (after a write) runs after the set going.
  function readFound(again, progress) {
    if (foundP && !again) return foundP;
    const run = (foundP || Promise.resolve()).catch(() => {}).then(() => readFoundNow(again, progress));
    foundP = run;
    run.catch(() => {}).then(() => { if (foundP === run) foundP = null; });
    return run;
  }
  const foundAll = () => FOUND.parts.every(Boolean);
  async function readScenes(progress, again) {
    await readFound(again, progress);
    return foundScenes(FOUND.parts);
  }
  const GROUP_FIELDS = `id name aliases date duration director synopsis urls studio { id name } tags { id name } front_image_path back_image_path
    scenes { id title date director studio { id name } files { duration basename } groups { group { id } scene_index } urls stash_ids { endpoint stash_id }
      performers { id name alias_list stash_ids { endpoint stash_id } } custom_fields }`;
  async function readGroups() {
    const d = await gql(`{ findGroups(filter: {per_page: -1, sort: "name", direction: ASC}) { groups { ${GROUP_FIELDS} } } }`);
    return (d?.findGroups?.groups || []).map((g) => ({ ...g, id: String(g.id) }));
  }
  async function readSetup() {
    const d = await gql(`{ listScrapers(types: [GROUP]) { id name group { urls } } configuration { plugins(include: ["${PLUGIN_ID}"]) general { stashBoxes { endpoint api_key name } } } }`);
    const all = d?.configuration?.plugins || {};
    const mine = await SD.read(all[PLUGIN_ID] || {});
    const box = (d?.configuration?.general?.stashBoxes || []).find((b) => /theporndb/i.test(b.endpoint));
    // 1.10.0 (audit 2026-12-10, L2): Scenes Toolkit's config (its whole
    // History when Suite Data is not installed) is read only when neither a
    // stash-box nor this plugin has a ThePornDB key, and only its key is kept
    let st = {};
    if (!(box && box.api_key) && !String(mine.tpdbKey || "").trim()) {
      try { const o = await gql(`{ configuration { plugins(include: ["SceneToolkit"]) } }`); st = { tpdbKey: ((o?.configuration?.plugins || {}).SceneToolkit || {}).tpdbKey || "" }; }
      catch (_) {}
    }
    let defaults = null, run = null;
    try { defaults = mine.sceneDefaults ? JSON.parse(mine.sceneDefaults) : null; } catch (_) {}
    try { run = mine.run ? JSON.parse(mine.run) : null; } catch (_) {}
    return {
      scrapers: (d?.listScrapers || []).map((s) => ({ id: s.id, name: s.name, urls: (s.group && s.group.urls) || [] })),
      stashdb: (d?.configuration?.general?.stashBoxes || []).some((b) => /^https:\/\/stashdb\.org\//i.test(b.endpoint)),
      // a ThePornDB stash-box's key, else this plugin's, else Scenes Toolkit's (it reads Movies' the same way)
      tpdbKey: (box && box.api_key) || String(mine.tpdbKey || "").trim() || String(st.tpdbKey || "").trim(),
      tpdbFrom: box ? "stash" : String(mine.tpdbKey || "").trim() ? "plugin" : String(st.tpdbKey || "").trim() ? "scenetoolkit" : "",
      defaults, run,
    };
  }
  const scraperFor = (url) => S.setup && S.setup.scrapers.find((s) => s.urls.some((u) => String(url).toLowerCase().includes(String(u).toLowerCase())));

  // ── The server part (Movies.py) ─────────────────────────────────────────
  // Stash's Content-Security-Policy (connect-src 'self') stops the page from
  // calling other sites ("Failed to fetch", 0.1.0). Since 0.3.0 the looking
  // up and the saving run there too, so "Run here" and a background run (a
  // Stash task the browser can be closed on) are the same code.
  function serverMessage(e) {
    const m = String((e && e.message) || e || "");
    if (/executable file not found|not found in \$PATH|cannot find the file|no such file or directory: .?python/i.test(m))
      return "Movies needs Python 3 on the Stash server, and it could not be started";
    return m;
  }
  async function serverOp(mode, args) {
    try {
      const d = await gql(`mutation ($a: Map) { runPluginOperation(plugin_id: "${PLUGIN_ID}", args: $a) }`, { a: { mode, uiLanguage, ...(args || {}) } });
      return d ? d.runPluginOperation : null;
    } catch (e) { throw new Error(serverMessage(e)); }
  }
  const aeReady = () => !!scraperFor("https://www.adultempire.com/1/x.html");
  const serverScan = () => !!(S.server && S.server.ok && verAtLeast(S.server.version, SCAN_MIN));
  // An older server part still works; it only lacks what came since. Said
  // plainly, with the fix, rather than failing quietly.
  const oldServer = () => (S.server && S.server.ok && !verAtLeast(S.server.version, SERVER_MIN)
    ? `The server part on your Stash is older (${S.server.version || "1.1.0 or earlier"}) than this page (${PLUGIN_VERSION}). Settings > Plugins: update Movies Toolkit, then Reload plugins.` : "");

  // The movie's links plus the one picked by name (by the user, or found
  // with certainty).
  function linksOf(c, pick) {
    if (!pick || pick.none || !pick.url || c.links.some((l) => l.url === pick.url)) return c.links;
    const l = movieKeyOf(pick.url);
    return l ? c.links.concat(l) : c.links;
  }

  // ── Looked-up movies, kept in IndexedDB ─────────────────────────────────
  function idb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("movies", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("looks");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function cacheGet(key) {
    try {
      const db = await idb();
      const v = await new Promise((res) => { const r = db.transaction("looks").objectStore("looks").get(key); r.onsuccess = () => res(r.result); r.onerror = () => res(null); });
      return v && v.at > Date.now() - LOOK_DAYS * 86400000 ? v : null;
    } catch (_) { return null; }
  }
  async function cacheAll() {
    try {
      const db = await idb();
      return await new Promise((res) => {
        const out = new Map(), r = db.transaction("looks").objectStore("looks").openCursor();
        r.onsuccess = () => { const cur = r.result; if (!cur) { res(out); return; } out.set(String(cur.key), cur.value); cur.continue(); };
        r.onerror = () => res(out);
      });
    } catch (_) { return new Map(); }
  }
  async function cachePut(key, v) {
    try { const db = await idb(); db.transaction("looks", "readwrite").objectStore("looks").put({ ...v, at: Date.now() }, key); } catch (_) {}
  }

  // What the server part needs to know about a movie: its title, links,
  // the pick, and per scene what tells it apart (links, studio, date, cast,
  // file names and lengths).
  const candPayload = (c) => candPayloadOf(c, S.pick.get(c.key) || null);
  // Covers are data URLs of a few hundred KB: kept out of the cache and out
  // of a run's plan; the server part reads them again when saving.
  const leanLook = (r) => ({ scraped: r.scraped ? { ...r.scraped, front_image: r.scraped.front_image ? "1" : "", back_image: r.scraped.back_image ? "1" : "" } : null,
    movie: r.movie || null, pick: r.pick || null, notes: r.notes || [], choices: r.choices || [], searched: r.searched || [] });
  async function lookUp(c, again) {
    const cached = !again && await cacheGet(c.key);
    if (cached && cached.v === CACHE_V && (!cached.sig || cached.sig === scanSig(c))) {
      if (cached.pick && !S.pick.has(c.key)) S.pick.set(c.key, cached.pick);
      return { scraped: cached.scraped, movie: cached.movie, notes: cached.notes || [], pick: cached.pick || null, choices: cached.choices || [], searched: cached.searched || [], at: cached.at || 0 };
    }
    const r = await serverOp("lookup", { cand: JSON.stringify(candPayload(c)) });
    if (!r) throw new Error("no answer from the plugin's server part");
    r.at = Date.now();          // newer than a scan's result pulled later from before it
    if (r.pick && r.pick.auto && !S.pick.has(c.key)) S.pick.set(c.key, r.pick);
    const failedSource=(r.notes||[]).some(n=>/^(ThePornDB|Adult Empire|Adult DVD Marketplace|Adult Film Database)/.test(n));
    if (r.scraped || r.movie || (r.choices||[]).length || (!failedSource && (r.searched||[]).length))
      cachePut(c.key, { v: CACHE_V, sig: scanSig(c), ...leanLook(r) });
    return r;
  }

  // ── Suite Data client: the same in every plugin that keeps data (checked
  // by scripts/check_shared.py; MAINTENANCE §4.24) ────────────────────────
  // Stash's Settings page re-saves every plugin's config from the copy it
  // loaded when it opened, so data written since can be rolled back (§6
  // "All"). With the Suite Data plugin installed and enabled the data keys
  // (o.keys) live in its store instead: files outside every plugin folder, a
  // revision per key, a write based on an old revision refused so the change
  // is run again on what is there now. Settings stay in the plugin config.
  // Without Suite Data everything stays in the config, as before.
  //   o: { id, keys, gql, readConfig(), writeConfig(map, opt), notify(text), label }
  //   read(map?)           the plugin's map: its config (or the one given, read
  //                        with other things), the stored keys over it
  //   update(fn, opt)      one at a time; fn(copy) returns the whole new map
  //                        (null: nothing to write; throw: refuse), as before;
  //                        opt.mirror: rewrite the copy now; opt reaches writeConfig
  //                        (the copy itself is written with {copy: true})
  //   overlay(id, map)     another plugin's map with its stored keys over it
  //   mode()               "store", "config", or "mirror" (Suite Data off or
  //                        not answering after it held this plugin's data)
  // The first time a plugin sees Suite Data its data keys are copied in
  // (base revision 0: never over something already there; the config keeps
  // its copy, rule 5). From then on the store is the original and the config
  // a copy (the mirror), rewritten when the store is ahead of it, at most
  // every MIRROR_MS or at once with {mirror: true}: uninstalling Suite Data
  // still leaves a recent copy. A change made in the config while Suite Data
  // was off is marked and taken back into the store when it answers again;
  // if the store moved on too, the store's version stays and the other
  // becomes one of its backups (Your data restores it).
  function suiteData(o) {
    const MARK = "suiteDataMirror", MIRROR_MS = o.mirrorMs || 5 * 60 * 1000, TRIES = 6;
    // o.unmirrored: data keys (logs) left out of the copy in the config. Every
    // plugin reads the config, and the logs made it 4 MB (review 2026-11-09).
    // Their revision stays out of the copy's mark too, so a value written in
    // the config while Suite Data was off is never taken for a continuation
    // of the store's: the store keeps its log, the other becomes a backup.
    const OUT = o.unmirrored || [];
    const name = o.label || o.id;
    const S = { inst: null, err: false, syncing: null, revs: {}, vals: {}, loaded: false, at: 0, mrevs: {}, timer: 0, told: "", chain: Promise.resolve() };
    const own = (k) => o.keys.indexOf(k) >= 0;
    const same = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
    const mark = (m) => { try { const v = JSON.parse((m && m[MARK]) || "null"); return v && typeof v === "object" ? v : null; } catch (_) { return null; } };
    const tell = (text) => { if (S.told !== text) { S.told = text; try { if (o.notify) o.notify(text); } catch (_) {} } };
    async function op(args) {
      const d = await o.gql(`mutation ($a: Map) { runPluginOperation(plugin_id: "SuiteData", args: $a) }`, { a: args });
      const r = d && d.runPluginOperation;
      if (!r || typeof r !== "object") throw new Error("Suite Data did not answer");
      return r;
    }
    // Installed and enabled? Asked once per page for every plugin; a failed
    // ask counts as "not installed" and is asked again after a minute.
    function installed() {
      const w = typeof window !== "undefined" ? window : {};
      const p = w.__suiteDataProbe;
      if (p && (p.ok || Date.now() - p.at < 60000)) return p.promise;
      const rec = { at: Date.now(), ok: false, promise: null };
      rec.promise = Promise.resolve().then(() => o.gql(`query { plugins { id enabled } }`)).then((d) => {
        rec.ok = true;
        const me = ((d && d.plugins) || []).find((x) => x && x.id === "SuiteData");
        return !!(me && me.enabled !== false);
      }).catch(() => false);
      w.__suiteDataProbe = rec;
      return rec.promise;
    }
    function absorb(items) {
      Object.keys(items || {}).forEach((k) => {
        if (!own(k)) return;
        const it = items[k];
        if (it && typeof it.rev === "number") { S.revs[k] = it.rev; S.vals[k] = it.value; }
        else { delete S.revs[k]; delete S.vals[k]; }
      });
    }
    function over(mine) {
      const m = { ...mine };
      o.keys.forEach((k) => {
        if (!S.revs[k]) return;
        if (S.vals[k] === null || S.vals[k] === undefined) delete m[k]; else m[k] = S.vals[k];
      });
      return m;
    }
    async function put(items, by) {
      const r = await op({ mode: "put", plugin: o.id, items: JSON.stringify(items), by: by || name });
      if (r.ok) Object.keys(items).forEach((k) => { S.revs[k] = r.revs[k]; S.vals[k] = items[k].value; });
      else absorb(r.conflict);
      return !!r.ok;
    }
    // First contact: read the store, copy in what it lacks, take back what
    // was changed in the config while Suite Data was off.
    async function sync(mine) {
      absorb((await op({ mode: "get", plugin: o.id, keys: JSON.stringify(o.keys) })).items);
      const mk = mark(mine), fresh = {}, back = [];
      o.keys.forEach((k) => {
        if (mine[k] === undefined) return;
        if (!S.revs[k]) fresh[k] = { value: mine[k], base: 0 };
        else if (mk && mk.dirty && !same(mine[k], S.vals[k])) back.push(k);
      });
      if (Object.keys(fresh).length && !(await put(fresh, "copied from the plugin settings"))) {
        // another tab copied first: what it wrote stands, the rest goes in
        const left = {};
        Object.keys(fresh).forEach((k) => { if (!S.revs[k]) left[k] = fresh[k]; });
        if (Object.keys(left).length) await put(left, "copied from the plugin settings");
      }
      for (const k of back) {
        const base = S.revs[k], theirs = S.vals[k];
        if (mk.revs && mk.revs[k] === base) {
          await put({ [k]: { value: mine[k], base } }, "changed while Suite Data was off");
        } else {
          // both moved on: the store's version stays, the other is a backup
          if (await put({ [k]: { value: mine[k], base } }, "kept from the plugin settings"))
            await put({ [k]: { value: theirs, base: S.revs[k] } }, "store version kept");
          tell(`${name}: changes made while Suite Data was off were kept as a backup (Suite Data, Your data).`);
        }
      }
      S.at = (mk && !mk.dirty && mk.at) || 0;
      S.mrevs = (mk && !mk.dirty && mk.revs) || {};
      S.loaded = true;
    }
    // one first contact at a time (a page reads several things at once)
    function ensure(mine) {
      if (!S.syncing) S.syncing = sync(mine).then(() => { S.syncing = null; }, (e) => { S.syncing = null; throw e; });
      return S.syncing;
    }
    // Rewrite the copy in the config when the store is ahead of it.
    // `mine`: the config as read; one still holding a key left out of the copy
    // (written before 2026-11-09) is rewritten once without it
    function plan(now, mine) {
      const stale = !!mine && OUT.some((k) => mine[k] !== undefined && S.revs[k]);
      if (!stale && !o.keys.some((k) => OUT.indexOf(k) < 0 && S.revs[k] && S.revs[k] !== S.mrevs[k])) return;
      const due = S.at + MIRROR_MS - Date.now();
      if (now || due <= 0) { if (S.timer) clearTimeout(S.timer); S.timer = 0; Promise.resolve().then(mirror); }
      else if (!S.timer) S.timer = setTimeout(() => { S.timer = 0; mirror(); }, due);
    }
    function mirror() {
      const run = S.chain.then(async () => {
        if (!S.loaded || S.err) return;
        const next = over(await o.readConfig());
        const revs = { ...S.revs };
        OUT.forEach((k) => { delete next[k]; delete revs[k]; });
        next[MARK] = JSON.stringify({ at: Date.now(), revs, ...(OUT.length ? { out: OUT } : {}) });
        await o.writeConfig(next, { copy: true });   // the mirror itself: a plugin may skip its refetch
        S.at = Date.now();
        S.mrevs = revs;
      });
      S.chain = run.catch(() => {});
      return S.chain;
    }
    function failed(mine, e) {
      S.err = true;
      S.loaded = false;          // the next answer syncs again, taking back changes made meanwhile
      tell(`${name}: Suite Data did not answer (${(e && e.message) || e}); using the copy in the plugin settings for now.`);
    }
    // Said once per page, and "off" at most every 12 hours per plugin
    // (localStorage SuiteDataPrefs): it is true on every page until the user
    // acts, and a dozen plugins would say it at once.
    function off(mine) {
      const mk = mark(mine);
      if (!mk) return;
      let seen = {};
      try { seen = JSON.parse(localStorage.getItem("SuiteDataPrefs") || "{}").off || {}; } catch (_) {}
      if (Date.now() - (seen[o.id] || 0) < 12 * 3600 * 1000) { S.told = S.told || "off"; return; }
      try { seen[o.id] = Date.now(); localStorage.setItem("SuiteDataPrefs", JSON.stringify({ off: seen })); } catch (_) {}
      tell(`${name}: Suite Data is off; using the copy in the plugin settings${mk.at ? " from " + new Date(mk.at).toLocaleString() : ""}.`);
    }
    // The config alone, as before Suite Data. Once Suite Data held this
    // plugin's data, a changed data key is marked for taking back.
    async function configUpdate(mine, fn, cur, opt) {
      const base = cur || mine;
      const next = fn({ ...base });
      if (next === null || next === undefined) return next;
      const mk = mark(mine);
      if ((mk || cur) && o.keys.some((k) => !same(base[k], next[k])))
        next[MARK] = JSON.stringify({ ...(mk || {}), dirty: Date.now(), revs: cur ? { ...S.revs } : ((mk && mk.revs) || {}) });
      await o.writeConfig(next, opt || {});
      return next;
    }
    // A "no" is kept only when Stash answered it. 2026-12-05: one failed ask
    // (Stash busy at load) made Suite Data count as off until a reload, and
    // every write of that page went to the plugin settings.
    async function useStore() {
      const w = typeof window !== "undefined" ? window : {};
      if (S.inst === null || (S.inst === false && !(w.__suiteDataProbe && w.__suiteDataProbe.ok))) S.inst = await installed();
      return S.inst;
    }
    async function read(given) {
      const mine = given || await o.readConfig();
      if (!(await useStore())) { off(mine); return mine; }
      try {
        if (!S.loaded) await ensure(mine);
        else absorb((await op({ mode: "get", plugin: o.id, keys: JSON.stringify(o.keys) })).items);
        S.err = false;
        plan(false, mine);
        return over(mine);
      } catch (e) {
        const had = Object.keys(S.revs).length > 0;
        failed(mine, e);
        return had ? over(mine) : mine;
      }
    }
    function update(fn, opt) {
      const run = S.chain.then(async () => {
        const mine = await o.readConfig();
        if (!(await useStore())) { off(mine); return configUpdate(mine, fn, null, opt); }
        try {
          if (!S.loaded) await ensure(mine);
        } catch (e) { failed(mine, e); return configUpdate(mine, fn, Object.keys(S.revs).length ? over(mine) : null, opt); }
        for (let i = 0; i < TRIES; i++) {
          const cur = over(mine);
          const next = fn({ ...cur });
          if (next === null || next === undefined) return next;
          const items = {};
          o.keys.forEach((k) => {
            if (S.revs[k] ? !same(S.vals[k], next[k]) : next[k] !== undefined)
              items[k] = { value: next[k] === undefined ? null : next[k], base: S.revs[k] || 0 };
          });
          if (Object.keys(items).length) {
            let ok;
            try { ok = await put(items); }
            catch (e) { failed(mine, e); return configUpdate(mine, fn, cur, opt); }
            if (!ok) continue;      // someone else wrote first: run fn again on theirs
          }
          S.err = false;
          // a setting the plugin's own UI changed goes to the config as before
          const changed = Object.keys({ ...mine, ...next }).filter((k) => !own(k) && k !== MARK && !same(mine[k], next[k]));
          if (changed.length) {
            const fresh = { ...(await o.readConfig()) };
            changed.forEach((k) => { if (next[k] === undefined) delete fresh[k]; else fresh[k] = next[k]; });
            await o.writeConfig(fresh, opt || {});
          }
          plan(!!(opt && opt.mirror), mine);
          return { ...next };
        }
        throw new Error("Suite Data: other writes kept getting in first; nothing was saved, try again");
      });
      S.chain = run.catch(() => {});
      return run;
    }
    async function overlay(id, map) {
      try {
        if (!(await useStore())) return map;
        const r = await op({ mode: "get", plugin: id });
        const m = { ...(map || {}) };
        Object.keys(r.items || {}).forEach((k) => {
          const v = r.items[k] && r.items[k].value;
          if (v === null || v === undefined) delete m[k]; else m[k] = v;
        });
        return m;
      } catch (_) { return map; }
    }
    return {
      read, update, overlay,
      mirror: () => (S.inst && S.loaded ? mirror() : Promise.resolve()),
      mode: () => (S.inst ? (S.err ? "mirror" : "store") : S.told ? "mirror" : "config"),
    };
  }

  const SD = suiteData({ id: PLUGIN_ID, keys: DATA_KEYS, unmirrored: ["log"], gql, label: "Movies Toolkit", readConfig: readOwnConfig, writeConfig: writeOwnConfig,
                         notify: (t) => showToast(t, "warn") });

  // ── The undo log, in the plugin config ────────────────────────────────────
  // configurePlugin replaces the whole map: read, change, write back with
  // every other key (the ThePornDB key, the Groups name setting). A log that
  // does not parse stops the write rather than being replaced.
  // The plugin's own map as Stash keeps it; Suite Data's client (SD, above)
  // reads and writes through these, and keeps DATA_KEYS in its store when
  // that plugin is installed (MAINTENANCE §4.24).
  async function readOwnConfig() {
    const plugins = (await gql(`{ configuration { plugins(include: ["${PLUGIN_ID}"]) } }`))?.configuration?.plugins;
    if (!plugins || typeof plugins !== "object") throw new Error(uiText("could not read the plugin config","lecture de la configuration impossible"));
    return plugins[PLUGIN_ID] || {};
  }
  async function writeOwnConfig(next) {
    await gql(`mutation ($id: ID!, $input: Map!) { configurePlugin(plugin_id: $id, input: $input) }`, { id: PLUGIN_ID, input: next });
  }
  // one write at a time, each on what the last one wrote; fn returns the
  // whole new map, null for nothing to write (the chain is the client's)
  function updateConfig(fn) {
    return SD.update(fn);
  }
  // 1.9.4 (plan 2026-12-05, one Settings tab in every toolkit): the .yml's settings as cards at the top of the
  // Settings tab (key `sources`), saved at once through the same read-change-write, every other key kept. The
  // ThePornDB key is a secret box: the saved key is never put on the page, an empty box keeps it.
  const buildSettings = () => suiteSettings({
    id: PLUGIN_ID, name: "Movies Toolkit",
    groups: [
      { title: "ThePornDB", icon: "key", c: "cy", items: [
        { k: "tpdbKey", type: "text", secret: true, label: uiText("ThePornDB API key", "Clé API ThePornDB"), ph: uiText("Paste your key from theporndb.net", "Colle la clé de theporndb.net"),
          hint: uiText("Only needed when ThePornDB is not one of your stash-boxes (that key is used first). Blank: Scenes Toolkit's key, when it has one", "La clé Stash-box de ThePornDB est prioritaire. Si le champ est vide, la clé de Scenes Toolkit est utilisée si disponible.") }] },
      { title: uiText("Groups and chapters", "Groupes et chapitres"), icon: "eye", c: "or", items: [
        { k: "keepGroupsName", inv: true, label: uiText("Show “Movies” instead of “Groups”", "Afficher « Films » à la place de « Groupes »"), hint: uiText("Turn this off to restore the original label on reload.", "Désactive ce réglage pour retrouver le nom d’origine au rechargement.") },
        { k: "disableChapterKey", inv: true, label: uiText("C adds a chapter while watching", "C ajoute un chapitre pendant la lecture"), hint: uiText("Shift+C removes one. Off turns both keys off", "Maj+C en retire un. Désactiver coupe les deux raccourcis.") }] }],
    read: () => SD.read(),
    update: (fn) => updateConfig(fn),
    toast: (t, k) => showToast(t, k),
    changed: (k, v, map) => {
      if (k === "tpdbKey") { readSetup().then((st) => { S.setup = st; render(); }, (e) => log(`setup not read: ${e.message}`)); return; }
      keepName = !!map.keepGroupsName; noChapterKey = !!map.disableChapterKey;
      keepNames(); labelsSoon(0);
      if (k === "keepGroupsName" && keepName) noteMsg("Groups gets its name back on the next page load.");
    },
  });
  let settingsShown = false;   // the Settings tab was on screen at the last draw (opening it reads the settings afresh)
  function updateLog(fn) {
    return updateConfig((mine) => {
      let list = [];
      if (mine.log) { try { list = JSON.parse(mine.log); } catch (_) { throw new Error("the undo log could not be read; nothing was changed"); } }
      if (!Array.isArray(list)) throw new Error("the undo log could not be read; nothing was changed");
      const next = trimLog(fn(list), LOG_MAX);
      S.log = next;
      return { ...mine, log: JSON.stringify(next) };
    });
  }
  async function readLog() {
    try {
      const mine = await SD.read();
      const v = mine.log ? JSON.parse(mine.log) : [];
      return Array.isArray(v) ? v : [];
    } catch (_) { return []; }
  }
  const patchBatch = (id, fn) => updateLog((list) => list.map((b) => (b.id === id ? fn(b) : b)));

  const M = {
    groupCreate: "mutation ($i: GroupCreateInput!) { groupCreate(input: $i) { id } }",
    groupUpdate: "mutation ($i: GroupUpdateInput!) { groupUpdate(input: $i) { id } }",
    groupDestroy: "mutation ($i: GroupDestroyInput!) { groupDestroy(input: $i) }",
    sceneUpdate: "mutation ($i: SceneUpdateInput!) { sceneUpdate(input: $i) { id } }",
    markerCreate: "mutation ($i: SceneMarkerCreateInput!) { sceneMarkerCreate(input: $i) { id } }",
    markerUpdate: "mutation ($i: SceneMarkerUpdateInput!) { sceneMarkerUpdate(input: $i) { id } }",
    markerDestroy: "mutation ($id: ID!) { sceneMarkerDestroy(id: $id) }",
    tagCreate: "mutation ($i: TagCreateInput!) { tagCreate(input: $i) { id } }",
    studioDestroy: "mutation ($i: StudioDestroyInput!) { studioDestroy(input: $i) }",
  };
  // Tags Toolkit's own and parked tags (parkedTags): left out of what a match
  // would add, here as in Movies.py. Nothing found is nothing parked.
  async function readParked() {
    try {
      const d = await gql(`query ($f: TagFilterType) { findTags(tag_filter: $f, filter: {per_page: -1}) { tags { id name description children { id } } } }`,
        { f: { description: { value: ORG_MARK, modifier: "INCLUDES" } } });
      return parkedTags(d?.findTags?.tags || []);
    } catch (_) { return new Set(); }
  }
  async function readScenesById(ids) {
    if (!ids.length) return [];
    const d = await gql(`query ($ids: [ID!]) { findScenes(ids: $ids, filter: {per_page: -1}) { scenes { ${SCENE_FIELDS} } } }`, { ids: ids.map(String) });
    return d?.findScenes?.scenes || [];
  }

  // ═══ State ═════════════════════════════════════════════════════════════════

  let SETTINGS = buildSettings();
  const PREF_KEY = "moviesPrefs";
  const prefs = () => { try { return JSON.parse(localStorage.getItem(PREF_KEY) || "{}"); } catch (_) { return {}; } };
  const setPref = (k, v) => { try { localStorage.setItem(PREF_KEY, JSON.stringify({ ...prefs(), [k]: v })); } catch (_) {} };

  const S = {
    tab: TAB_NAMES.includes(prefs().tab) ? prefs().tab : "full",
    // groups: your movies, in first (the page is drawn then); cands: the movies
    // in your scenes, once every finder read is in; findErr: why they are not
    setup: null, scenes: null, groups: null, cands: null, err: "", findErr: "", reading: "",
    filter: "all", shown: 40, open: new Set(), look: new Map(), off: new Set(), on: new Set(), order: new Map(),
    gopen: null, gshown: 60, gfilter: "gaps", paste: "", gsel: new Set(),
    defaults: { fillScenes: true, movieTags: false, scrapeScenes: false, makeStudios: false },   // run options, kept in the plugin config
    run: null, flowView: null, sheet: null, pickKeys: new Set(), server: null, setupOpen: null, stat: null,
    busy: "", msg: "", armed: false, log: [], readAt: 0, refreshing: false,
    // 1.9.0: By folder: every scene's folder (read once), the folder open, its scenes and movies, the look-ups
    fold: { paths: null, busy: false, err: "", q: "", fshown: 60, key: "", under: false, scenes: null, cands: null, look: null, shown: 40 },
    pick: new Map(), showChoices: new Set(),     // by-name matches: movie key -> picked {src, url, ...} or {none}
    parked: new Set(),                           // Tags Toolkit's own and parked tags: never added
  };
  let pageEl = null;

  // A refresh keeps showing what was read before until the new read is in.
  // One read at a time, shared: the hub (Insights) can await a read the
  // page started, and the page one the hub started.
  let loadP = null;
  function loadAll(again) { return loadP || (loadP = loadAllNow(again).finally(() => { loadP = null; })); }
  // 1.8.0 (audit 2026-11-10, S3): the page waited for your movies and then for
  // every finder read, one after the other. Now the finder reads start with
  // the rest (three at a time), the page is drawn as soon as your movies are
  // in (Your movies, Chapters, History and Sources need nothing else), and
  // Find says what each finder found as it lands; its piles come when the
  // last one is in (a movie's scenes come from several finders, so a pile
  // counted before that would be wrong). `again`: "Read again", the finder
  // reads too; otherwise what they found earlier on this page is used.
  async function loadDone(){
    const rev=doneRevision;
    const r=await serverOp("manualDone",{});
    if(rev===doneRevision && !savingDone && Array.isArray(r?.marked))markedDone=new Set(r.marked);
  }
  async function setDone(c,done,group=false){
    if(!c || savingDone || runActive())return;
    savingDone=true;doneRevision++;
    try{
      const target=group?{group:String(c.id)}:{ids:JSON.stringify(c.scenes.map(x=>String(x.id)))};
      const r=await serverOp("manualDone",{...target,done:done?"yes":"no"});
      if(!Array.isArray(r?.marked)||r.marked.includes(group?"review:"+c.id:doneKey(c))!==(group?!done:done))throw Error();
      markedDone=new Set(r.marked);
      if(group){
        S.filter="all";
        S.shown=40;
      }else{
        S.open.delete(c.key);S.on.delete(c.key);S.off.add(c.key);
      }
      if(S.tab==="find" && (!done || !S.cands.some(x=>visible(x)&&filterHit(x))))S.filter="all";
      S.msg=done?uiText("Marked as done. Reopen from Done.","Marqué comme fait. Retrouve-le dans Faits."):uiText("Back in the review list.","Remis à traiter.");
    }catch{S.msg=uiText("Could not save review status.","Impossible d’enregistrer le statut.");}
    finally{savingDone=false;doneRevision++;render();}
  }
  async function loadAllNow(again) {
    if (S.refreshing) return;
    S.err = ""; S.findErr = ""; S.refreshing = true; S.reading = "Reading your movies…"; render();
    findN = again ? 0 : FOUND.parts.filter(Boolean).length;
    const found = readFound(again, drawFinding).then(() => null, (e) => e);
    let srv = null;
    try {
      const [setup, groups, logList, parked] = await Promise.all([readSetup(), readGroups(), readLog(), readParked(), loadDone()]);
      S.parked = parked; S.setup = setup; S.groups = groups; S.log = logList;
      if (setup.defaults) S.defaults = { ...S.defaults, ...setup.defaults };
      S.readAt = Date.now();
      // a background run started earlier: follow it, or show how it ended
      const R = setup.run;
      if (R && !R.finishedAt && !runActive()) { S.run = { ...R, here: false }; setTimeout(pollRun, 500); }
      else if (R && R.finishedAt && prefs().runSeen !== R.id && !S.run) S.run = { ...R, here: false };
    } catch (e) { S.err = e.message; }
    if (S.err) { S.reading = ""; S.refreshing = false; render(); return; }
    // your movies are in: the page is there; Sources and the scan need the server part
    S.reading = findingText(); render();
    srv = checkServer();
    const fe = await found;
    if (fe) S.findErr = fe.message;
    // every finder in (one that failed on a re-read keeps what it found before): the movies in your scenes
    if (foundAll()) { S.scenes = foundScenes(FOUND.parts); S.cands = buildCandidates(S.scenes, S.groups); S.readAt = Date.now(); }
    S.reading = ""; S.refreshing = false;
    render();
    if (fe && S.cands) showToast(`Not read again: ${fe.message}. Find shows what was read before.`, "error");
    await srv;
    if (!S.cands) return;
    // what this browser looked up before, and what a scan found since:
    // Find's piles show at once, without opening each movie
    if (warmLooks(await cacheAll()) + (await pullResults()) && !S.sheet) render();
  }
  // "Reading your scenes… 3 of 8", in the header on a re-read and in Find's
  // card the first time, redrawn as each finder lands
  let findN = 0;
  const findingText = () => `Reading your scenes… ${findN} of ${FINDERS.length}`;
  function drawFinding(n) {
    findN = n;
    if (!S.groups || !S.refreshing) return;      // before your movies are in the page says it is reading those
    S.reading = findingText();
    if (!pageEl) return;
    // 1.9.1: both the card and the header line (the header said "0 of 8" while the card counted on)
    const card = pageEl.querySelector('[data-a="finding"]');
    if (card) card.innerHTML = findingHtml();
    for (const el of pageEl.querySelectorAll('[data-a="reading"]')) el.textContent = S.reading;
  }
  function warmLooks(cache) {
    let n = 0;
    for (const c of S.cands || []) {
      if (S.look.has(c.key)) continue;
      const v = cache.get(c.key);
      if (!v || v.v !== CACHE_V || !(v.at > Date.now() - LOOK_DAYS * 86400000) || (v.sig && v.sig !== scanSig(c))) continue;
      S.look.set(c.key, { state: "ok", scraped: v.scraped || null, movie: v.movie || null, notes: v.notes || [], pick: v.pick || null, choices: v.choices || [],
        searched: v.searched || [], at: v.at || 0 });
      if (v.pick && !S.pick.has(c.key)) S.pick.set(c.key, v.pick);
      n++;
    }
    return n;
  }
  // What the scan found since the last pull: kept in this browser's cache
  // too, and used where the movie reads the same (scanSig).
  let pulling = false;
  async function pullResults() {
    if (!serverScan() || pulling || !S.cands) return 0;
    pulling = true;
    let took = 0;
    try {
      const byKey = new Map(S.cands.map((c) => [c.key, c]));
      let since = +prefs().scanSince || 0;
      for (let k = 0; k < 40; k++) {
        const r = await serverOp("results", { since, limit: 300 });
        if (!r || !r.movies) break;
        const keys = mergeScan(S.look, r.movies, (key) => (byKey.has(key) ? scanSig(byKey.get(key)) : null));
        for (const key of keys) {
          const e = r.movies[key];
          if (e.pick && e.pick.auto && !S.pick.has(key)) S.pick.set(key, e.pick);
          cachePut(key, { v: CACHE_V, sig: e.sig, scraped: e.scraped, movie: e.movie, pick: e.pick, notes: e.notes, choices: e.choices, searched: e.searched });
        }
        took += keys.length;
        since = r.next || since;
        if (!r.more) break;
      }
      setPref("scanSince", since);
    } catch (e) { log(e.message, "error"); }
    pulling = false;
    return took;
  }
  // Is the server part there (Python on the Stash server)? Asked once.
  const setupFlag="movies.setup.dismissed.v1";
  let setupClosed=false;
  try { setupClosed=localStorage.getItem(setupFlag)==="1"; } catch {}
  function firstRun() {
    const sv=S.server;
    if(!sv?.checked || (sv.ok && setupClosed && S.tab!=="sources")) return "";
    const splitter=sv.splitter?uiText("installed","installé"):uiText("optional · not detected","facultatif · non détecté");
    const providers=S.setup?sources().filter(x=>x.k!=="server" && x.ok).map(x=>esc(x.name)).join(" · "):"";
    return `<section class="mv-card" data-mv-check role="status">
      <div class="mv-ch"><b>${sv.ok?uiText("Ready to use","Prêt à utiliser"):uiText("Check the server","Vérifier le serveur")}</b><span class="mv-grow"></span>
      ${S.tab!=="sources"?`<button class="mv-link" data-tab="sources">${uiText("Configure sources","Configurer les sources")}</button>${sv.ok?`<button class="mv-btn mv-sm" data-act="setup-done">${uiText("Got it","Compris")}</button>`:""}`:""}</div>
      ${sv.ok?`<div>Stash · Movies Toolkit ${esc(sv.version)} · Python ${esc(sv.python||"3")} · Movie Splitter (${splitter})</div>
      <small>${uiText("Configured or built in","Configuré ou intégré")} · ${providers || "Adult DVD Marketplace"}</small>`:
      uiText("Install Python 3 as python on the Stash server, reload plugins and refresh this page.","Installe Python 3 sous le nom python sur le serveur Stash, recharge les plugins et actualise cette page.")}</section>`;
  }

  async function checkServer() {
    if (S.server && S.server.ok) return;
    try { const r = await serverOp("ping", {}); S.server = { ok: !!(r && r.ok), checked: true, err: r && r.ok ? "" : "no answer", version: (r && r.version) || "", python:r?.python, splitter:!!r?.splitter }; }
    catch (e) { S.server = { ok: false, checked: true, err: e.message }; }
    render();
  }
  // After this plugin's own writes (a run, Undo, a saved order): your movies
  // and the finder reads again (three at a time), both at once.
  async function reloadGroups() {
    const [groups, scenes] = await Promise.all([readGroups(), readScenes(null, true),loadDone()]);
    S.groups = groups; S.scenes = scenes; S.findErr = "";
    S.cands = buildCandidates(S.scenes, S.groups);
    S.readAt = Date.now();
    if (S.focus) S.focus = S.groups.find((g) => g.id === S.focus.id) || S.focus;
  }
  // "Edit in Movies Toolkit" on a movie's page opens /movies?g=<id>. Reading
  // the whole library first took ~13 s, and the movie could be past the
  // first 60 in the list (user report, 0.3.4). Now that one movie is read
  // and shown at once, and looked up; "All movies" goes back to the list.
  async function openFocus(id) {
    S.tab = "movies"; S.gopen = id; S.focusId = id;
    render();
    try {
      if (!S.setup) S.setup = await readSetup();
      const d = await gql(`query ($id: ID!) { findGroup(id: $id) { ${GROUP_FIELDS} } }`, { id });
      const g = d && d.findGroup;
      if (!g || S.focusId !== id) return;
      S.focus = { ...g, id: String(g.id) };
      render();
      if (gaps(S.focus).length && canLook(S.focus) && !S.look.has(`g:${id}`)) lookGroup(S.focus);
    } catch (e) { S.msg = `Could not open the movie: ${e.message}`; render(); }
  }
  // ?tab= picks the tab and stays in the address (1.8.0, audit 2026-11-10; it
  // was stripped after use). Looked at once per address: the 800 ms tick
  // calls this too, and a tab the page changed itself must not be put back.
  let tabSeen = null;
  function tabFromAddress() {
    if (location.search === tabSeen) return false;
    tabSeen = location.search;
    const t = tabFromUrl(location.search);
    if (!t.tab || (t.tab === S.tab && !S.focusId)) return false;
    S.tab = t.tab; setPref("tab", t.tab); S.armed = false;
    if (S.focusId) leaveFocus();
    return true;
  }
  // The tab shown, written into the address (replaceState: no new history
  // entry), other parameters kept.
  function writeTab(tab) {
    if (location.pathname !== PAGE_PATH) return;
    const next = tabUrl(location.search, tab);
    if (next !== location.search) history.replaceState(history.state, "", PAGE_PATH + next);
    tabSeen = next;
  }
  function setTab(tab) { S.tab = tab; setPref("tab", tab); writeTab(tab); }
  function focusFromUrl() {
    if (location.pathname !== PAGE_PATH) return;
    if (tabFromAddress()) render();
    const q = new URLSearchParams(location.search).get("g");
    if (q && q !== S.focusId) openFocus(q);
  }
  const groupById = (id) => (S.focus && S.focus.id === String(id) ? S.focus : (S.groups || []).find((g) => g.id === String(id)));

  // Name-only movies start unticked: two films can share a title.
  const ticked = (c) => (c.byName ? S.on.has(c.key) : !S.off.has(c.key));

  // ═══ Running: here, or in the background ═══════════════════════════════════
  // One job per movie, done by the server part either way. "Run here" calls
  // it movie by movie while the page stays open; "Run in the background"
  // hands the list to a Stash task that goes on with the browser closed
  // (user, 0.3.0: "if I close the browser will it continue?"). The task
  // writes its progress into the plugin config ("run"), which the page reads.
  const TASK_NAME = "Run";
  function jobFor(c, kind) {
    const r = S.look.get(c.key);
    const fields = r?.state==="ok" ? {...r.fields} : {};
    const supplement = Object.values(fields).includes("extra") ? {url:r.extra.url,...leanLook(r.extra)} : null;
    return { fields, supplement, cand: candPayload(c), look: r && r.state === "ok" ? leanLook(r) : null,
      order: kind === "make" && S.order.has(c.key) ? Object.fromEntries(S.order.get(c.key)) : null,
      group_id: c.group ? String(c.group.id) : null, renumber: kind === "make" };
  }
  const blankRun = (label, total, here) => ({ id: `r${Date.now()}`, label, total, done: 0, skipped: 0, failed: 0, scenes: 0, scraped: 0,
    now: "", results: [], startedAt: Date.now(), here });
  function tally(run, cand, r) {
    const key = r.status === "done" ? "done" : r.status === "skipped" ? "skipped" : "failed";
    run[key] += 1;
    run.scenes += r.scenes || 0; run.scraped += r.scraped || 0;
    if (r.status !== "done" || (r.notes && r.notes.length))
      run.results = run.results.concat({ key: cand.key, title: cand.title, status: r.status, why: r.why || (r.notes || []).join("; ") }).slice(-200);
  }
  async function runHere(kind, jobs, opts, label) {
    const batch = `b${Date.now()}`;
    S.run = { ...blankRun(label, jobs.length, true), batch };      // batch: the end card's Undo
    S.sheet = null; S.msg = "";
    render();
    for (const job of jobs) {
      if (S.run.stopAsked) { S.run.stopped = true; break; }
      S.run.now = job.cand.title; drawRun();
      let r;
      try { r = await serverOp("apply", { job: JSON.stringify(job), opts: JSON.stringify(opts), batch, kind, label }); }
      catch (e) { r = { status: "failed", why: e.message }; }
      tally(S.run, job.cand, r || { status: "failed", why: "no answer from the server part" });
      if (r && r.status === "done") { S.look.delete(job.cand.key); }
      drawRun();
    }
    S.run.now = ""; S.run.finishedAt = Date.now();
    await afterRun();
  }
  // A run in this tab ends with the tab: the browser asks first (user,
  // 0.3.0: "it does not warn me that if I close the browser the task stops").
  window.addEventListener("beforeunload", (ev) => {
    if (S.run && S.run.here && !S.run.finishedAt) { ev.preventDefault(); ev.returnValue = ""; }
  });
  // The worker can finish before runPluginTask returns. Never write a stale
  // settings snapshot after dispatch. The queue description survives reloads.
  async function enqueuePlan(plan, initial) {
    const description = "Movies Toolkit · " + plan.label + " [" + plan.id + "]";
    await updateConfig((mine) => ({ ...mine, run: JSON.stringify(initial), runStop: "", runJob: description }));
    const d = await gql(`mutation ($p: ID!, $t: String!, $a: Map, $desc: String!) {
      runPluginTask(plugin_id: $p, task_name: $t, args_map: $a, description: $desc) }`,
      { p: PLUGIN_ID, t: TASK_NAME, a: { mode: "run", plan: JSON.stringify(plan) }, desc: description });
    return String(d.runPluginTask || "");
  }
  function queuedRun(queue, job) {
    return !!job && (queue || []).some((j) => String(j.id) === job ||
      (job.startsWith("Movies Toolkit · ") && String(j.description || "").endsWith(job)));
  }
  async function runBackground(kind, jobs, opts, label) {
    if (runActive()) { S.msg = "Another background job is running: wait for it to finish, or stop it."; render(); return; }
    const plan = { id: `r${Date.now()}`, kind, label, opts, jobs, batch: `b${Date.now()}` };
    S.sheet = null; S.msg = "";
    try {
      const job = await enqueuePlan(plan, { ...blankRun(label, jobs.length, false), id: plan.id, batch: plan.batch });
      S.run = { ...blankRun(label, jobs.length, false), id: plan.id, job, batch: plan.batch };
      setPref("runSeen", "");
      for (const j of jobs) S.look.delete(j.cand.key);
      setTimeout(pollRun, 1500);
    } catch (e) { S.msg = `The background run did not start: ${serverMessage(e)}`; }
    render();
  }
  // The scan (1.3.0): every movie looked up by the server part as a Stash
  // task, nothing written; the page pulls what it found (`results`).
  async function startScan(list, again) {
    if (!serverScan()) { S.msg = `The scan needs the server part ${SCAN_MIN}. Settings > Plugins: update Movies Toolkit, then Reload plugins.`; render(); return; }
    if (runActive() || !list.length) return;
    S.flowView = null;
    const plan = scanPlanOf(list, again, Date.now(), (k) => S.pick.get(k) || null), label = plan.label;
    S.sheet = null; S.msg = "";
    const blank = { ...blankRun(label, list.length, false), kind: "scan", found: 0, byname: 0, pick: 0, notfound: 0 };
    try {
      const job = await enqueuePlan(plan, { ...blank, id: plan.id });
      S.run = { ...blank, id: plan.id, job };
      setPref("runSeen", "");
      setTimeout(pollRun, 1500);
    } catch (e) { S.msg = `The scan did not start: ${serverMessage(e)}`; }
    render();
  }
  // A background run's progress, every few seconds while the page is open.
  // audit 2026-11-10 (S2): off the page the run is looked at every 30 s (it was 3 s wherever Stash was open)
  const POLL_AWAY = 30000;
  let pollSlow = false;
  const pollAway = () => !pageEl || !pageEl.isConnected;
  // (1.9.3: pollFails, the failures in a row; see pollRetryMs)
  let pollFails = 0;
  let pollTimer = 0, goneCount = 0, pollN = 0;
  async function pollRun() {
    clearTimeout(pollTimer);
    let d;
    try { d = await gql(`{ configuration { plugins(include: ["${PLUGIN_ID}"]) } jobQueue { id status description } }`); }
    catch (_) { const ms = pollRetryMs(++pollFails, pollAway(), POLL_AWAY); pollSlow = ms >= POLL_AWAY; pollTimer = setTimeout(pollRun, ms); return; }
    pollFails = 0;
    const mine = await SD.read(d?.configuration?.plugins?.[PLUGIN_ID] || {});
    let st = null;
    try { st = mine.run ? JSON.parse(mine.run) : null; } catch (_) {}
    if (!st) return;
    const job = String(mine.runJob || "");
    const alive = queuedRun(d.jobQueue, job);
    const asked = !!(S.run && S.run.id === st.id && S.run.stopAsked);
    S.run = { ...st, here: false, job, stopAsked: asked || mine.runStop === st.id };
    // 1.8.0 (audit 2026-11-10): this repair's failure was swallowed; now in the console and said once per run
    if (stopLost(mine, S.run)) { const rid = S.run.id; updateConfig((m) => ({ ...m, runStop: rid })).catch((e) => stopNotPassed(rid, e)); }
    if (!st.finishedAt) {
      // the task is gone without finishing: Stash restarted, or it was
      // stopped from Stash's own task list
      goneCount = alive ? 0 : goneCount + 1;
      if (goneCount >= 3) { S.run.finishedAt = Date.now(); S.run.lost = true; }
    }
    if (S.run.kind === "scan") {
      // Another tab or the splitter may have linked files during the scan.
      if (S.run.finishedAt) {
        try { await reloadGroups(); }
        catch (_) { S.msg=uiText("Could not refresh memberships. Refresh before creating a movie.","Rattachements non actualisés. Actualise avant de créer un film."); }
        await pullResults(); render(); return;
      }
      if (++pollN % 4 === 0 && (await pullResults()) && !S.sheet && pageEl && !pageEl.contains(document.activeElement)) render();
      drawRun();
      pollSlow = pollAway(); pollTimer = setTimeout(pollRun, pollSlow ? POLL_AWAY : 3000);
      return;
    }
    if (S.run.finishedAt) { await afterRun(); return; }
    drawRun();
    pollSlow = pollAway(); pollTimer = setTimeout(pollRun, pollSlow ? POLL_AWAY : 3000);
  }
  async function afterRun() {
    refetchSoon();
    try { await reloadGroups(); } catch (_) {}
    S.log = await readLog();
    render();
  }
  // 1.8.0 (audit 2026-11-10): a Stop that could not be passed on is the toast
  // (as in the other toolkits) and stays on the page until dismissed; it was
  // only the card above the page. The poll asks again while the run goes.
  async function stopRun() {
    if (!S.run || S.run.finishedAt) return;
    S.run.stopAsked = true; drawRun();
    if (!S.run.here) {
      const rid = S.run.id;
      try { await updateConfig((mine) => ({ ...mine, runStop: rid })); }
      catch (e) { stopSaid = rid; showToast(`Not stopped: ${e.message}`, "error"); noteMsg(`Not stopped: ${e.message} It is asked again while this page is open; Stash's own task list (Settings > Tasks) can stop it too.`, true); }
    }
  }
  // the repair of a lost Stop (pollRun) that failed: logged, and said once per run
  let stopSaid = "";
  function stopNotPassed(rid, e) {
    const why = (e && e.message) || String(e);
    log(`Stop not passed on to the run ${rid}: ${why}`, "error");
    if (stopSaid === rid) return;
    stopSaid = rid;
    showToast(`Not stopped: ${why}`, "error");
  }
  function drawRun() {
    // on Find the job is part of the step card at the top
    const fl = pageEl && S.tab === "find" && pageEl.querySelector('[data-a="flow"]');
    if (fl) { fl.innerHTML = flowHtml(); return; }
    const el = pageEl && pageEl.querySelector('[data-a="run"]');
    if (el) el.innerHTML = runCard(); else render();
  }

  // An existing group in the shape the finder uses.
  function groupCand(g) {
    const links = [];
    for (const u of g.urls || []) { const m = movieKeyOf(u); if (m && !links.some((x) => x.key === m.key)) links.push(m); }
    return { key: `g:${g.id}`, title: g.name, links, names: [], group: g,
      scenes: (g.scenes || []).map((s) => ({ id: String(s.id), n: (sceneNameOf(s) || {}).n || null, scene: s, inGroup: true })) };
  }

  async function saveOrder(g, rows) {
    const batchId = `b${Date.now()}`;
    const fresh = await readScenesById(rows.map((r) => r.id));
    const byId = new Map(fresh.map((s) => [String(s.id), s]));
    await updateLog((L) => L.concat({ id: batchId, at: Date.now(), kind: "order", label: `Renumbered the scenes of ${g.name}`, groups: [],
      scenes: rows.filter((r) => byId.has(r.id)).map((r) => ({ id: r.id, before: sceneBefore(byId.get(r.id)), fields: ["groups"],
        after: { groups: withGroup(byId.get(r.id).groups, g.id, r.n) } })) }));
    for (const r of rows) { const s = byId.get(r.id); if (s) await gql(M.sceneUpdate, { i: { id: r.id, groups: withGroup(s.groups, g.id, r.n) } }); }
    return batchId;      // for the toast's Undo
  }


  // What Undo reads fresh (audit 2026-11-03): every field Movies.py logs.
  const UNDO_SCENE = `id title details date director urls studio { id } groups { group { id } scene_index } stash_ids { endpoint stash_id }
    performers { id } tags { id }`;
  const UNDO_GROUP = "id name aliases date duration director synopsis urls studio { id } tags { id }";
  async function undo(batchId) {
    if (S.busy) return;
    S.armed = false;
    // a background run writes into History as it goes: Undo waits for it
    // to end, so nothing is logged into a batch already taken back
    if (runActive() && S.run.kind !== "scan") { S.msg = "A run is still going: Undo once it has finished, or stop it first."; render(); return; }
    // the log read again: the page's copy can be older than the run or
    // another tab that wrote since
    const fresh = await readLog();
    const b = fresh.find((x) => x.id === batchId);
    if (!b) { S.msg = "That entry is no longer in History."; render(); return; }
    if (b.undone) { S.log = fresh; S.msg = "Already undone."; render(); return; }
    S.busy = "Undoing…"; render();
    const errs = [], kept = [], keptGroups = [], gone = [], old = [], changed = new Map(), done = new Set();
    const note = (fs) => { for (const f of fs) changed.set(f, (changed.get(f) || 0) + 1); };
    // each part once: one undone before (the rest failed last time) is not done again.
    // 1.10.0 (audit 2026-12-10, M1): a part `fn` leaves (LEFT: an old entry
    // that does not say what was written) is neither done nor an error
    const LEFT = {};
    const step = async (key, item, fn) => {
      if (item && item.undone) { done.add(key); return; }
      try { if ((await fn()) !== LEFT) done.add(key); } catch (e) { errs.push(e.message); }
    };
    // scenes first: a group made by the batch is then empty when removed
    const scs = b.scenes || [];
    let now = null;
    if (scs.some((sc) => sc.after && !sc.undone)) {
      try {
        const d = await gql(`query ($ids: [ID!]) { findScenes(ids: $ids, filter: {per_page: -1}) { scenes { ${UNDO_SCENE} } } }`, { ids: scs.map((sc) => String(sc.id)) });
        now = new Map((d?.findScenes?.scenes || []).map((x) => [String(x.id), x]));
      } catch (e) { errs.push(`Could not read the scenes again, so they were left: ${e.message}`); }
    }
    for (const [n, sc] of scs.entries()) {
      await step(`s${n}`, sc, async () => {
        // 1.10.0 (M1): an entry from before 1.6.2 was written back whole,
        // over whatever came since (rule 5): now it is left, and said
        if (!sc.after) { old.push(`scene ${sc.id}`); return LEFT; }
        // a fresh read that failed: refused, never written blind
        if (!now) throw new Error(`scene ${sc.id} not read`);
        const cur = now.get(String(sc.id));
        if (!cur) { gone.push(sc.id); return; }
        const r = undoInput({ ...sc, fields: sc.fields || ["groups"] }, sceneNow(cur));
        note(r.changed);
        if (!Object.keys(r.input).length) return;
        await gql(M.sceneUpdate, { i: { id: sc.id, ...r.input } });
      });
    }
    // chapters (1.1.0): each scene's field back to what it was. 1.10.0
    // (audit 2026-12-10, D4): only while it still holds what was written
    // (`after`, read fresh); one changed since is left and named. An entry
    // from before 1.10.0 does not say what it wrote: left, and said.
    const chs = b.chapters || [];
    let chNow = null;
    if (chs.some((c) => c.after && !c.undone)) {
      try {
        const d = await gql(`query ($ids: [ID!]) { findScenes(ids: $ids, filter: {per_page: -1}) { scenes { id custom_fields } } }`, { ids: chs.map((c) => String(c.scene)) });
        chNow = new Map((d?.findScenes?.scenes || []).map((x) => [String(x.id), chaptersValue(parseChapters(x.custom_fields))]));
      } catch (e) { errs.push(`Could not read the chapters again, so they were left: ${e.message}`); }
    }
    for (const [n, c] of chs.entries()) {
      await step(`c${n}`, c, async () => {
        if (!c.after) { old.push(`the chapters of scene ${c.scene}`); return LEFT; }
        if (!chNow) throw new Error(`the chapters of scene ${c.scene} not read`);
        if (!chNow.has(String(c.scene))) { gone.push(c.scene); return; }
        if (chNow.get(String(c.scene)) !== chaptersValue(c.after)) { note(["chapters"]); return; }
        await gql(M.sceneUpdate, { i: chaptersUpdate(c.scene, c.before) });
      });
    }
    // markers: those the move to custom fields took away. 1.0's own chapter
    // markers (`made`, `changed`) are no longer undone (1.10.0, M1): their
    // entries do not say what was written; they are left, and said.
    const mk = b.markers || {};
    if ((mk.made || []).length || (mk.changed || []).length) old.push(plural((mk.made || []).length + (mk.changed || []).length, "chapter marker"));
    const rm = mk.removed || [];
    // 1.10.0 (D1): a record with the marker's id is made again only when
    // that marker is gone (a delete that failed left it, and its record)
    let still = null;
    if (rm.some((m) => m.id && !m.undone)) {
      try {
        const d = await gql(`query ($ids: [ID!]) { findScenes(ids: $ids, filter: {per_page: -1}) { scenes { id scene_markers { id } } } }`,
          { ids: [...new Set(rm.map((m) => String(m.scene_id)))] });
        still = new Set((d?.findScenes?.scenes || []).flatMap((x) => (x.scene_markers || []).map((m) => String(m.id))));
      } catch (e) { errs.push(`Could not read the markers again, so they were left: ${e.message}`); }
    }
    for (const [n, m] of rm.entries()) {
      await step(`mr${n}`, m, async () => {
        if (m.id) {
          if (!still) throw new Error(`marker ${m.id} not read`);
          if (still.has(String(m.id))) return;
        }
        // 1.6.2 logs a moved marker's tags and end as well, made again with it
        await gql(M.markerCreate, { i: { scene_id: m.scene_id, title: m.title, seconds: m.seconds, primary_tag_id: m.primary_tag_id,
          ...(m.tag_ids && m.tag_ids.length ? { tag_ids: m.tag_ids } : {}), ...(m.end_seconds != null ? { end_seconds: m.end_seconds } : {}) } });
      });
    }
    for (const [n, g] of (b.groups || []).entries()) {
      await step(`g${n}`, g, async () => {
        if (g.made) {
          // 1.10.0 (audit 2026-12-10, D3): a movie the batch made goes only
          // once its scenes are back (none failed above), and only while
          // nothing else is in it: a scene, a sub-movie or a movie it is in
          // that came since keeps it, named. One already gone is done.
          if (errs.length) return LEFT;
          const d = await gql(`query ($id: ID!) { findGroup(id: $id) { id name scene_count(depth: 0) sub_group_count(depth: 0) containing_groups { group { id } } } }`, { id: g.id });
          const cur = d && d.findGroup;
          if (!cur) return;
          if (cur.scene_count || cur.sub_group_count || (cur.containing_groups || []).length) { keptGroups.push(cur.name || g.name || g.id); return; }
          await gql(M.groupDestroy, { i: { id: g.id } });
          return;
        }
        if (!g.before || !Object.keys(g.before).length) return;
        if (!g.after) { old.push(`movie ${g.id}`); return LEFT; }
        const d = await gql(`query ($id: ID!) { findGroup(id: $id) { ${UNDO_GROUP} } }`, { id: g.id });
        const cur = d && d.findGroup;
        if (!cur) { gone.push(g.id); return; }
        const r = undoInput({ ...g, fields: Object.keys(g.before) }, groupBefore(cur, g.before));
        note(r.changed);
        if (Object.keys(r.input).length) await gql(M.groupUpdate, { i: { id: g.id, ...r.input } });
      });
    }
    const all = errs.length === 0;
    // studios a run made (0.3.0 "add studios"): only once every other part
    // came back, and only a studio nothing uses (a scene, performer, movie
    // or child studio given it since: it stays, named)
    const studios = b.studios || [];
    if (all) {
      for (const [n, id] of studios.entries()) {
        await step(`st${n}`, null, async () => {
          const d = await gql(`query ($id: ID!) { findStudio(id: $id) { id name scene_count(depth: 0) image_count(depth: 0) gallery_count(depth: 0)
            performer_count(depth: 0) group_count(depth: 0) scene_marker_count(depth: 0) child_studios { id } } }`, { id });
          const st = d && d.findStudio;
          if (!st) return;
          if (!studioUnused(st)) { kept.push(st.name || id); return; }
          await gql(M.studioDestroy, { i: { id } });
        });
      }
    }
    // marked per part: a part that failed stays undoable, the entry is
    // undone only when every part came back (1.10.0: and none was left as old)
    const ok = errs.length === 0 && !old.length, at = Date.now();
    const mark = (list, p) => (list || []).map((it, n) => (done.has(`${p}${n}`) && it && typeof it === "object" && !it.undone ? { ...it, undone: at } : it));
    const markItems = (x) => ({ ...x, scenes: mark(x.scenes, "s"), chapters: mark(x.chapters, "c"), groups: mark(x.groups, "g"),
      ...(x.markers ? { markers: { ...x.markers, removed: mark(x.markers.removed, "mr") } } : {}), ...(ok ? { undone: at } : {}) });
    try { await updateLog((L) => L.map((x) => (x.id === batchId ? markItems(x) : x))); } catch (e) { errs.push(e.message); }
    S.busy = "Reading your movies again…"; busyLine();
    try { await reloadGroups(); } catch (_) {}
    S.busy = "";
    refetchSoon();
    const extra = [];
    if (changed.size) extra.push(`Left as they are, changed since the save: ${[...changed].map(([f, c]) => (c > 1 ? `${f} (${c})` : f)).join(", ")}.`);
    if (kept.length) extra.push(`Kept ${kept.length === 1 ? "the studio" : "the studios"} ${kept.join(", ")}: in use now.`);
    if (keptGroups.length) extra.push(`Kept ${keptGroups.length === 1 ? "the movie" : "the movies"} ${keptGroups.join(", ")}: other scenes or movies are in ${keptGroups.length === 1 ? "it" : "them"} now.`);
    if (gone.length) extra.push(`${plural(gone.length, "item")} gone from Stash since.`);
    if (old.length) extra.push(`Left as ${old.length === 1 ? "it is" : "they are"}: ${old.slice(0, 4).join(", ")}${old.length > 4 ? "…" : ""}. ${old.length === 1 ? "That part" : "Those parts"} of an older entry ${old.length === 1 ? "does" : "do"} not say what was written, so Undo cannot tell what changed since; change ${old.length === 1 ? "it" : "them"} by hand if needed.`);
    if (!all && studios.length) extra.push("The studios it made stay until the rest is undone.");
    noteMsg((errs.length ? `Partly undone, ${errs.length} problem${errs.length === 1 ? "" : "s"}: ${errs[0]} Undo again for the rest.` : old.length ? "Partly undone." : "Undone.") +
      (extra.length ? ` ${extra.join(" ")}` : ""), errs.length > 0);
  }

  // ═══ The page ══════════════════════════════════════════════════════════════

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtN = (n) => (n ?? 0).toLocaleString();
  function plural(n,w,ws) {
    const word = uiLanguage==="fr" ? ({scene:"scène",movie:"film",file:"fichier",tag:"étiquette",chapter:"chapitre",folder:"dossier","fichier de film complet":n===1?w:"fichiers de film complet"}[w]||w) : w==="groupe"?"group":w;
    const many = w==="fichier de film complet" ? word : ws || word+"s";
    return `${fmtN(n)} ${n===1?word:many}`;
  }
  // The suite's one wording (RT.ago): "just now", "5 min ago", "3 h ago",
  // "yesterday", "4 days ago" (was "36 h ago" before 2026-11-03).
  function fmtAgo(at, now) {
    return RT.ago(at, now);
  }
  function navigate(url) {
    history.pushState({}, "", url);
    window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
  }

  const ICON = {
    film: '<rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="M5 3v10M11 3v10M2.5 6h2.5M2.5 10h2.5M11 6h2.5M11 10h2.5"/>',
    search: '<circle cx="7" cy="7" r="4.3"/><path d="M10.2 10.2l3.3 3.3"/>',
    list: '<path d="M5.5 4h8M5.5 8h8M5.5 12h8"/><circle cx="2.8" cy="4" r=".8"/><circle cx="2.8" cy="8" r=".8"/><circle cx="2.8" cy="12" r=".8"/>',
    flag: '<path d="M3.5 14V2.5M3.5 3h8l-1.8 3 1.8 3h-8"/>',
    undo: '<path d="M5 4.5L2.5 7 5 9.5"/><path d="M2.5 7h7a3.5 3.5 0 0 1 0 7H8"/>',
    check: '<path d="M3 8.5l3 3 7-7"/>',
    play: '<path d="M5 3.5l8 4.5-8 4.5z"/>',
    chev: '<path d="M6 4l4 4-4 4"/>',
    next: '<path d="M4 3.5l6 4.5-6 4.5zM12 3.5v9"/>',
    x: '<path d="M4 4l8 8M12 4l-8 8"/>',
    plus: '<path d="M8 3v10M3 8h10"/>',
    refresh: '<path d="M13 3.5v3h-3"/><path d="M12.6 6.5A5 5 0 1 0 13 9.5"/>',
    clock: '<circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2.2 1.4"/>',
    plug: '<path d="M6 2v3M10 2v3M4.5 5h7v2.5a3.5 3.5 0 0 1-7 0zM8 11v3"/>',
    back: '<path d="M10 4L6 8l4 4"/>',
    folder: '<path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h3l1.5 1.5h4.5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z"/>',
    cog: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7M3.6 3.6l1.2 1.2M11.2 11.2l1.2 1.2M3.6 12.4l1.2-1.2M11.2 4.8l1.2-1.2"/>',
    gear: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7M3.6 3.6l1.2 1.2M11.2 11.2l1.2 1.2M3.6 12.4l1.2-1.2M11.2 4.8l1.2-1.2"/>',
  };
  // Size and stroke on the element too: an icon drawn before the stylesheet
  // is in filled the whole page black (user report, 0.2.0).
  const ic = (k) => `<svg class="mv-ic" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" aria-hidden="true">${ICON[k] || ""}</svg>`;
  const spin = '<span class="mv-spin" aria-hidden="true"></span>';
  // 1.8.0 (audit 2026-11-10): Sources, last, as in the other toolkits
  // 1.9.0: By folder, beside Find (a forum request)
  // 1.9.4 (plan 2026-12-05): the last tab is Settings with the cog, as in Performers Toolkit (its key stays `sources`)
  const SUBTABS = () => [["full",uiText("To do", "À traiter"),"film"],["find",uiText("Identify", "Identifier"),"search"],["movies",uiText("Complete", "Compléter"),"list"],
    ["chapters",uiText("Chapters", "Chapitres"),"flag"],["audit","Audit","check"],["history",uiText("History", "Historique"),"undo"]];

  const TABS=()=>[["full",uiText("Inbox","À traiter"),"film"],["movies",uiText("Movies","Films"),"list"],["history",uiText("Activity","Activité"),"undo"]];
  const parentTab=k=>({find:"full",folder:"full",chapters:"movies",audit:"history"})[k]||k;
  function sectionTabs(){
    const k=parentTab(S.tab);
    return ["movies","history"].includes(k)?`<div class="mv-line mv-switch">${SUBTABS().filter(([v])=>parentTab(v)===k).map(([v,l])=>`<button class="mv-chip ${S.tab===v?"on":""}" data-tab="${v}">${l}</button>`).join("")}</div>`:"";
  }
  // Keyboard ownership (audit K3, 2026-11-03): while a sheet of /movies or
  // a chapter dot's menu is open the keys are this plugin's (RT.claimKeys),
  // so other plugins' keys stand down; every way out gives them back
  // (closed, the page left or unmounted): render, the menu's open and close,
  // the unmount, the route signal and the 800 ms tick all call this.
  function keysOpen() {
    if (document.getElementById("mv-dotmenu")) return true;
    return !!S.sheet && !!pageEl && pageEl.isConnected && location.pathname === PAGE_PATH;
  }
  function syncKeys() { if (keysOpen()) RT.claimKeys(); else RT.releaseKeys(); }
  function render() {
    if (!pageEl || !pageEl.isConnected) { syncKeys(); return; }
    // 1.9.4: a draw while a Settings box is being typed in (a run's poll) would take the half-typed text away:
    // it waits until the box is left
    const a = document.activeElement;
    if (S.tab === "sources" && a && a.tagName === "INPUT" && a.closest && a.closest("[data-sxs-host]") && pageEl.contains(a)) {
      if (!a.dataset.mvLater) { a.dataset.mvLater = "1"; a.addEventListener("blur", () => setTimeout(render, 0), { once: true }); }
      syncKeys(); return;
    }
    try { renderNow(); } finally { syncKeys(); }
  }
  // Full films use an independent, paged local inventory. Duration only suggests candidates.
  const FI = {view:"new",minutes:70, rows:null, tags:[], selected:new Set(), busy:"", status:"", q:"", page:0, tag:"", plan:null, undo:null, reviews:{}};
  function fullRow(s, reviews) {
    const file=s.files[0]||{}, duration=Number(file.duration)||0;
    const chapters=parseChapters(s.custom_fields).length;
    const linked=s.groups.some(g=>g.group.duration && Math.abs(duration-g.group.duration)<Math.max(60,duration*.02));
    const flagged=sceneNameOf(s);
    const review=reviews[s.id],ids=new Set(s.scene_markers.map(m=>m.id));
    const saved=Array.isArray(review?.saved)?review.saved.filter(id=>ids.has(id)):[];
    const complete=review?.expected>0&&review?.split?.state==="done"&&review.split.count===review.expected;
    const validated=review?.validated!=null&&saved.length===review.saved?.length?review.validated:new Set(saved).size;
    const prepared=review?.expected>0&&!review.conflicts&&validated===review.expected;
    const evidenceText=()=>{
      if(FI.splitter===false)return linked?uiText("Duration matches a linked movie","Durée concordante avec un film lié"):uiText("Check movie details","Vérifier la fiche");
    const state=complete?uiText("Done · ", "Terminé · ")+review.split.count+uiText(" files organized", " fichiers classés"):
      review?.split?.state==="queued"?uiText("Queued · Stash #", "En attente · Stash #")+review.split.job:
      review?.split?.state==="running"?review.split.stage+" "+review.split.index+"/"+review.split.total:
      review?.split?.state==="failed"?uiText("Split interrupted", "Découpage interrompu"):
      prepared?uiText("Ready to split", "Prêt à découper"):review?.expected?uiText("Check split · ", "Découpage à vérifier · ")+validated+"/"+review.expected+uiText(" validated", " validées"):
      review?.identifiedOnly?uiText("Metadata needed", "Métadonnées à compléter"):review?uiText("Check split", "Découpage à vérifier"):uiText("Needs identification", "À identifier");
    const evidence=[state, linked?uiText("Group duration matches", "Durée du groupe concordante"):"",chapters?chapters+uiText(" chapters"," chapitres"):"",s.scene_markers.length?s.scene_markers.length+uiText(" markers"," marqueurs"):"",flagged?uiText("Numbered scene", "Scène numérotée"):"",s.files.length!==1?uiText("Multiple files", "Plusieurs fichiers"):""].filter(Boolean);
    return evidence.join(" · ");
    };
    return {id:s.id,studio:s.studio?.name,date:s.date,title:s.title||file.basename||uiText("Untitled", "Sans titre"),duration,eligible:s.files.length===1,
      tags:s.tags.map(t=>t.id),stamp:s.updated_at,organized:s.organized,complete,stage:complete?"done":["queued","running"].includes(review?.split?.state)?"running":prepared?"prepared":review?"review":"identify",evidenceText,bucket:complete?"done":review?"active":"new",ready:!!review&&!review.identifiedOnly};
  }
  const FI_FIELDS="id updated_at organized title studio { name } date files { basename duration } groups { group { duration } } tags { id } custom_fields scene_markers { id }";
  async function filmScan(){
    FI.selected.clear();FI.rows=null;FI.page=0;FI.plan=null;FI.status="";
    const reviews=await serverOp("mediaIndexer",{action:"index"}).catch(()=>null);
    FI.splitter=!!reviews?.reviews && reviews.available!==false;
    FI.queue=reviews?.queue;
    FI.reviews=reviews?.reviews || {};
    if(!FI.splitter) FI.view="all";
    else if(FI.wasStandalone) FI.view="new";
    FI.wasStandalone=!FI.splitter;
    const result=await gql("{findTags(filter:{per_page:-1,sort:\"name\"}){tags{id name aliases}}}");
    FI.tags=result.findTags.tags;
    const seen=new Map();
    let total;
    for(let p=1;;p++){
      const data=(await gql(`query Inventory($page:Int!,$min:Int!){findScenes(filter:{page:$page,per_page:100,sort:"id",direction:ASC},scene_filter:{duration:{modifier:GREATER_THAN,value:$min}}){count scenes{${FI_FIELDS}}}}`,{page:p,min:FI.minutes*60-1})).findScenes;
      if(total!==undefined&&data.count!==total)throw Error(uiText("Library changed. Scan again.", "Bibliothèque modifiée. Relance le scan."));
      total=data.count;
      for(const scene of data.scenes)seen.set(scene.id,fullRow(scene,FI.reviews));
      FI.busy=uiText("Reading Stash · ", "Lecture de Stash · ")+seen.size+" / "+total;render();
      if(seen.size===total)break;
      if(!data.scenes.length||p*100>=total)throw Error(uiText("Incomplete results. Scan again.", "Lecture incomplète. Relance le scan."));
    }
    FI.rows=[...seen.values()].sort((a,b)=>Number(b.ready)-Number(a.ready)||b.duration-a.duration);
    FI.status=()=>total+uiText(" entries read", " fiches lues");
  }
  function filmFiltered(){
    return (FI.rows||[]).filter(r=>(FI.view==="all"||r.bucket===FI.view)&&(!FI.q||r.title.toLowerCase().includes(FI.q.toLowerCase()))&&(!FI.pending||!r.organized));
  }
  function filmTabs(){
    if(FI.splitter===false)return `<span>${uiText("Local inventory · No split status","Inventaire local · Découpage non vérifié")}</span> · <button class="mv-link" data-tab="find">${uiText("Identify scenes","Identifier des scènes")}</button> · <button class="mv-link" data-tab="folder">${uiText("Search a folder","Chercher dans un dossier")}</button>`;
    return [["new",uiText("Needs identification", "À identifier")],["active",uiText("In progress", "En cours")],["done",uiText("Completed", "Terminés")],["all",uiText("All", "Tous")]].map(([key,label])=>{
      const count=key==="all"?FI.rows.length:FI.rows.filter(r=>r.bucket===key).length;
      return `<button class="mv-btn ${FI.view===key?"mv-pri":""}" aria-pressed="${FI.view===key}" data-fi="view" data-view="${key}">${label} (${count})</button>`
    }).join("");
  }
  function reconcileFilms(){
    const visible=new Set(filmFiltered().map(r=>r.id));
    for(const id of FI.selected)if(!visible.has(id))FI.selected.delete(id);
    FI.page=Math.min(FI.page,Math.max(0,Math.ceil(visible.size/30)-1));
  }
  function filmTarget(){
    const name=FI.tag.trim().toLowerCase();
    return FI.tags.filter(t=>[t.name,...(t.aliases||[])].some(n=>n.toLowerCase()===name));
  }
  function filmTable(){
    const list=filmFiltered(), first=FI.page*30;
    const rows=list.slice(first,first+30);
    return `<div class="mv-line"><b>${list.length} ${uiText("results ·", "résultats ·")} ${FI.selected.size} ${uiText("selected overall", "sélectionnés au total")}</b><span class="mv-grow"></span>
      <button class="mv-link" data-fi="all">${uiText("Select filtered results", "Sélectionner les résultats filtrés")}</button>
      <button class="mv-link" data-fi="none">${uiText("Clear selection", "Effacer la sélection")}</button></div>
      ${rows.map(r=>`<div class="mv-film-row"><input type="checkbox" aria-label="${uiText("Select", "Sélectionner")} ${esc(r.title)}" data-film="${esc(r.id)}" ${FI.selected.has(r.id)?"checked":""} ${r.eligible?"":"disabled"}>
        <div><a href="/scenes/${esc(r.id)}"><b>${esc(r.title)}</b></a>${analysisRow(r.id)}<div class="mv-muted"><span class="mv-evidence" data-stage="${r.stage}">${esc(r.evidenceText())}</span> · ${r.organized?uiText("Organized", "Organisé"):uiText("Unorganized", "Non organisé")}</div></div>
        <span>${fmtTime(r.duration)}</span>
        <div class="mv-line">${!FI.splitter?"":r.ready?`<button class="mv-btn mv-pri" data-fi="review" data-id="${esc(r.id)}">${r.stage==="done"?uiText("View", "Consulter"):r.stage==="running"?uiText("Track", "Suivre"):r.stage==="prepared"?uiText("Check split", "Vérifier le découpage"):uiText("Resume", "Reprendre")}</button><button class="mv-btn" data-fi="refresh" data-id="${esc(r.id)}">${uiText("Metadata", "Métadonnées")}</button>`:r.eligible?`<button class="mv-btn mv-pri" data-fi="prepare" data-id="${esc(r.id)}">${r.bucket==="active"?uiText("Finish splitting", "Compléter le découpage"):uiText("Identify", "Identifier")}</button>`:""}
        <a class="mv-btn" href="/scenes/${esc(r.id)}?mvchapters=1" data-go="/scenes/${esc(r.id)}?mvchapters=1">${uiText("Chapters", "Chapitres")}</a></div></div>`).join("")}
      <div class="mv-line"><button class="mv-btn" data-fi="prev" ${first?"":"disabled"}>${uiText("Previous", "Précédent")}</button>
      <span>Page ${FI.page+1} / ${Math.max(1,Math.ceil(list.length/30))}</span>
      <button class="mv-btn" data-fi="next" ${first+30>=list.length?"disabled":""}>${uiText("Next", "Suivant")}</button></div>`;
  }
  function analysisPanel(){
    const q=FI.queue;
    if(!q?.ids?.length)return "";
    const items=Object.entries(q.results||{}), counts={};
    for(const [,r] of items)counts[r.status]=(counts[r.status]||0)+1;
    const reasons={split:uiText("Split in progress","Découpage en cours"),stash:uiText("Stash is busy","Stash occupé"),io:uiText("Disk busy","Disque occupé"),manual:uiText("Paused","En pause"),unavailable:uiText("Waiting for Stash","Attente de Stash")};
    const phases={idle:uiText("Ready","Prête"),active:uiText("Analysing","Analyse en cours"),done:uiText("Finished","Terminée"),interrupted:uiText("Interrupted","Interrompue")};
    const label=q.paused?reasons.manual:phases[q.state]||reasons[q.reason]||"…";
    const resume=q.paused||["idle","interrupted"].includes(q.state);
    return `<div class="mv-card"><div class="mv-line"><strong>${uiText("Analysis queue","File d’analyse")} · ${items.length}/${q.ids.length}</strong>
      <progress value="${items.length}" max="${q.ids.length}"></progress><span role="status">${esc(label)} ${q.current?"#"+esc(String(q.current)):""}</span>
      ${q.state==="done"?"":`<button class="mv-btn" data-fi="${resume?"queueResume":"queuePause"}">${resume?uiText("Start / resume","Démarrer / reprendre"):uiText("Pause","Pause")}</button>`}
      <button class="mv-link" data-fi="queueStatus">${uiText("Refresh status","Actualiser la file")}</button></div>
      <div class="mv-muted">${uiText("Plans","Plans")} ${(counts.plan||0)+(counts.existing||0)} · ${uiText("Review","À vérifier")} ${counts.review||0} · ${uiText("Unidentified","Non identifiés")} ${(counts.unknown||0)+(counts.no_title||0)} · ${uiText("Skipped","Ignorés")} ${(counts.changed||0)+(counts.manual_review||0)} · ${uiText("Errors","Erreurs")} ${counts.error||0}</div>
      <small>${uiText("Low priority. Pauses during splits. Refresh the library to open new plans. No files are cut.","Priorité basse. Pause pendant les découpages. Actualiser la bibliothèque pour ouvrir les nouveaux plans. Aucun découpage.")}</small></div>`;
  }
  function analysisRow(id){
    const q=FI.queue;
    if(!q?.ids?.includes(id))return "";
    const r=q.results?.[id];
    const names={plan:uiText("Plan ready","Plan prêt"),existing:uiText("Existing plan","Plan existant"),review:uiText("Check matches","À vérifier"),unknown:uiText("No unique movie","Film non identifié"),no_title:uiText("Title needed","Titre requis"),changed:uiText("Source changed","Source modifiée"),manual_review:uiText("Manual review","Revue manuelle"),error:uiText("Analysis failed","Échec de l’analyse")};
    const status=r?names[r.status]:q.current===id?uiText("Current","En traitement"):uiText("Queued","En file");
    return `<div class="mv-muted">#${esc(id)} · ${esc(status||"—")}${r?.title?" · "+esc(r.title):""}${r?.refs?" · "+r.hits+"/"+r.refs+" "+uiText("matched","reconnues"):""}</div>`;
  }
  // Guided inbox. Local inventory and optional catalogue requests stay separate.
  const desk={id:null,detail:false,batch:false,quick:false,clips:false,items:null,proof:new Map()};
  function inboxRows(){
    if(!desk.clips)return filmFiltered();
    const q=FI.q.trim().toLowerCase();
    return (desk.items||[]).filter(r=>(desk.cast||r.rank>1)&&[r.title,r.cast,r.studio].join(" ").toLowerCase().includes(q));
  }
  async function readClips(){
    const items=new Map();
    let count;
    for(let page=1;;page++){
      const data=(await gql(`query Excerpts($page:Int!){findScenes(filter:{page:$page,per_page:100,sort:"id",direction:ASC},scene_filter:{is_missing:"group"}){count scenes{id title date studio{name} groups{group{id}} urls stash_ids{endpoint stash_id} performers{id name alias_list stash_ids{endpoint stash_id}} files{basename duration}}}}`,{page})).findScenes;
      if(count!==undefined&&count!==data.count)throw Error(uiText("Library changed. Try again.","Bibliothèque modifiée. Réessaie."));
      count=data.count;
      for(const s of data.scenes){
        if(s.groups.length||s.files.length!==1)continue;
        const number=sceneNameOf(s), link=s.urls.map(movieKeyOf).find(Boolean);
        const catalog=s.stash_ids.some(x=>x.stash_id&&/^https:\/\/(?:api\.)?(?:stashdb\.org|theporndb\.net)\//i.test(x.endpoint));
        const cast=s.performers.map(x=>x.name).join(", ");
        if(!link&&!number&&!catalog&&!cast)continue;
        const clues=[link&&uiText("Film link","Lien film"),number&&uiText("Numbered scene","Scène numérotée"),catalog&&uiText("Catalogue ID","ID catalogue"),cast].filter(Boolean);
        items.set(s.id,{scene:s,number,link,id:s.id,title:s.title||s.files[0].basename,duration:durOf(s),cast,studio:s.studio?.name,date:s.date,
          rank:link?4:number?3:catalog?2:1,evidenceText:()=>clues.join(" · ")});
      }
      FI.busy=uiText("Reading ungrouped scenes","Lecture des scènes sans groupe")+" · "+Math.min(page*100,count)+" / "+count;render();
      if(page*100>=count)break;
      if(data.scenes.length!==100)throw Error(uiText("Incomplete page","Page incomplète"));
    }
    desk.items=[...items.values()].sort((a,b)=>b.rank-a.rank);
    desk.proof.clear();
  }
  function deskActionAfterConfirm(id){
    const rows=inboxRows(),i=rows.findIndex(r=>r.id===id);
    if(i===-1&&rows.length){desk.id=rows[Math.min(rows.length-1,FI.page*30)].id;return}
    if(i>=0&&rows[i+1]){desk.id=rows[i+1].id;FI.page=Math.floor((i+1)/30)}
  }
  function deskAction(action,id){
    if(FI.busy)return;
    const rows=inboxRows();
    if(action==="batch"){desk.batch=!desk.batch;FI.plan=null;FI.pending=false}
    if(action==="quick")desk.quick=!desk.quick;
    if(action==="cast"){desk.cast=!desk.cast;FI.page=0;desk.detail=false}
    if(action==="back")desk.detail=false;
    if(action==="pick"){desk.id=id;desk.detail=true}
    if(action==="forward"||action==="backward"){
      const r=rows[rows.findIndex(x=>x.id===desk.id)+(action==="forward"?1:-1)];
      if(!r)return;
      desk.id=r.id;FI.page=Math.floor(rows.indexOf(r)/30);
    }
    if(action==="clips"||action==="films"){
      desk.clips=action==="clips";desk.detail=false;desk.id=null;FI.q="";FI.page=0;FI.status="";
    }
    if(action==="editions"){
      const r=rows.find(x=>x.id===id);
      const title=pageEl.querySelector("[data-title-hint]")?.value.trim();
      if(!r||!title)return;
      r.hint=title;r.editions=null;
      const c={key:"excerpt:"+id,title,links:r.link?[r.link]:[],scenes:[{id,n:r.number?.n||null,scene:r.scene}]};
      FI.status="";FI.busy=uiText("Comparing editions…","Comparaison des éditions…");render();
      serverOp("lookup",{cand:JSON.stringify(candPayloadOf(c,null))}).then(v=>{
        if(!v)throw Error(uiText("No response","Aucune réponse"));
        r.editions=v.choices?.length?v.choices:[v.movie||v.scraped||v.pick].filter(Boolean);
        r.notes=v.notes||[];
      }).catch(e=>FI.status=e.message).finally(()=>{FI.busy="";render()});
      return;
    }
    if(action==="read"||action==="proof"){
      FI.status="";FI.busy=uiText("Checking…","Vérification…");render();
      const job=action==="read"?readClips():serverOp("editionReview",{ids:JSON.stringify([id]),url:""}).then(v=>{
        if(!v?.rows)throw Error(uiText("Check unavailable","Vérification indisponible"));
        desk.proof.set(id,v);
        const r=rows.find(x=>x.id===id),hits=v.rows[id]||[];
        if(r&&!r.hint&&hits.length===1)r.hint=sceneNumberOf(hits[0].title)?.title;
      });
      job.catch(e=>FI.status=e.message).finally(()=>{FI.busy="";if(action==="read")FI.page=0;render()});return;
    }
    render();
    const active=pageEl.querySelector(".v3-list [aria-current=true]");
    if(active?.offsetWidth)active.scrollIntoView({block:"nearest"});
    else if(action==="pick")pageEl.querySelector(".v3-detail")?.scrollIntoView({block:"nearest"});
  }
  function deskStage(r){
    if(desk.clips)return ["",uiText("Cast","Casting"),uiText("ID","ID"),uiText("Number","Numéro"),uiText("Film link","Lien film")][r.rank];
    if(!r.eligible)return uiText("Files","Fichiers");
    if(!FI.splitter)return uiText("Local","Local");
    return ({done:uiText("Done","Terminé"),running:uiText("Cutting","Découpage"),prepared:uiText("Ready","Prêt")})[r.stage]||
      (r.ready?uiText("Review","Vérifier"):r.bucket==="active"?uiText("Metadata","Métadonnées"):uiText("Identify","Identifier"));
  }
  function deskList(){
    const rows=inboxRows(), clip=desk.clips;
    FI.page=Math.max(0,Math.min(FI.page,Math.ceil(rows.length/30)-1));
    const start=FI.page*30, list=rows.slice(start,start+30);
    const r=list.find(x=>x.id===desk.id)||list[0];
    if(!r)return `<p class="mv-muted">${uiText("No matches. Try another filter.","Aucun résultat. Essaie un autre filtre.")}</p>`;
    desk.id=r.id;
    const i=rows.indexOf(r), proof=desk.proof.get(r.id),hits=proof?.rows?.[r.id]||[];
    const step=r.complete?4:r.ready?(["running","prepared"].includes(r.stage)?3:2):r.bucket==="active"?1:0;
    const labels=[uiText("Identify","Identifier"),uiText("Metadata","Métadonnées"),uiText("Scenes","Scènes"),uiText("Split","Découper"),uiText("Finish","Terminer")];
    const cue=[uiText("Confirm the movie and edition","Confirmer le film et son édition"),uiText("Find the scene list","Retrouver les scènes"),uiText("Review scene boundaries","Vérifier les limites des scènes"),uiText("Review the split","Contrôler le découpage"),uiText("Files organized","Fichiers classés")];
    const cta=[uiText("Identify movie","Identifier le film"),uiText("Continue setup","Compléter la fiche"),uiText("Open timeline","Ouvrir la timeline"),r.stage==="running"?uiText("Track progress","Suivre la tâche"):uiText("Review split","Vérifier le découpage"),uiText("View result","Voir le résultat")];
    const photo=x=>`<img loading="lazy" alt="" src="/scene/${esc(x.id)}/screenshot">`;
    return `<div class="v3-panes ${desk.detail?"detail":""}">
      <div class="v3-left"><div class="v3-list">${list.map(x=>`<button data-v3="pick" data-id="${esc(x.id)}" aria-current="${x===r}">${photo(x)}<span><b>${esc(x.title)}</b><small>${esc([fmtTime(x.duration),x.studio].filter(Boolean).join(" · "))}</small></span><em>${deskStage(x)}</em></button>`).join("")}</div>
      ${rows.length>30?`<div class="mv-line"><button class="mv-btn" data-fi="prev" ${start?"":"disabled"}>‹</button>${start+1}–${start+list.length} / ${rows.length}<button class="mv-btn" data-fi="next" ${start+30<rows.length?"":"disabled"}>›</button></div>`:""}</div>
      <section class="v3-detail"><div class="v3-bar"><button class="mv-link v3-back" data-v3="back">← ${uiText("List","Liste")}</button><span class="mv-grow">${deskStage(r)} · ${i+1} / ${rows.length}</span><button class="mv-btn" aria-label="${uiText("Previous","Précédent")}" data-v3="backward" ${i?"":"disabled"}>←</button><button class="mv-btn" aria-label="${uiText("Next","Suivant")}" data-v3="forward" ${i+1<rows.length?"":"disabled"}>→</button></div>
      <div class="v3-hero">${photo(r)}<div><strong>${esc(r.title)}</strong><p>${esc([r.studio,r.date?.slice(0,4),fmtTime(r.duration)].filter(Boolean).join(" · "))}</p><a class="mv-link" href="/scenes/${esc(r.id)}">${uiText("View in Stash","Voir dans Stash")} ↗</a></div></div>
      ${clip?`<h3>${uiText("Which movie?","Quel film ?")}</h3><p>${esc(r.evidenceText())}</p>
      ${proof?`<p>${esc((proof.failed||[]).join(", "))}</p>${hits.map(h=>`<p><b>${esc(h.title)}</b> · ${esc([h.source,h.kind,h.studio].filter(Boolean).join(" · "))}</p>`).join("")||uiText("No fingerprint match","Aucune empreinte correspondante")}`:""}
      <p class="mv-muted">${uiText("A scene match does not prove the film edition.","Une scène reconnue ne confirme pas l’édition du film.")}</p>
      <div class="v3-bar"><input data-title-hint aria-label="${uiText("Possible movie title","Titre du film supposé")}" placeholder="${uiText("Possible movie title","Titre du film supposé")}" value="${esc(r.hint||r.number?.title||(r.link?r.title:""))}">
      <button class="mv-btn" data-v3="editions" data-id="${esc(r.id)}" ${r.hint||r.number||r.link?"":"disabled"}>${uiText("Compare editions","Comparer les éditions")}</button></div>
      <div data-edition-list>${r.editions?r.editions.map(e=>`<p><b>${esc(e.title||e.name||r.hint)}</b> · ${esc([e.src,e.studio?.name||e.studio,e.date,e.duration?fmtTime(e.duration):"",Number.isFinite(e.score)?Math.round(e.score*100)+"%":""].filter(Boolean).join(" · "))}</p>`).join("")||esc(r.notes.join(" · ")||uiText("No edition found","Aucune édition trouvée")):""}</div>
      <button class="mv-btn mv-pri" data-v3="proof" data-id="${esc(r.id)}">${uiText("Compare fingerprints","Comparer les empreintes")}</button> <button data-tab="find" class="mv-link">${uiText("By scene","Par scène")} →</button>`:
      !FI.splitter||!r.eligible?`<p>${esc(r.evidenceText())}</p><button class="mv-btn" data-tab="find">${uiText("Identify by scene","Identifier par scène")}</button>`:
      `<ol>${labels.map((l,n)=>`<li class="${n<=step?"lit":""}" ${n===step?'aria-current="step"':""}>${n<step?"✓ ":""}${l}</li>`).join("")}</ol>
      <h3>${cue[step]}</h3><p>${esc(r.evidenceText())}</p>
      <div class="v3-bar"><button class="mv-btn mv-pri" data-fi="${r.ready?"review":"prepare"}" data-id="${esc(r.id)}">${cta[step]} →</button>
      ${r.ready?`<button class="mv-link" data-fi="refresh" data-id="${esc(r.id)}">${uiText("Update metadata","Actualiser les métadonnées")}</button>`:""}</div>`}
      ${desk.quick?`<small>J / K · ${uiText("Navigate","Parcourir")} &nbsp; ↵ ${uiText("Open for confirmation","Ouvrir pour confirmer")} · Esc ${uiText("Exit","Quitter")}</small>`:""}</section></div>`;
  }
  function renderDesk(){
    const clips=desk.clips, loaded=clips?desk.items:FI.rows;
    if(desk.batch)return `<button class="mv-link" data-v3="batch">← ${uiText("Back to inbox","Retour à la file")}</button>`+renderFullFilms();
    return `<div class="mv-films v3"><fieldset ${FI.busy?"disabled":""}>
      <div class="v3-bar"><button class="mv-chip ${clips?"":"on"}" data-v3="films">${uiText("Full movies","Films complets")}</button>
      <button class="mv-chip ${clips?"on":""}" data-v3="clips">${uiText("Possible excerpts","Extraits à vérifier")}</button>
      <button class="mv-link" data-tab="find">${uiText("By scene","Par scène")}</button><button class="mv-link" data-tab="folder">${uiText("By folder","Par dossier")}</button>
      <span class="mv-grow"></span>${clips?"":`<button class="mv-link" data-v3="batch">${uiText("Batch & queue","Lots et tâches")}</button>`}</div>
      <div class="v3-bar"><div class="mv-grow mv-muted">${clips?uiText("Ungrouped single files with clues · all durations","Fichiers seuls sans groupe avec indices · toutes durées"):uiText("All indexed Stash videos · minimum duration","Toutes les vidéos indexées dans Stash · durée minimale")}</div>
      ${clips?"":`<label><input data-mi="minutes" type="number" min="1" max="1440" value="${FI.minutes}" aria-label="${uiText("Minimum minutes","Minimum en minutes")}"> min</label>`}
      <button class="mv-btn ${loaded?"":"mv-pri"}" ${clips?'data-v3="read"':'data-fi="scan"'}>${loaded?uiText("Refresh","Actualiser"):uiText("Scan library","Analyser la bibliothèque")}</button></div>
      <div role="status">${esc(FI.busy||(typeof FI.status==="function"?FI.status():FI.status))}</div>
      ${loaded?`<div class="v3-bar">${clips?`<button class="mv-chip ${desk.cast?"on":""}" aria-pressed="${!!desk.cast}" data-v3="cast">${desk.cast?"✓ ":""}${uiText("Include cast only","Inclure casting seul")} (${desk.items.filter(x=>x.rank===1).length})</button>`:filmTabs()}<span class="mv-grow"></span>
      <input type="search" data-mi="q" aria-label="${uiText("Filter","Filtrer")}" placeholder="${clips?uiText("Title, cast, studio","Titre, casting, studio"):uiText("Movie title","Titre du film")}" value="${esc(FI.q)}">
      <button class="mv-chip ${desk.quick?"on":""}" data-v3="quick" aria-pressed="${desk.quick}">${desk.quick?"✓ ":""}${uiText("Quick review","Validation rapide")}</button></div><div data-film-list>${deskList()}</div>`:
      `<div class="mv-start"><b>${clips?uiText("Find scenes without a group","Repérer les scènes sans groupe"):uiText("Start with your library","Commencer par la bibliothèque")}</b><p>${uiText("Read-only inventory. No changes to files or metadata.","Inventaire en lecture seule. Fichiers et métadonnées inchangés.")}</p></div>`}</fieldset></div>`;
  }
  function renderFullFilms(){
    const plan=FI.plan;
    return `<div class="mv-card mv-films">${analysisPanel()}<fieldset ${FI.busy?"disabled":""}><div class="mv-line mv-scan"><div class="mv-grow"><b>${uiText("Full movies", "Films complets")}</b><div class="mv-muted">${uiText("Find by duration without changing Stash.", "Repérage par durée sans modification de Stash.")}</div></div><label>${uiText("Minimum (min)", "Minimum (min)")} <input data-mi="minutes" type="number" min="1" max="1440" value="${FI.minutes}"></label>
      <button class="mv-btn mv-pri" data-fi="scan">${FI.rows?uiText("Refresh", "Actualiser"):uiText("Scan library", "Analyser la bibliothèque")}</button></div>
      <p class="mv-muted" role="status">${esc(FI.busy||(typeof FI.status==="function"?FI.status():FI.status))}</p>
      ${FI.rows?`<div class="mv-line" role="group" aria-label="${uiText("Movie status", "État des films")}">${filmTabs()}</div><div class="mv-line"><input data-mi="q" type="search" placeholder="${uiText("Movie title", "Titre du film")}" aria-label="${uiText("Movie title", "Titre du film")}" value="${esc(FI.q)}">
      <label><input type="checkbox" data-mi="pending" ${FI.pending?"checked":""}> ${uiText("Unorganized only", "Non organisés")}</label></div>
      <div class="mv-line mv-batch" ${FI.selected.size||FI.undo?"":"hidden"}>
      <input list="mv-film-tags" data-mi="tag" placeholder="${uiText("Existing Stash tag", "Étiquette Stash existante")}" aria-label="${uiText("Tag", "Étiquette")}" value="${esc(FI.tag)}">
      <datalist id="mv-film-tags">${FI.tags.map(t=>`<option value="${esc(t.name)}"></option>`).join("")}</datalist>
      <button class="mv-btn mv-pri" data-fi="preview">${uiText("Preview batch", "Prévisualiser le lot")}</button>
      ${FI.undo?`<button class="mv-btn" data-fi="undo">${uiText("Preview undo for the last batch", "Préparer l’annulation du dernier lot")}</button>`:""}</div>
      ${plan?`<section class="mv-card"><strong>${plan.remove?uiText("Removal", "Retrait"):uiText("Addition", "Ajout")} ${uiText("of “", "de «")} ${esc(plan.tag.name)} » · ${plan.rows.length} ${uiText("entries", "fiche(s)")}</strong>
      <p>${uiText("Other tags and the Organized flag are preserved.", "Les autres étiquettes et le statut Organisé sont conservés.")}</p><ol style="max-height:12rem;overflow:auto">${plan.rows.map(r=>`<li>${esc(r.title)}</li>`).join("")}</ol>
      <div class="mv-line"><button class="mv-btn" data-fi="cancel">${uiText("Cancel", "Annuler")}</button><button class="mv-btn mv-pri" data-fi="apply">${uiText("Confirm", "Confirmer")} ${plan.remove?uiText("removing", "le retrait"):uiText("adding", "l’ajout")} ${uiText("in Stash", "dans Stash")}</button></div></section>`:""}
      <div data-film-list>${filmTable()}</div>`:`<div class="mv-start">
        <b>${uiText("Find movies to process", "Repérer les films à traiter")}</b><p>${uiText("Choose a minimum duration to list candidates. A long scene may not be a movie.", "Choisis une durée minimale pour repérer les candidats. Une scène longue ne suffit pas à identifier un film.")}</p>
        <button class="mv-link" data-tab="folder">${uiText("Search a folder", "Chercher dans un dossier")}</button> · <button class="mv-link" data-tab="find">${uiText("Identify scenes", "Identifier des scènes")}</button></div>`}</fieldset></div>`;
  }
  function filmInput(t){
    if(FI.busy)return;
    if(t.hasAttribute("data-title-hint")){
      const r=inboxRows().find(x=>x.id===desk.id);
      if(r){r.hint=t.value;r.editions=null}
      pageEl.querySelector("[data-edition-list]")?.replaceChildren();
      pageEl.querySelector('[data-v3=editions]').disabled=!t.value.trim();
      return;
    }
    const field=t.dataset.mi;
    if(t.dataset.film){if(t.checked)FI.selected.add(t.dataset.film);else FI.selected.delete(t.dataset.film);}
    else if(field==="minutes"){FI.minutes=Math.min(1440,Math.max(1,Math.floor(+t.value||1)));FI.rows=null;FI.selected.clear();}
    else if(field==="pending"){FI.pending=t.checked;FI.page=0;}
    else if(field==="q"||field==="tag"){FI[field]=t.value;FI.page=0;}
    else return;
    const redraw=!!FI.plan;
    FI.plan=null;
    if(redraw){render();return}
    const dest=pageEl.querySelector("[data-film-list]");
    const batch=pageEl.querySelector(".mv-batch");if(batch)batch.hidden=!(FI.selected.size||FI.undo);
    if(dest)dest.innerHTML=desk.batch?filmTable():deskList();
  }
  async function filmRead(ids){
    const d=await gql(`query Selected($ids:[ID!]!){findScenes(ids:$ids,filter:{per_page:-1}){scenes{${FI_FIELDS}}}}`,{ids});
    return new Map(d.findScenes.scenes.map(s=>[s.id,fullRow(s,FI.reviews)]));
  }
  async function filmApply(plan){
    if(!plan||runActive()||S.busy)throw Error(uiText("Operation unavailable.", "Opération indisponible."));
    const {rows,tag,remove}=plan;
    const target=await gql("query Tag($id:ID!){findTag(id:$id){id name}}",{id:tag.id});
    if(target.findTag?.name!==tag.name)throw Error(uiText("Tag changed. Scan again.", "Étiquette modifiée. Relance le scan."));
    const done=[];
    for(let start=0;start<rows.length;start+=40){
      const chunk=rows.slice(start,start+40),ids=chunk.map(r=>r.id);
      const before=await filmRead(ids);
      if(chunk.some(r=>before.get(r.id)?.stamp!==r.stamp||before.get(r.id).tags.includes(tag.id)!==remove))throw Error(uiText("Entry changed. Scan again.", "Fiche modifiée. Relance le scan."));
      const changed=await gql("mutation FilmTags($i:BulkSceneUpdateInput!){bulkSceneUpdate(input:$i){id}}",{i:{ids,tag_ids:{mode:remove?"REMOVE":"ADD",ids:[tag.id]}}});
      const after=await filmRead(ids);
      for(const r of chunk){
        const a=after.get(r.id);
        if(!a||!changed.bulkSceneUpdate.some(x=>x.id===r.id)||a.tags.includes(tag.id)===remove||before.get(r.id).tags.some(t=>t!==tag.id&&!a.tags.includes(t)))throw Error(uiText("Check the result in Stash.", "Résultat à vérifier dans Stash."));
        done.push(a);
        const cached=FI.rows.find(x=>x.id===a.id);if(cached)Object.assign(cached,a);
      }
      FI.undo=remove?(rows.length>done.length?{tag,rows:rows.slice(done.length),remove:true}:null):{tag,rows:done.slice(),remove:true};
      FI.busy=done.length+" / "+rows.length+uiText(" verified", " vérifiés");render();
    }
    FI.selected.clear();FI.status=done.length+uiText(" updates verified.", " mise(s) à jour vérifiée(s).");
  }
  // A group position is not proof that a long file is a single scene.
  function splitSources(g) {
    const data=matches.get(String(g.id))?.data;
    const known=[...(data?.full||[]),...(data?.unplaced||[])];
    return (g.scenes||[]).filter(s=>s.files?.length===1 && (durOf(s)>=FULL_SEC ||
      data?.full?.some(f=>String(f.id)===String(s.id)) ||
      (g.scenes.length===1 && g.duration>0 && durOf(s)>=3600 && Math.abs(durOf(s)-g.duration)<=g.duration*.1)
    )).map(s=>({s,slot:s.groups?.find(x=>String(x.group.id)===String(g.id))?.scene_index,
      ticket:known.find(f=>String(f.id)===String(s.id))?.catalogTicket||""}));
  }
  function splitButton(g,file){
    return `<button type="button" class="mv-btn mv-pri" data-split-file="${esc(file.s.id)}" data-split-title="${esc(g.name||"")}" data-split-year="${esc(String(g.date||"").slice(0,4))}" data-split-studio="${esc(g.studio?.name||"")}" data-catalog-ticket="${esc(file.ticket)}" aria-label="${uiText("Split movie","Découper le film")} · #${esc(file.s.id)}">${uiText("Split movie","Découper le film")}</button>`;
  }
  function splitPanel(g,enabled,header=false){
    const files=splitSources(g);
    if(!enabled||!files.length)return "";
    return `<section class="mv-match mv-split-start"><b>Movie Splitter</b>
      ${files.map(file=>`<div class="mv-line"><a href="/scenes/${esc(file.s.id)}" target="_blank" rel="noopener">${uiText("Source file", "Fichier source")} #${esc(file.s.id)}</a> · ${fmtTime(Math.round(durOf(file.s)))}
        ${file.slot>0?`<span>${uiText("Group position", "Position dans le groupe")} ${esc(file.slot)} · ${uiText("Check whether this is the full movie.", "Vérifie s’il s’agit du film complet.")}</span>`:""}
        ${header&&files.length===1?"":`<span class="mv-grow"></span>${splitButton(g,file)}`}</div>`).join("")}
      <div class="mv-note">${uiText("Review the cuts before exporting. You can enter start times even without a TPDB scene list.", "Vérifie le découpage avant l’export. Tu peux saisir les débuts des scènes même sans liste TPDB.")}</div></section>`;
  }
  let openingSplit=false;
  async function openGroupSplit(button){
    if(openingSplit || FI.busy)return;
    const id=button.dataset.splitFile;
    const text=button.textContent;
    openingSplit=true;
    button.disabled=true;
    button.textContent=uiText("Opening…","Ouverture…");
    try{
      const result=await prepareFilm(id,true,button.dataset.catalogTicket,button.dataset);
      if(result==="identified")showToast(uiText("Movie identified. Reopen to continue.","Film identifié. Rouvre le découpage pour continuer."));
      else if(result)await filmReview(id);
    }catch(e){showToast(e.message,"error")}
    finally{openingSplit=false;button.disabled=false;button.textContent=text}
  }
  async function prepareFilm(id,resume=false,catalogTicket,group={}){
    const info=await serverOp("mediaIndexer",{action:"inspect",scene:id,...(catalogTicket?{request:JSON.stringify({catalogTicket})}:{})});
    if(resume&&info?.review)return true;
    if(!info?.titles?.length)throw Error(uiText("File inaccessible or multiple files attached.", "Fichier inaccessible ou plusieurs fichiers associés."));
    const box=document.createElement("dialog");
    box.style.cssText="width:min(95vw,860px);max-height:94vh;overflow:auto;background:#101c29;color:#eaf3fa;border:1px solid #476071;border-radius:12px;padding:20px";
    const clock=n=>[Math.floor(n/3600),Math.floor(n/60)%60,Math.floor(n)%60].map(x=>String(x).padStart(2,"0")).join(":");
    const clean=t=>t.replace(/\s*[-–·(]*\s*(?:film\s+)?complet(?:\s*\(.*)?$/i,"").trim();
    const diff=n=>(Math.round(Math.abs(n)*100)/100).toLocaleString(uiText("en-US","fr-FR"))+" s";
    const norm=t=>t.normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g,"");
    const call=(action,body)=>serverOp("mediaIndexer",{action,scene:id,request:JSON.stringify({identity:info.identity,...body})});
    box.innerHTML=`<style>
      .ms-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:7px;margin:10px 0}
      .ms-grid button{background:#192d3e;color:inherit;padding:10px;border:1px solid #405367;text-align:left;border-radius:7px}
      .ms-grid button[aria-pressed=true]{background:#153b3e;border-color:#51decc}
      .ms-grid small,.ms-track small{display:block;color:#b1ccdb;font-size:13px;margin-top:3px}
      .ms-track{display:flex;align-items:center;gap:12px;border-top:1px solid #31495d;padding:9px 0;flex-wrap:wrap}
      .ms-track input{accent-color:#36cbb9;transform:scale(1.2)}
      .ms-track select{max-width:100%;background:#213749;color:white;padding:6px}
      .ms-foot{position:sticky;bottom:-20px;background:#101c29;padding:12px 0;display:flex;justify-content:flex-end;gap:8px;align-items:center;flex-wrap:wrap}
      </style><h3>${uiText("1 · Identify movie", "1 · Identifier le film")}</h3>
      <p>${uiText("File ·", "Fichier ·")} ${clock(info.duration)} · ${esc(info.studio||uiText("Unknown studio", "Studio inconnu"))} ${esc(info.date||"")}</p>
      <style>
        .ms-search-row{display:flex;align-items:end;gap:10px;flex-wrap:wrap;margin:12px 0}
        .ms-search-row label{margin:0;flex:1 1 155px}
        .ms-search-row input{margin-top:5px;width:100%;min-width:0}
        .ms-search-row [hidden],.ms-foot [hidden]{display:none!important}
        .ms-search-modes{display:flex;gap:6px;flex-wrap:wrap}
        .ms-search-modes [aria-pressed=true]{border-color:#51decc;color:#80ece0;background:#153b3e}
      </style>
      <div class="ms-search-modes"><button class="mv-btn" data-fields aria-pressed="true">${uiText("By metadata", "Par métadonnées")}</button><button class="mv-btn" data-link aria-pressed="false">${uiText("URL or TPDB ID", "URL ou ID TPDB")}</button></div>
      <div class="ms-search-row">
        <label style="flex:2 1 200px">${uiText("Title", "Titre")}<input class="form-control" data-name maxlength="140" placeholder="${uiText("Movie title", "Titre du film")}"></label>
        <label style="flex:0 1 96px">${uiText("Year", "Année")}<input class="form-control" data-year inputmode="numeric" maxlength="4" placeholder="${uiText("YYYY", "AAAA")}"></label>
        <label>Studio<input class="form-control" data-studio maxlength="120" placeholder="${uiText("Optional", "Facultatif")}"></label>
        <label hidden style="flex:1 1 270px">${uiText("Movie URL, TPDB ID or slug", "URL du film, ID ou slug TPDB")}<input type="text" spellcheck="false" class="form-control" data-url placeholder="https://… · tpdb:123 · studio-film" maxlength="1500" autocomplete="off"></label>
        <button class="mv-btn mv-pri" data-search>${uiText("Search", "Rechercher")}</button>
      </div>
      <small hidden data-sites>TPDB · Adult DVD Marketplace · Adult Film Database · Adult Empire · Data18 · IAFD · IMDb</small>
      <div data-films class="ms-grid"></div><p data-info role="status"></p>
      <h4>${uiText("2 · Find scenes", "2 · Retrouver les scènes")}</h4>
      <div data-live role="status"></div><div data-tracks></div>
      <div data-summary style="color:#8ee4da;margin:10px 0"></div>
      <div data-notes style="color:#ffcb84"></div>
      <label style="display:block;margin-top:12px">${uiText("Timestamps to open in the player", "Repères à ouvrir dans le lecteur")}<select class="form-control" data-source></select></label>
      <p data-hint></p><textarea class="form-control" rows="5" data-cuts aria-label="${uiText("Scene start times", "Débuts des scènes")}"></textarea>
      <div class="ms-foot"><span role="alert" style="color:#ffbc72;flex:1"></span><button class="mv-btn" data-cancel>${uiText("Cancel", "Annuler")}</button><button class="mv-btn" data-confirm-film hidden title="${uiText("Save movie and resume splitting later", "Enregistrer le film et reprendre le découpage plus tard")}">${uiText("Confirm movie", "Confirmer le film")}</button><button class="mv-btn mv-pri" data-open>${uiText("Check in player", "Vérifier dans le lecteur")}</button></div>`;
    const find=s=>box.querySelector(s),name=find("[data-name]"),source=find("[data-source]"),cuts=find("[data-cuts]"),open=find("[data-open]"),tracks=find("[data-tracks]"),live=find("[data-live]"),films=find("[data-films]"),alert=find("[role=alert]");
    const year=find("[data-year]"),studio=find("[data-studio]"),url=find("[data-url]");
    let version=0,catalog=null,choices=[],pending=false,confirming=false,byURL=false,resolved=false;
    const review=info.review,saveFilm=find("[data-confirm-film]");
    let chosenFilm=null;
    let targets=[];
    const associations=()=>targets.filter((t,i)=>t>=0&&choices[i]!=null);
    if(review){
      box.querySelector("h3").textContent=uiText("Refresh metadata", "Actualiser les métadonnées");
      box.querySelector("h4").textContent=uiText("Match records to existing segments", "Associer les fiches aux segments existants");
      const note=document.createElement("p");note.style.color="#8ee4da";
      note.textContent=review.cuts.length+uiText(" segments · ", " segments · ")+review.cuts.filter(c=>c.checked).length+uiText(" validated. Times, saved titles, approvals and files will stay unchanged.", " validés. Les horaires, titres enregistrés, validations et fichiers restent inchangés.");
      tracks.before(note);
      open.textContent=uiText("Add metadata", "Ajouter les métadonnées");
    }
    const picked=()=>choices.flatMap((v,i)=>v==null?[]:[catalog.groups[i].options[v]]);
    function reset(){
      chosenFilm=null;saveFilm.hidden=true;tracks.replaceChildren();catalog=null;choices=[];alert.textContent=live.textContent=find("[data-notes]").textContent=find("[data-summary]").textContent="";
      source.replaceChildren();
      info.sets.forEach((s,i)=>{
        const label=s.source==="Chapitres intégrés"?uiText("Embedded chapters","Chapitres intégrés"):s.source;
        source.add(new Option(label+" · "+s.rows.length+" segments",i));
      });
      source.add(new Option(uiText("Enter manually", "Saisie manuelle"),"manual"));cuts.value="";update()
    }
    function update(){
      const items=picked(),total=items.reduce((sum,o)=>sum+(o.duration||0),0),gap=info.duration-total;
      const estimated=source.value==="estimate",manual=source.value==="manual",set=info.sets[source.value];
      const unresolved=catalog?.groups.some((g,i)=>g.options.length>1&&choices[i]===undefined);
      if(review){
        source.parentElement.style.display="none";find("[data-hint]").hidden=true;cuts.style.display="none";
        const slots=associations(),dup=new Set(slots).size!==slots.length;
        find("[data-summary]").textContent=dup?uiText("Each segment can only have one record.", "Un segment ne peut recevoir qu’une seule fiche."):catalog?uiText("Movie details + ", "Fiche du film + ")+slots.length+uiText(" segments to enrich out of ", " segment(s) à enrichir sur ")+review.cuts.length:"";
        open.disabled=pending||confirming||!catalog||dup||choices.some((v,i)=>v===undefined&&targets[i]>=0);
        return
      }
      if(catalog)find("[data-summary]").textContent=items.length+uiText(" selected scenes · ", " scènes retenues · ")+clock(total)+uiText(" of known durations · ", " de durées connues · ")+diff(gap)+(gap>=0?uiText(" unassigned", " non attribuées"):uiText(" over", " en trop"));
      cuts.hidden=!manual||pending;cuts.style.display=manual&&!pending?"block":"none";
      source.parentElement.hidden=pending;find("[data-hint]").hidden=pending;
      let hint=manual?uiText("One start per line (HH:MM:SS or seconds), optionally followed by a title.", "Un début par ligne (HH:MM:SS ou secondes), suivi du titre facultatif."):estimated?uiText("Estimated by adding durations from 00:00:00. Check transitions and bonus placement in the player.", "Horaires estimés par cumul depuis 00:00:00. Vérifie les transitions et la place des bonus dans le lecteur."):uiText("Local timestamps will be kept.", "Les repères locaux seront conservés.");
      if(set?.source==="Chapitres intégrés")hint=uiText("Chapter boundaries are starting points, not confirmed scenes. Review them in the player before export.", "Les chapitres ne correspondent pas forcément aux scènes. Vérifie les limites dans le lecteur avant l’export.");
      if(estimated&&items.some(o=>!o.duration))hint=uiText("Missing duration. Choose local timestamps or enter start times.", "Durée manquante. Choisis des repères locaux ou renseigne les débuts.");
      if(estimated&&gap< -1)hint=uiText("These durations exceed the file length. Check the edition or variants.", "Ces durées dépassent le fichier. Vérifie l’édition ou les variantes.");
      if(unresolved)hint=uiText("Select the variants to continue.", "Sélectionne les variantes avant de continuer.");
      find("[data-hint]").textContent=hint;
      open.disabled=pending||confirming||(byURL&&!resolved)||!!unresolved||!!(estimated&&(items.length<2||items.some(o=>!o.duration)||gap< -1))||!!(set&&items.length&&set.rows.length!==items.length);
      if(set&&items.length&&set.rows.length!==items.length)find("[data-hint]").textContent=uiText("The number of timestamps must match the selected scenes.", "Le nombre de repères doit correspondre aux scènes retenues.");
    }
    source.onchange=update;
    function list(){
      tracks.replaceChildren();
      catalog.groups.forEach((g,i)=>{
        const row=document.createElement("div"),check=document.createElement("input"),body=document.createElement("div");
        row.className="ms-track";body.style.flex="1 1 200px";row.append(check,body);
        const item=g.options[choices[i]??0];
        check.type="checkbox";check.checked=choices[i]!=null;check.disabled=choices[i]===undefined;
        check.setAttribute("aria-label",uiText("Keep ", "Retenir ")+item.title);
        check.onchange=()=>{choices[i]=check.checked?(g.options.length===1?0:undefined):null;list()};
        body.innerHTML=`<b>${esc(item.title)}</b><small>${esc(item.sources.join(" + "))} · ${esc(item.studio||"")} ${esc(item.date||"")} ${item.linked?uiText("· linked to movie", "· liée au film"):uiText("· candidate, check before linking","· candidate, à vérifier avant association")}</small><small>${esc(item.performers.join(", "))}</small>`;
        if(g.options.length>1){
          const select=document.createElement("select");select.setAttribute("aria-label",uiText("Variant ", "Variante ")+g.number);
          select.add(new Option(uiText("Choose variant", "Choisir la variante"),""));select.add(new Option(uiText("Ignore", "Ignorer"),"skip"));
          g.options.forEach((o,j)=>select.add(new Option((o.duration?clock(o.duration):uiText("Unknown duration", "Durée inconnue"))+" · "+o.performers.join(", ")+" · "+o.sources.join("/"),j)));
          select.value=choices[i]===undefined?"":choices[i]===null?"skip":String(choices[i]);
          select.onchange=()=>{choices[i]=select.value==="skip"?null:select.value===""?undefined:+select.value;list()};row.append(select)
        }else row.append(document.createTextNode(item.duration?clock(item.duration):uiText("Unknown duration", "Durée inconnue")));
        if(review){
          check.remove();
          const target=document.createElement("select");
          target.setAttribute("aria-label",uiText("Segment for ", "Segment pour ")+item.title);
          target.add(new Option(uiText("Do not link", "Ne pas associer"),-1));
          review.cuts.forEach((s,j)=>target.add(new Option((s.checked?"✓ ":"")+(j+1)+" · "+clock(s.start)+" – "+clock(s.end)+" · "+s.title,j)));
          target.value=String(targets[i]);target.disabled=choices[i]===null;
          target.onchange=()=>{targets[i]=Number(target.value);update()};
          row.append(target)
        }else for(const [delta,icon] of [[-1,"↑"],[1,"↓"]]){
          const j=i+delta,move=document.createElement("button");
          move.className="mv-btn";move.textContent=icon;move.disabled=j<0||j>=catalog.groups.length;
          move.title=delta<0?uiText("Move scene up", "Monter la scène"):uiText("Move scene down", "Descendre la scène");
          move.onclick=()=>{
            if(!catalog.groups[j])return;
            for(const arr of [catalog.groups,choices])[arr[i],arr[j]]=[arr[j],arr[i]];
            list()
          };row.append(move)
        }
        tracks.append(row)
      });update()
    }
    async function choose(film,b,loaded){
      const epoch=++version;pending=true;reset();
      for(const x of films.children)x.setAttribute("aria-pressed",x===b?"true":"false");
      chosenFilm=film;saveFilm.hidden=!!review;
      if(byURL)resolved=true;
      name.value=film.title;
      live.textContent=uiText("Searching TPDB and StashDB for scenes and durations…", "Recherche des scènes et durées sur TPDB et StashDB…");
      try{
        const result=loaded||await call("scenes",{ticket:film.ticket});
        if(epoch!==version)return;
        if(!result?.groups)throw Error();
        catalog=result;result.groups.forEach((g,i)=>g.original=i);choices=result.groups.map(g=>g.options.length!==1?undefined:(review||g.options[0].linked===true?0:null));
        if(review){
          targets=result.groups.map((g,i)=>{
            if(g.options.length!==1||g.options[0].linked!==true)return -1;
            const match=review.cuts.flatMap((s,j)=>g.options.some(o=>norm(o.title)===norm(s.title))?[j]:[]);
            if(match.length===1)return match[0];
            return result.groups.length===review.cuts.length&&!result.missing&&g.number===i+1?i:-1
          })
        }
        live.textContent=result.groups.length+uiText(" suggested scenes · ", " scènes proposées · ")+film.title;
        find("[data-notes]").textContent=result.notes.join(" · ");
        if(result.groups.some(g=>g.options.some(o=>o.linked!==true))){
          const guidance=review?uiText("Choose a segment only for verified matches.","Choisis un segment uniquement pour les correspondances vérifiées."):uiText("Check the scenes you recognize to preview their durations.","Coche les scènes que tu reconnais pour prévisualiser leurs durées.");
          live.textContent+=" · "+guidance;
        }
        if(result.groups.length){
          source.add(new Option(uiText("Published durations · check estimates", "Durées publiées · estimation à vérifier"),"estimate"),0);
          const match=info.sets.findIndex(s=>s.rows.length===result.groups.length);
          source.value=match>=0?String(match):"estimate";
          if(!review&&result.missing)find("[data-notes]").textContent+=uiText(" · Partial list. Missing durations may shift all subsequent scenes.", " · Liste partielle. Le cumul peut décaler les scènes après chaque manque.");
        }
        list()
      }catch{if(epoch===version)live.textContent=uiText("Scene search unavailable. Retry or use local timestamps.", "Recherche des scènes indisponible. Réessaie ou utilise les repères locaux.")}
      finally{if(epoch===version){pending=false;update()}}
    }
    function matchDetails(f){
      const labels={
        title:uiText("Exact title","Titre exact"),alias:uiText("Alternate title","Titre alternatif"),
        similar_title:uiText("Similar title","Titre proche"),year:uiText("Year","Année"),
        studio:uiText("Studio","Studio"),duration:uiText("Duration","Durée"),
        near_duration:uiText("Similar duration","Durée proche"),cast:uiText("Shared cast","Interprètes en commun"),
        cast_id:uiText("Performer ID","ID d’interprète"),
        different_title:uiText("Different title","Titre différent"),sequel:uiText("Possible sequel","Suite possible"),
        different_year:uiText("Different year","Année différente"),different_studio:uiText("Different studio","Studio différent"),
        different_duration:uiText("Different duration","Durée différente"),partial:uiText("Possible partial movie","Film potentiellement incomplet"),
        different_cast:uiText("Different cast","Distribution différente"),title_only:uiText("Title only","Titre seul")
      };
      const explain=codes=>Array.isArray(codes)?codes.map(k=>Object.hasOwn(labels,k)?labels[k]:"").filter(Boolean).join(" · "):"";
      const reasons=explain(f.reasons),warnings=explain(f.warnings);
      return (Number.isFinite(f.score)?`<small><strong>${uiText("Match score","Score de correspondance")} ${Math.round(f.score)}/100</strong></small>`:"")
        +(reasons?`<small>${esc(reasons)}</small>`:"")
        +(warnings?`<small style="color:#ffcb84">${uiText("Check","À vérifier")} · ${esc(warnings)}</small>`:"")
    }
    async function search(){
      const text=clean(name.value),epoch=++version;
      resolved=false;
      pending=true;films.replaceChildren();reset();
      const infoBox=find("[data-info]");infoBox.textContent=byURL?uiText("Reading movie details…", "Lecture de la fiche du film…"):uiText("Searching TPDB for the full movie…", "Recherche du film complet sur TPDB…");
      try{
        if(byURL&&!url.value.trim()){infoBox.textContent=uiText("Enter a movie URL, TPDB ID or slug.", "Saisis une URL de film, un ID ou un slug TPDB.");return}
        if(!byURL&&year.value&&!/^(18|19|20)\d{2}$/.test(year.value)){infoBox.textContent=uiText("Check the four-digit year.", "Vérifie l’année sur quatre chiffres.");return}
        const result=await call("movies",byURL?{url:url.value.trim()}:{text,year:year.value.trim(),studio:studio.value.trim()});
        if(epoch!==version)return;
        if(!result?.films)throw Error();
        const direct=byURL&&result.films.length===1;
        const prompt=direct?uiText("Movie identified.","Film identifié."):result.films.length?
          uiText("Choose an edition to find its scenes.","Choisis une édition pour retrouver ses scènes."):
          uiText("No movie found. Check the title or link.","Aucun film trouvé. Vérifie le titre ou le lien.");
        infoBox.textContent=[result.warning,prompt].filter(Boolean).join(" · ");
        result.films.forEach(f=>{
          const b=document.createElement("button");b.type="button";b.onclick=()=>choose(f,b);
          b.innerHTML=`<b>${esc(f.title)}</b><small>${esc([f.source,f.studio,f.date].filter(Boolean).join(" · "))}</small><small>${f.duration?clock(f.duration)+uiText(" · difference ", " · écart ")+diff(f.duration-info.duration):uiText("Duration unavailable", "Durée non renseignée")}</small>${matchDetails(f)}`;films.append(b)
        });
        if(direct)await choose(result.films[0],films.children[0])
      }catch{if(epoch===version)infoBox.textContent=uiText("Search unavailable. Correct the title or use local timestamps.", "Recherche indisponible. Corrige le titre ou utilise les repères locaux.")}
      finally{if(epoch===version){pending=false;update()}}
    }
    name.value=clean(review?.film||group.splitTitle||info.titles[0].title);
    year.value=group.splitYear||(info.date||"").slice(0,4);studio.value=group.splitStudio||info.studio||"";
    const invalidate=()=>{version++;pending=false;resolved=false;films.replaceChildren();find("[data-info]").textContent=byURL?uiText("Enter a movie URL, TPDB ID or slug.", "Saisis une URL de film, un ID ou un slug TPDB."):uiText("Search again with these criteria.", "Relance la recherche avec ces critères.");reset()};
    function mode(link){
      if(byURL===link)return;
      byURL=link;
      for(const field of [name,year,studio])field.parentElement.hidden=link;
      url.parentElement.hidden=find("[data-sites]").hidden=!link;
      find("[data-fields]").setAttribute("aria-pressed",String(!link));
      find("[data-link]").setAttribute("aria-pressed",String(link));
      invalidate();(link?url:name).focus()
    }
    find("[data-fields]").onclick=()=>mode(false);find("[data-link]").onclick=()=>mode(true);
    for(const field of [name,year,studio,url]){
      field.oninput=invalidate;
      field.onkeydown=e=>{if(e.key==="Enter")search()}
    }
    find("[data-search]").onclick=search;
    document.body.append(box);box.showModal();
    reset();
    if(info.linkedCatalog){
      const {film, catalog:linked}=info.linkedCatalog;
      const b=document.createElement("button");
      b.className="mv-btn";b.textContent=[film.title,film.studio,film.date,"TPDB"].filter(Boolean).join(" · ");
      b.onclick=()=>choose(film,b,linked);films.append(b);
      find("[data-info]").textContent=uiText("From the linked TPDB edition. Check the order and times before saving.","Édition TPDB du groupe. Vérifie l’ordre et les horaires avant de valider.");
      choose(film,b,linked)
    }else if(info.confirmed){
      const f=info.confirmed,b=document.createElement("button");
      b.className="mv-btn";b.textContent=[f.title,f.studio,f.date,f.source].filter(Boolean).join(" · ");
      b.onclick=()=>choose(f,b);films.append(b);
      find("[data-info]").textContent=uiText("Movie confirmed · Resume splitting or search for another edition.", "Film confirmé · Reprends le découpage ou recherche une autre édition.");
      choose(f,b)
    }else if(info.titles[0].source!=="Fichier"&&name.value.length>=2)search();
    else find("[data-info]").textContent=uiText("Confirm the public title before searching.", "Confirme le titre public avant la recherche.");
    return new Promise(resolve=>{
      box.onclose=()=>{version++;box.remove();resolve(false)};find("[data-cancel]").onclick=()=>box.close();
      box.oncancel=e=>{if(confirming)e.preventDefault()};
      saveFilm.onclick=async()=>{
        if(confirming||!chosenFilm||review)return;
        const film=chosenFilm;
        confirming=true;version++;pending=false;
        box.querySelectorAll("input,button,select,textarea").forEach(x=>x.disabled=true);
        try{
          const result=await call("identify",{ticket:film.ticket,confirm:true});
          if(!result?.identified)throw Error(uiText("Unable to confirm. Search again.", "Confirmation impossible. Relance la recherche."));
          box.onclose=null;box.close();box.remove();resolve("identified")
        }catch(e){
          confirming=false;alert.textContent=e.message;
          box.querySelectorAll("input,button,select,textarea").forEach(x=>x.disabled=false);update()
        }
      };
      open.onclick=async()=>{
        try{
          if(review){
            if(!catalog||open.disabled)return;
            const slots=associations();
            if(!window.confirm(uiText("Add metadata from “ ", "Ajouter les métadonnées de « ")+name.value+uiText(" ” and enrich ", " » et enrichir ")+slots.length+uiText(" segments? Other segments will stay unchanged. Nothing will be sent to Stash.", " segment(s) ? Les autres segments restent inchangés. Aucun envoi vers Stash.")))return;
            confirming=true;box.querySelectorAll("input,button,select,textarea").forEach(x=>x.disabled=true);
            alert.textContent=uiText("Saving split and adding metadata…", "Sauvegarde du découpage et ajout des métadonnées…");
            const result=await call("refresh",{ticket:catalog.ticket,version:review.version,targets:slots,choices:choices.map((v,i)=>targets[i]>=0?v:null)});
            if(!result?.ready)throw Error(result?.error||uiText("Refresh failed. Reopen search.", "Actualisation impossible. Rouvre la recherche."));
            box.onclose=null;box.close();box.remove();resolve(true);return
          }
          const selected=picked(),estimated=source.value==="estimate";
          let start=0;
          const rows=estimated?selected.map(o=>{
            const row={start,end:Math.min(info.duration,start+o.duration),title:o.title};start=row.end;return row
          }):info.sets[source.value]?.rows||cuts.value.trim().split(/\n/).map(line=>{
            const m=line.trim().match(/^((?:\d+:){0,2}\d+(?:[.,]\d+)?)(?:\s+(.+))?$/);
            if(!m)throw Error(uiText("Check timestamps.", "Vérifie les horaires."));
            const parts=m[1].replace(",",".").split(":").map(Number);
            if(parts.slice(1).some(n=>n>=60))throw Error(uiText("Invalid minutes or seconds.", "Minutes ou secondes invalides."));
            return {start:parts.reduce((a,b)=>a*60+b,0),title:m[2]||""}
          });
          if(source.value==="manual")rows.forEach((r,i)=>r.end=rows[i+1]?.start??info.duration);
          if(!name.value.trim()||name.value.trim().length>180||rows.length<2||rows.length>150||rows.some(r=>r.end-r.start<.04||r.end>info.duration))throw Error(uiText("Check title and boundaries.", "Vérifie le titre et les bornes."));
          if(selected.length&&rows.length!==selected.length)throw Error(uiText("The number of timestamps must match the selected scenes.", "Le nombre de repères doit correspondre aux scènes retenues."));
          if(estimated&&(catalog.missing||info.duration-start>60)&&!window.confirm(uiText("Incomplete series or duration mismatch. Open these estimates for review? No files will be split.", "Série incomplète ou durée différente. Ouvrir ces estimations pour vérification manuelle ? Aucun fichier ne sera découpé.")))return;
          confirming=true;box.querySelectorAll("input,button,select,textarea").forEach(x=>x.disabled=true);
          alert.textContent=uiText("Matching tags and performers…", "Rapprochement des tags et interprètes…");
          const result=await call("prepare",{title:name.value,rows,estimated,filmTicket:chosenFilm?.ticket,...(selected.length?{ticket:catalog.ticket,choices,order:catalog.groups.map(g=>g.original)}:{})});
          if(!result?.ready)throw Error(uiText("Review unavailable. Scan again.", "Revue indisponible. Relance l’analyse."));
          box.onclose=null;box.close();box.remove();resolve(true)
        }catch(e){alert.textContent=e.message;confirming=false;box.querySelectorAll("input,button,select,textarea").forEach(x=>x.disabled=false);update()}
      }
    })
  }

  async function filmReview(id){
    const result=await serverOp("mediaIndexer",{action:"open",scene:id});
    if(!result?.html)throw Error(uiText("Review unavailable. Refresh the library.", "Revue indisponible. Actualisez la bibliothèque."));
    const dialog=document.createElement("dialog"),frame=document.createElement("iframe"),close=document.createElement("button");
    dialog.style.cssText="width:98vw;height:96vh;max-width:98vw;max-height:96vh;background:#101c29;border:1px solid #476071;border-radius:12px;padding:6px;color:white";
    close.textContent=uiText("Back to movies", "Retour aux films");close.className="btn btn-secondary btn-sm";
    frame.title=uiText("Movie Splitter review", "Découpage Movie Splitter");frame.style.cssText="width:100%;height:calc(100% - 38px);border:none;display:block";
    dialog.append(close,frame);document.body.append(dialog);
    let running=false;
    dialog.addEventListener("cancel",e=>{e.preventDefault();close.click()});
    close.onclick=()=>{
      if(running)return;
      if(frame.contentWindow?.reviewDirty?.()&&!window.confirm(uiText("Leave without saving the draft?", "Quitter sans enregistrer le brouillon ?")))return;
      dialog.close();dialog.remove();
      if(FI.rows){
        const previous=FI.rows;
        (async()=>{
          const status=await serverOp("mediaIndexer",{action:"index"});
          if(previous!==FI.rows||!status?.reviews)return;
          FI.reviews=status.reviews;
          const row=(await filmRead([id])).get(id);
          if(previous!==FI.rows||!row)return;
          FI.rows=previous.map(r=>r.id===id?row:r);FI.plan=null;
          reconcileFilms();
          render()
        })().catch(()=>{FI.status=uiText("Refresh failed. Scan again.", "Actualisation impossible. Relance l’analyse.");render()})
      }
    };
    frame.mediaRequest=async request=>{
      if(running)throw Error(uiText("Operation in progress", "Opération en cours"));
      running=true;close.disabled=true;
      try{
        return await serverOp("mediaIndexer",{action:"request",scene:id,request:JSON.stringify(request)});
      }finally{running=false;close.disabled=false}
    };
    dialog.showModal();
    frame.srcdoc=result.html;
  }
  async function filmAction(d){
    if(FI.busy)return;
    const action=d.fi;
    if(["queueResume","queuePause","queueStatus"].includes(action)){
      try{
        const info=await serverOp("mediaIndexer",{action});
        if(info?.queue)FI.queue=info.queue;
        else FI.status=uiText("Queue unavailable","File indisponible");
      }catch{FI.status=uiText("Queue unavailable","File indisponible")}
      render();return
    }
    if(action==="scan"){
      const input=pageEl.querySelector('[data-mi="minutes"]');
      if(!input?.value||!input.reportValidity())return;
      FI.minutes=Number(input.value);
    }
    FI.status="";
    const plan=FI.plan;
    FI.plan=null;
    try{
      if(action==="scan"){desk.detail=false;FI.busy=uiText("Reading movies…", "Lecture des films…");render();await filmScan()}
      if(action==="view"&&FI.view!==d.view){desk.detail=false;desk.id=null;FI.view=d.view;FI.page=0;FI.selected.clear()}
      if(action==="all")for(const r of filmFiltered())if(r.eligible)FI.selected.add(r.id);
      if(action==="none")FI.selected.clear();
      if(action==="prev")FI.page=Math.max(0,FI.page-1);
      if(action==="next")FI.page++;
      if(action==="prepare"||action==="refresh"){
        FI.busy=uiText("Reading metadata and chapters…", "Lecture des métadonnées et des chapitres…");render();
        const outcome=await prepareFilm(d.id);
        if(outcome){
          const row=FI.rows.find(r=>r.id===d.id);
          if(action==="prepare"){
            row.ready=outcome!=="identified";row.bucket="active";row.stage="review";
            row.evidenceText=()=>row.ready?uiText("Check split", "Découpage à vérifier"):uiText("Metadata needed", "Métadonnées à compléter");
            FI.reviews[d.id]=row.ready?true:{identifiedOnly:true};
            FI.selected.delete(d.id);reconcileFilms();
            FI.status=uiText("Movie confirmed · Find it in “In progress”.", "Film confirmé · Retrouve-le dans « En cours ».")
          }
          if(outcome!=="identified")await filmReview(d.id);
          if(!desk.batch&&action==="prepare"){
            if(desk.quick)deskActionAfterConfirm(d.id);
            else if(FI.view==="new"){FI.view="active";desk.id=d.id;FI.page=Math.floor(Math.max(0,filmFiltered().indexOf(row))/30)}
          }
        }
      }
      if(action==="review"){FI.busy=uiText("Opening split review…", "Ouverture du découpage…");render();await filmReview(d.id)}
      if(action==="preview"){
        const hits=filmTarget();
        if(hits.length!==1)throw Error(uiText("Select an existing, unambiguous tag.", "Choisis une étiquette existante et non ambiguë."));
        const tag=hits[0],rows=FI.rows.filter(r=>r.eligible&&FI.selected.has(r.id)&&!r.tags.includes(tag.id));
        if(!rows.length)throw Error(uiText("Nothing to add. Check selection.", "Aucun ajout nécessaire. Vérifie la sélection."));
        FI.plan={tag,rows,remove:false};
      }
      if(action==="undo")FI.plan=FI.undo;
      if(action==="apply"){FI.busy=uiText("Checking entries…", "Contrôle des fiches…");render();await filmApply(plan)}
    }catch(e){FI.status=(action==="apply"?uiText("Batch interrupted. Review changes already made. ", "Lot interrompu. Vérifie les changements déjà effectués. "):"")+e.message}
    finally{FI.busy="";render()}
  }

  function renderNow() {
    let body;
    // 1.8.0: the page is there once your movies are in (S.groups); Find waits for its finder reads on its own
    const in1 = !!S.groups;
    if (S.tab === "full") body = renderDesk();
    else if (S.err) body = `<div class="mv-card mv-err">${uiText("Movies could not read your library:", "Lecture de la bibliothèque impossible :")} ${esc(S.err)} <button class="mv-link" data-act="retry">${uiText("Try again", "Réessayer")}</button></div>`;
    else if (S.tab === "movies" && S.focusId) body = renderFocus();
    else if (!in1) body = loadingHtml(S.reading || uiText("Reading your movies…", "Lecture des films…"));
    else body = ({ audit: renderAudit, find: renderFind, folder: renderFolder, movies: renderMovies, chapters: renderChapters, history: renderHistory, sources: renderSources }[S.tab] || renderFind)();
    // 1.8.0 (audit 2026-11-10): the tab strip is a tablist, each tab says whether it is the one shown
    // 1.9.1: --mv-navb, Stash's navbar at the bottom on phones: the sticky apply bar sits above it (it was hidden behind it)
    pageEl.innerHTML = `<div class="mv" lang="${uiLanguage}" data-tab="${S.tab}" style="--mv-navb:${navBottom()}px">
      <div class="mv-head"><span class="mv-title" role="heading" aria-level="1">${ic("film")}Movies Toolkit</span>
        <a class="mv-link" href="/groups" data-go="/groups">${uiText("Movies ↗", "Films ↗")}</a><span class="mv-grow"></span>
        ${in1 && !["full","audit"].includes(S.tab) ? `<span class="mv-read">${S.refreshing ? `<span data-a="reading">${esc(S.reading)}</span>`
          : `<button class="mv-link" data-act="refresh" ${S.busy || runActive() ? "disabled" : ""} title="${uiText("Reload scenes and groups", "Relire les scènes et groupes")}">${ic("refresh")} ${uiText("Refresh", "Actualiser")}</button>`}</span>` : ""}
        <select class="mv-language" data-movies-language aria-label="${uiText("Language","Langue")}"><option value="en" ${uiLanguage==="en"?"selected":""}>English</option><option value="fr" ${uiLanguage==="fr"?"selected":""}>Français</option></select>
        <button class="mv-btn mv-sm" data-tab="sources" aria-label="${uiText("Settings","Réglages")}">${ic("cog")} ${uiText("Settings", "Réglages")}</button>
        <div class="mv-tabs" role="tablist">${TABS().map(([k,l,i])=>{const on=parentTab(S.tab)===k;return `<button class="mv-tab${on?" on":""}" role="tab" aria-selected="${on}" style="--tc:var(--bl)" data-tab="${k}">${ic(i)}${l}</button>`}).join("")}</div></div>
      ${firstRun()}${sectionTabs()}
      ${["find","folder"].includes(S.tab)?`<div class="mv-line mv-switch"><button class="mv-chip ${S.tab==="find"?"on":""}" data-tab="find">${uiText("By scene", "Par scène")}</button><button class="mv-chip ${S.tab==="folder"?"on":""}" data-tab="folder">${uiText("By folder", "Par dossier")}</button><span class="mv-grow"></span>${in1?setupCard():""}</div>`:""}
      ${in1 && oldServer() ? `<div class="mv-card mv-warnc"><div class="mv-ch">${ic("refresh")}<b>${uiText("Update the server part", "Mettre à jour le serveur")}</b></div><div class="mv-note">${esc(oldServer())}</div></div>` : ""}
      ${S.tab === "find" && S.cands && !S.focusId ? "" : `<div data-a="run">${runCard()}</div>`}
      ${S.busy ? `<div class="mv-card mv-busy" data-a="busy">${esc(S.busy)}</div>` : ""}
      ${S.msg ? `<div class="mv-card mv-msg">${esc(S.msg)} <button class="mv-x" data-act="dismissmsg" aria-label="${uiText("Dismiss", "Fermer")}">${ic("x")}</button></div>` : ""}
      ${body}
      ${S.sheet ? sheetHtml() : ""}</div>`;
    tabsInView();
    if (S.tab === "audit") filterAudit();
    if (S.tab === "sources" && !settingsShown) SETTINGS.forget();
    settingsShown = S.tab === "sources";
    if (settingsShown) SETTINGS.mount(pageEl.querySelector("[data-sxs-host]"));
  }
  // 1.9.1 (THEME, phones): the tab row scrolls sideways; each render starts it
  // at the left, so the picked tab is scrolled back into view and the side
  // with more tabs fades (data-fade "l", "r" or "lr")
  function tabsInView() {
    try {
      const t = pageEl.querySelector(".mv-tabs");
      if (!t || !(t.scrollWidth > t.clientWidth + 1)) return;
      const on = t.querySelector(".mv-tab.on");
      if (on) t.scrollLeft += on.getBoundingClientRect().left - t.getBoundingClientRect().left - (t.clientWidth - on.offsetWidth) / 2;
      const fade = () => { t.dataset.fade = (t.scrollLeft > 2 ? "l" : "") + (t.scrollLeft + t.clientWidth < t.scrollWidth - 2 ? "r" : ""); };
      fade();
      t.addEventListener("scroll", fade, { passive: true });
    } catch (_) {}
  }
  // Stash puts its navbar at the bottom on phones (Scenes Toolkit's navBottom)
  function navBottom() {
    const n = document.querySelector(".top-nav");
    if (!n) return 0;
    const r = n.getBoundingClientRect();
    return r.height && r.top > window.innerHeight / 2 ? Math.max(0, Math.round(window.innerHeight - r.top)) : 0;
  }
  function busyLine() { const el = pageEl && pageEl.querySelector('[data-a="busy"]'); if (el) el.textContent = S.busy; else render(); }
  const runActive = () => !!(S.run && !S.run.finishedAt);

  // ── First visit: where details come from ────────────────────────────────
  // Plain words for someone who has never heard of a group scraper (user,
  // 0.3.0: "it's not just for me, people need better UX").
  function sources() {
    const st = S.setup || { scrapers: [] };
    const has = (u) => !!scraperFor(u);
    return [
      { k: "server", ok: !!(S.server && S.server.ok), name: uiText("Server part", "Serveur"), what: uiText("Looks movies up and saves them.", "Recherche et enregistre les films."),
        fix: S.server && S.server.err ? `${uiText("Not answering:", "Aucune réponse :")} ${S.server.err}. It needs Python 3 on the Stash server.` : uiText("Checking…", "Contrôle…"), core: true },
      { k: "ade", ok: aeReady(), name: "Adult Empire", what: uiText("Covers, details and scene times.", "Jaquettes, fiches et horaires des scènes."),
        fix: "Settings > Metadata Providers > Available Scrapers. Install “AdultEmpire”.", go: "/settings?tab=metadata-providers" },
      { k: "tpdb", ok: !!st.tpdbKey, name: "ThePornDB", what: uiText("Scene lists and scene details.", "Liste et détails des scènes."),
        fix: uiText("Get a free API key at theporndb.net. Paste it at the top of the Settings tab.", "Obtiens une clé gratuite sur theporndb.net et colle-la en haut des réglages."), go: "/settings?tab=metadata-providers" },
      { k: "iafd", ok: has("https://www.iafd.com/title.rme/id=x"), name: "IAFD", what: uiText("Reads IAFD links on your scenes.", "Lit les liens IAFD de tes scènes."),
        fix: uiText("Install the “IAFD” scraper. It needs Python packages.", "Installe le scraper « IAFD » et ses dépendances Python."), go: "/settings?tab=metadata-providers", optional: true },
      { k: "data18", ok: has("https://www.data18.com/movies/1"), name: "data18", what: uiText("Reads data18 links on your scenes.", "Lit les liens data18 de tes scènes."),
        fix: uiText("Install the “data18” scraper.", "Installe le scraper « data18 »."), go: "/settings?tab=metadata-providers", optional: true },
      { k: "adm", ok: true, name: "Adult DVD Marketplace", what: uiText("Built-in DVD search. Confirm the edition before applying.", "Recherche DVD intégrée. Confirme l’édition avant application."), optional: true },
      { k: "stashdb", ok: !!S.setup?.stashdb, name: "StashDB", what: uiText("Uses scene titles and linked DVD pages when movie matching is uncertain.", "Utilise les titres des scènes et les pages DVD liées en cas de doute."),
        fix: uiText("Configure the StashDB stash-box endpoint.", "Configure le serveur Stash-box de StashDB."), go: "/settings?tab=metadata-providers", optional: true },
      { k: "afdb", ok: has("https://www.adultfilmdatabase.com/video/1/"), name: "Adult Film Database", what: uiText("Reads /video/ links via the group scraper.", "Lit les liens /video/ via le scraper de groupes."),
        fix: uiText("Install AdultFilmDatabase.", "Installe AdultFilmDatabase."), go: "/settings?tab=metadata-providers", optional: true },
    ];
  }
  function setupCard() {
    const list = sources();
    const ready = list.filter((x) => x.ok).length;
    const broken = list.some((x) => x.core && !x.ok && S.server && S.server.checked);
    const enough = !broken && list.some((x) => ["adm", "ade", "tpdb"].includes(x.k) && x.ok);
    const open = S.setupOpen ?? !enough;
    if (!open) return `<button class="mv-link" data-act="setup">Sources · ${ready}/${list.length} ${uiText("available ▾", "disponibles ▾")}</button>`;
    return `<div class="mv-card mv-setup"><div class="mv-ch"><b role="heading" aria-level="2">Sources</b><span class="mv-muted">${ready}/${list.length} ${uiText("available","disponibles")}</span><span class="mv-grow"></span>
        ${enough ? `<button class="mv-btn mv-sm" data-act="setupdone">${ic("check")} ${uiText("Collapse", "Réduire")}</button>` : ""}</div>
      <div class="mv-intro">${enough ? uiText("Sources configured.", "Sources configurées.") : uiText("Check the sources below.", "Vérifie les sources ci-dessous.")}</div>
      <div class="mv-srcs">${list.map((x) => `<div class="mv-src1${x.ok ? " ok" : ""}"><div class="mv-ch"><span class="mv-dot"></span><b>${esc(x.name)}</b>
          <span class="mv-muted">${x.ok ? uiText("Ready", "Prêt") : x.optional ? uiText("Optional", "Facultatif") : uiText("Setup required", "À configurer")}</span></div>
        <div class="mv-muted">${esc(x.what)}</div>${x.ok ? "" : `<div class="mv-note">${esc(x.fix)}</div>${x.go ? `<a class="mv-link" href="${x.go}" data-go="${x.go}">${uiText("Settings", "Réglages")}</a>` : ""}`}</div>`).join("")}</div>
      ${list.every((x) => x.ok) ? "" : `<div class="mv-note">${uiText("Refresh after changes.", "Actualise après modification.")}</div>`}</div>`;
  }
  // ── The Sources tab (1.8.0, audit 2026-11-10: every other toolkit has one) ──
  // What the plugin looks movies up with, read-only: the server part (its
  // version and state), ThePornDB (whether a key is set and where it comes
  // from, never the key itself) and the movie scrapers Stash has, from the
  // listScrapers answer the page reads anyway. Nothing is set here.
  const SCRAPER_SITES = [["Adult Empire", "https://www.adultempire.com/1/x.html"], ["Adult Empire", "https://www.adultdvdempire.com/1/x.html"],
    ["IAFD", "https://www.iafd.com/title.rme/id=x"], ["data18", "https://www.data18.com/movies/1"]];
  const scraperSites = (s) => [...new Set(SCRAPER_SITES.filter(([, url]) => (s.urls || []).some((u) => url.toLowerCase().includes(String(u).toLowerCase()))).map(([name]) => name))];
  const TPDB_FROM = { stash: uiText("Its key comes from your ThePornDB stash-box endpoint.", "La clé provient de la connexion Stash-box ThePornDB."), plugin: uiText("Its key is the one saved at the top of this tab.", "La clé est enregistrée en haut de cet onglet."),
    scenetoolkit: uiText("Its key is Scenes Toolkit's: this plugin has none of its own.", "La clé provient de Scenes Toolkit. Ce plugin ne possède pas de clé propre.") };
  function sourceItems() {
    const st = S.setup || { scrapers: [] }, sv = S.server, old = oldServer();
    return sources().map((x) => {
      if (x.k === "server") {
        const ver = sv && sv.ok && sv.version ? ` Version ${sv.version}.` : "";
        return { ...x, ok: x.ok && !old, what: `${x.what}${ver}`, state: x.ok && !old ? uiText("Ready", "Prêt") : old ? uiText("Older than this page", "Plus ancien que cette page") : sv && sv.checked ? uiText("Not answering", "Sans réponse") : uiText("Checking…", "Contrôle…"),
          fix: old || x.fix, go: "" };
      }
      if (x.k === "tpdb") return { ...x, what: x.ok ? `${x.what} ${TPDB_FROM[st.tpdbFrom] || ""}` : x.what, state: x.ok ? uiText("Key set", "Clé configurée") : uiText("No key", "Clé absente") };
      return { ...x, state: x.ok ? uiText("Ready", "Prêt") : x.optional ? uiText("Optional", "Facultatif") : uiText("Not set up", "Non configuré") };
    });
  }
  // 1.9.4 (plan 2026-12-05): the tab is Settings: the .yml's settings (SETTINGS) first, then the default options
  // that were in the Settings card the header's button opened (that button and card are gone), then the sources.
  function renderSources() {
    const items = sourceItems(), scr = (S.setup && S.setup.scrapers) || [];
    return `<div class="mv-card mv-line"><label>${uiText("Movies Toolkit shortcut in this browser", "Accès à Movies Toolkit dans ce navigateur")} <select data-nav-place>${[["menu",uiText("Main menu", "Menu principal")],["bar",uiText("Top bar", "Barre supérieure")],["off",uiText("Hidden", "Masqué")]].map(([v,t])=>'<option value="'+v+'" '+(filmPlace()===v?'selected':'')+'>'+t+'</option>').join("")}</select></label></div><div data-sxs-host>${SETTINGS.html()}</div>
      ${defaultsCard()}
      <div class="mv-card"><div class="mv-ch"><b role="heading" aria-level="2">Sources</b><span class="mv-muted">${items.filter((x) => x.ok).length}/${items.length} ${uiText("ready","disponibles")}</span></div>
      <div class="mv-intro">${uiText("What Movies Toolkit looks movies up with.", "Sources utilisées par Movies Toolkit.")}</div>
      <div class="mv-srcs">${items.map((x) => `<div class="mv-src1${x.ok ? " ok" : ""}"><div class="mv-ch"><span class="mv-dot"></span><b>${esc(x.name)}</b>
          <span class="mv-muted">${esc(x.state)}</span></div>
        <div class="mv-muted">${esc(x.what)}</div>${x.ok ? "" : `<div class="mv-note">${esc(x.fix)}</div>${x.go ? `<a class="mv-link" href="${x.go}" data-go="${x.go}">${uiText("Open Stash's settings", "Ouvrir les paramètres Stash")}</a>` : ""}`}</div>`).join("")}</div>
      <div class="mv-note">${uiText("After a change in Stash's settings, press Read again.", "Après toute modification des paramètres Stash, actualise la page.")}</div></div>
      <div class="mv-card"><div class="mv-ch"><b role="heading" aria-level="2">${uiText("Movie scrapers in your Stash", "Scrapers de films dans Stash")}</b><span class="mv-muted">${plural(scr.length, "scraper")}</span></div>
        ${scr.length ? scr.map((s) => { const sites = scraperSites(s), urls = s.urls || [];
          return `<div class="mv-srow"><span class="mv-sname">${esc(s.name || s.id)}</span>
            <span class="mv-muted">${sites.length ? `reads ${esc(sites.join(" and "))} links` : uiText("not used: no IAFD, data18 or Adult Empire links", "inutilisé : aucun lien IAFD, data18 ou Adult Empire")}${urls.length ? ` · ${esc(urls.slice(0, 3).join(", "))}${urls.length > 3 ? ` and ${fmtN(urls.length - 3)} more` : ""}` : ""}</span></div>`; }).join("")
          : `<div class="mv-note">None yet. Settings > Metadata Providers > Available Scrapers has them; “AdultEmpire” is the one to start with.</div>`}
        <div class="mv-note">${uiText("A movie link on a scene is read with the scraper that knows its site. ThePornDB and the search by name go through the server part.", "Le scraper du site lit les liens présents sur les scènes. ThePornDB et les recherches par nom passent par le serveur.")}</div></div>`;
  }

  // ── Default options when making movies (on the Settings tab) ───────────
  // 1.9.4: moved from the Settings card the header's button opened; its two switches for the Groups name and the
  // C key and its ThePornDB key box are the cards at the top of the tab now (SETTINGS), the same stored keys.
  function defaultsCard() {
    const D = S.defaults;
    return `<div class="mv-card mv-settings"><div class="mv-ch"><b role="heading" aria-level="2">${uiText("Default options when making movies", "Options par défaut à la création de films")}</b></div>
      <div class="mv-opts">
        ${tog("def.fillScenes", D.fillScenes, uiText("Fill empty scene details", "Compléter les champs vides des scènes"))}
        ${tog("def.movieTags", D.movieTags, uiText("Add the movie's tags to scenes", "Ajouter les étiquettes du film aux scènes"))}
        ${tog("def.scrapeScenes", D.scrapeScenes, uiText("Scrape each scene", "Récupérer les métadonnées de chaque scène"))}
        ${tog("def.makeStudios", D.makeStudios, uiText("Add verified studios only", "Ajouter uniquement les studios vérifiés"))}
      </div>
      <div class="mv-note">${S.setup && S.setup.tpdbFrom === "stash" ? uiText("ThePornDB: using the key from your Stash-box endpoints.", "ThePornDB utilise la clé de ton serveur Stash-box.") : uiText("Adding ThePornDB as a Stash-box endpoint also works for its key. It lets scenes link to ThePornDB.", "Tu peux aussi configurer ThePornDB comme serveur Stash-box pour utiliser sa clé et relier les scènes.")}</div></div>`;
  }

  // ── A run, while it goes and when it is over ────────────────────────────
  function scanCounts(R) {
    const c = (n, text, cls) => (n ? `<span class="mv-rc${cls ? ` ${cls}` : ""}"><b>${fmtN(n)}</b> ${text}</span>` : "");
    return [c(R.found, uiText("found", "trouvés"), "mv-c-gr"), c(R.byname, uiText("by title", "par titre"), "mv-c-bl"), c(R.pick, uiText("to review", "à départager"), "mv-c-ye"), c(R.notfound, uiText("not found","introuvables")), c(R.todo, uiText("not scanned","non analysés")),
      c(R.skipped, uiText("already scanned", "déjà analysés")), c(R.failed, uiText("failures", "échecs"), "mv-c-re")].join("");
  }
  function pendingScan(run, candidates, status) {
    const current={found:0,byname:0,pick:0,notfound:0,todo:0,results:[]};
    const pending=new Set();
    for(const c of candidates.filter(visible)){
      const state=status(c);
      if(pileOf(state)==="todo"){ current.todo++; pending.add(c.key); }
      else if(Object.hasOwn(current,state)) current[state]++;
    }
    current.results=(run.results||[]).filter(x=>x.status==="failed" && pending.has(x.key));
    return current;
  }
  function runCard() {
    const R = S.run;
    if (!R) return "";
    if (R.kind === "scan" && R.finishedAt) {
      if (!["find","history"].includes(S.tab)) return "";
      const live = S.tab==="find" && Array.isArray(S.cands);
      const summary=live?pendingScan(R,S.cands,statusOf):R;
      const fails = (summary.results || []).filter((x) => x.status === "failed");
      const how = R.lost ? uiText("interrupted","interrompue") : R.stopped ? uiText("stopped", "arrêtée") : uiText("completed", "terminée");
      return `<div class="mv-card mv-run mv-runend"><div class="mv-ch">${ic(R.lost ? "x" : "check")}<b>${uiText("Scan", "Analyse")} ${how}</b><span class="mv-muted"></span>
          <span class="mv-grow"></span><button class="mv-x" data-act="dismissrun" aria-label="${uiText("Dismiss", "Fermer")}">${ic("x")}</button></div>
        <div class="mv-rcs">${live?uiText("Remaining · ","À traiter · "):""}${scanCounts(summary) || `<span class="mv-muted">${uiText("No results.", "Aucun résultat.")}</span>`}</div>
        ${fails.length ? `<details class="mv-det"><summary>${fails.length} ${uiText("searches to retry", "recherches à réessayer")}</summary>${fails.slice(0, 30).map((x) => `<div class="mv-note">${esc(x.title)}: ${esc(x.why)}</div>`).join("")}</details>` : ""}</div>`;
    }
    const n = R.done + R.skipped + R.failed;
    const pct = R.total ? Math.round((n / R.total) * 100) : 0;
    const counts = [`${fmtN(R.done)} done`, R.skipped ? `${fmtN(R.skipped)} skipped` : "", R.failed ? `${fmtN(R.failed)} failed` : "",
      R.scenes ? `${plural(R.scenes, "scene")} changed` : "", R.scraped ? `${plural(R.scraped, "scene")} scraped` : ""].filter(Boolean).join(" · ");
    if (!R.finishedAt) {
      const left = n && R.startedAt ? Math.round(((Date.now() - R.startedAt) / n) * (R.total - n) / 60000) : null;
      return `<div class="mv-card mv-run"><div class="mv-ch"><b>${esc(R.label)} · ${fmtN(n)} of ${fmtN(R.total)}</b>
          ${left != null ? `<span class="mv-muted">about ${left < 1 ? uiText("a minute", "une minute") : `${left} min`} left</span>` : ""}<span class="mv-grow"></span>
          <button class="mv-btn mv-sm" data-act="stop" ${R.stopAsked ? "disabled" : ""}>${R.stopAsked ? uiText("Stopping…", "Arrêt…") : uiText("Stop", "Arrêter")}</button></div>
        <div class="mv-track"><i style="width:${pct}%"></i></div>
        <div class="mv-note">${R.now ? `${uiText("Now:", "En cours :")} ${esc(R.now)} · ` : ""}${counts}</div>
        <div class="mv-note">${R.here ? `<b>${uiText("Running in this tab.", "Exécution dans cet onglet.")}</b> ${uiText("Closing it stops the run.", "Fermer cet onglet arrête le traitement.")}` : uiText("Running in Stash's tasks. You can close the browser.", "Tâche Stash en cours. Tu peux fermer le navigateur.")}</div></div>`;
    }
    const picks = R.results.filter((x) => x.status === "skipped" && /pick/.test(x.why));
    const fails = R.results.filter((x) => x.status === "failed");
    const notes = R.results.filter((x) => x.why && (x.status === "done" || (x.status === "skipped" && !picks.includes(x))));
    const how = R.lost ? uiText("final status unavailable", "bilan indisponible") : R.stopped ? "stopped" : !R.done && (R.failed || R.skipped) ? uiText("nothing done", "aucun changement") : R.failed ? uiText("finished, with problems", "terminé avec des erreurs") : "finished";
    // 1.8.0 (audit 2026-11-10): where the card says History can undo it, the Undo is right there (click again, as in History)
    const ub = R.done && R.batch && (S.log || []).some((b) => b.id === R.batch && !b.undone);
    const undoBtn = ub ? ` <button class="mv-link" data-undo="${esc(R.batch)}">${S.armed === R.batch ? uiText("Click again to undo", "Clique à nouveau pour annuler") : uiText("Undo", "Annuler")}</button>` : "";
    return `<div class="mv-card mv-run mv-runend"><div class="mv-ch">${ic(R.lost || (R.failed && !R.done) ? "x" : "check")}<b>${esc(R.label)}: ${how}</b>
        <span class="mv-grow"></span><button class="mv-x" data-act="dismissrun" aria-label="${uiText("Dismiss", "Fermer")}">${ic("x")}</button></div>
      <div class="mv-note">${R.lost ? uiText("Check Activity and linked scenes before retrying.", "Vérifie l’activité et les scènes liées avant de réessayer.") : counts}${R.lost ? undoBtn : R.done ? `. History can undo it.${undoBtn}` : ". Nothing changed."}</div>
      ${picks.length ? `<div class="mv-line">${plural(picks.length, "movie")} ${uiText("need your pick.", "à départager.")} <button class="mv-btn mv-sm" data-act="showpicks">${uiText("Show them", "Voir la liste")}</button></div>` : ""}
      ${fails.length ? `<details class="mv-det"><summary>${plural(fails.length, "movie")} failed</summary>${fails.slice(0, 30).map((x) => `<div class="mv-note">${esc(x.title)}: ${esc(x.why)}</div>`).join("")}</details>` : ""}
      ${notes.length ? `<details class="mv-det"><summary>${plural(notes.length, "note")}</summary>${notes.slice(0, 30).map((x) => `<div class="mv-note">${esc(x.title)}: ${esc(x.why)}</div>`).join("")}</details>` : ""}</div>`;
  }

  // ── The sheet: what will happen, then run ───────────────────────────────
  function sheetItems() {
    if (!S.sheet) return [];
    const keys = new Set(S.sheet.keys);
    // the ready sheet has its own ticks, all on: the scan found each one (GT's "untick any")
    if (S.sheet.ready) return allCands().filter((c) => keys.has(c.key) && !S.sheet.off.has(c.key));
    return S.sheet.kind === "make" ? allCands().filter((c) => keys.has(c.key)) : S.sheet.keys.map((k) => groupById(k.slice(2))).filter(Boolean).map(groupCand);
  }
  // 1.8.0 (audit 2026-11-10): a scan always starts from a sheet that says what
  // will be scanned ("Scan again" started at once). `mode`: all (the first
  // scan), todo (the movies not scanned yet) or again (every one Find lists).
  const scanSheetList = (mode) => (mode === "todo" ? pileList("todo") : (S.cands || []).filter(visible));
  function scanSheetHtml() {
    const mode = S.sheet.mode, again = mode === "again", list = scanSheetList(mode);
    const n = { ready: 0, pick: 0, notfound: 0, todo: 0 };
    for (const c of list) { const k = pileOf(statusOf(c)); if (k in n) n[k] += 1; }
    const chip = (k, text, cls) => (n[k] ? `<span class="mv-rc${cls ? ` ${cls}` : ""}"><b>${fmtN(n[k])}</b> ${text}</span>` : "");
    const ok = list.length && serverScan() && !runActive();
    const title = again ? uiText("Scan again", "Relancer l’analyse") : uiText("Scan for movies", "Rechercher des films");
    return `<div class="mv-veil" data-act="veilclose"></div><div class="mv-sheet" role="dialog" aria-modal="true" aria-label="${title}">
      <div class="mv-ch"><b>${title}</b><span class="mv-grow"></span><button class="mv-x" data-act="closesheet" aria-label="${uiText("Close", "Fermer")}">${ic("x")}</button></div>
      <div class="mv-intro">${again ? `${uiText("Every movie Find lists is looked up again, also the ones scanned before:", "Tous les films de la liste seront analysés à nouveau :")} ${plural(list.length, "movie")}.`
        : `${plural(list.length, "movie")} ${mode === "todo" ? uiText("not scanned yet ", "pas encore analysés ") : ""}${list.length === 1 ? "is" : "are"} ${uiText("looked up.", "recherchés.")}`}
        ${uiText("For each: the links on its scenes with your movie scrapers", "Pour chaque film, lecture des liens avec les scrapers")}${S.setup && S.setup.tpdbKey ? ", ThePornDB" : ""}${uiText(", then a search by name. It only reads: nothing is made.", ", puis recherche par nom. Lecture seule, sans création.")}</div>
      ${again ? `<div class="mv-rcs">${chip("ready", uiText("ready now", "prêts maintenant"), "mv-c-gr")}${chip("pick", uiText("need a pick", "à départager"), "mv-c-ye")}${chip("notfound", uiText("not found", "introuvables"))}${chip("todo", uiText("not scanned", "non analysés"))}</div>` : ""}
      <div class="mv-note">${esc(fmtMins(scanSecs(list.length)))}${uiText(", as a Stash task: you can close the browser. Stop is on Find.", ", en tâche Stash. Tu peux fermer le navigateur ou arrêter depuis Identifier.")}</div>
      <div class="mv-sbtns"><button class="mv-btn mv-pri mv-big" data-act="scango" ${ok ? "" : "disabled"}>${ic("search")} ${uiText("Scan", "Analyser")} ${plural(list.length, "movie")}</button>
        <button class="mv-btn" data-act="closesheet">${uiText("Cancel", "Annuler")}</button></div>
      ${runActive() ? `<div class="mv-note mv-warnt">${uiText("Another background job is running: one at a time.", "Une autre tâche est en cours. Attends sa fin.")}</div>` : ""}</div>`;
  }
  function sheetHtml() {
    if (S.sheet.kind === "scan") return scanSheetHtml();
    const items = sheetItems(), O = S.sheet.opts, make = S.sheet.kind === "make";
    const scenes = items.reduce((a, c) => a + c.scenes.length, 0);
    const tp = !!(S.setup && S.setup.tpdbKey);
    // rough: ThePornDB has answered in 10-20 s a request lately
    const secs = items.length * (4 + (tp ? 10 : 0)) + (O.scrapeScenes && tp ? scenes * 12 : 0);
    const mins = Math.max(1, Math.round(secs / 60));
    const ready = S.sheet.ready ? allCands().filter((c) => S.sheet.keys.includes(c.key)) : null;
    const rowsHtml = ready ? `<div class="mv-fbl">${ready.map((c) => {
      const r = S.look.get(c.key) || {}, on = !S.sheet.off.has(c.key);
      const name = editionData(c,r).d.name;
      const src = r.pick && r.pick.auto ? `${SRC_NAME[(movieKeyOf(r.pick.url) || {}).src] || uiText("by name", "par nom")} · ${Math.round((r.pick.score || 0) * 100)}%` : r.scraped ? uiText("its link", "son lien") : r.movie ? "ThePornDB" : "";
      return `<div class="mv-fbr${on ? "" : " off"}"><button class="mv-box" data-sheetoff="${esc(c.key)}" aria-label="${on ? uiText("Untick", "Décocher") : uiText("Tick", "Cocher")}">${on ? ic("check") : ""}</button>
        <div class="mv-cmain"><div class="mv-fname">${esc(name)}</div><div class="mv-csub">${plural(c.scenes.length, "scene")}${src ? ` · ${esc(src)}` : ""}${c.group ? ` ${uiText("· adds to your", "· ajoute à")} ${esc(c.group.name)}` : ""}
          ${c.byName ? ` · <span class="mv-c-ye">${uiText("grouped by file name only: check these are one movie", "regroupement par nom de fichier uniquement. Vérifie le film.")}</span>` : ""}</div></div></div>`;
    }).join("")}</div>` : "";
    return `<div class="mv-veil" data-act="veilclose"></div><div class="mv-sheet${ready ? " mv-wide" : ""}" role="dialog" aria-modal="true" aria-label="${make ? uiText("Make movies", "Créer les films") : uiText("Fill in movies", "Compléter les films")}">
      <div class="mv-ch"><b>${ready ? uiText("Make the ready movies", "Créer les films prêts") : make ? `${uiText("Make", "Créer")} ${plural(items.length, "movie")}` : `${uiText("Fill in", "Compléter")} ${plural(items.length, "movie")}`}</b><span class="mv-grow"></span>
        <button class="mv-x" data-act="closesheet" aria-label="${uiText("Close", "Fermer")}">${ic("x")}</button></div>
      <div class="mv-intro">${make ? uiText("Each movie gets its cover and details. Its scenes go in, numbered.", "Chaque film reçoit sa jaquette, ses informations et ses scènes numérotées.")
        : uiText("Each movie gets only what it is missing. Nothing you set is replaced.", "Seuls les champs vides seront complétés. Les valeurs existantes sont conservées.")}
        ${ready ? uiText("Untick any that look wrong. History can undo it.", "Décoche les erreurs. Annulation possible dans Historique.") : uiText("Unclear matches are skipped for you to pick.", "Les correspondances incertaines restent à vérifier.")}</div>
      ${rowsHtml}
      <div class="mv-sh">${uiText("The", "Les")} ${plural(scenes, "scene")} in ${items.length === 1 ? "it" : "them"}</div>
      <div class="mv-opts mv-col">
        ${tog("opt.fillScenes", O.fillScenes, uiText("Fill empty studio, date and director", "Compléter le studio, la date et la réalisation"))}
        ${tog("opt.movieTags", O.movieTags, uiText("Add the movie's tags", "Ajouter les étiquettes du film"))}
        ${tog("opt.scrapeScenes", O.scrapeScenes && tp, uiText("Scrape each scene", "Récupérer les métadonnées de chaque scène"), !tp)}
        <div class="mv-note">${tp ? uiText("From ThePornDB: title, description, performers, tags. Only adds, never removes.", "Depuis ThePornDB, ajoute titre, résumé, interprètes et étiquettes sans suppression.") : uiText("Scraping needs ThePornDB (see Settings).", "ThePornDB est nécessaire. Voir les réglages.")}</div>
      </div>
      <div class="mv-sh">Studios</div>
      <div class="mv-opts mv-col">${tog("opt.makeStudios", O.makeStudios, uiText("Add verified studios only", "Ajouter uniquement les studios vérifiés"))}
        <div class="mv-note">${uiText("Off: unknown studios are left out.", "Désactivé, les studios inconnus sont ignorés.")}</div></div>
      <div class="mv-note">${uiText("About", "Environ")} ${mins} ${uiText("min. You can undo it in History.", "min. Annulation possible dans Historique.")}</div>
      <div class="mv-runways">
        <button class="mv-way mv-pri" data-act="runbg" ${items.length && !runActive() ? "" : "disabled"}>${ic("play")}<b>${uiText("Run in the background", "Exécuter en arrière-plan")}</b>
          <span>${uiText("A Stash task: it keeps going if you close the browser.", "Une tâche Stash continue même si tu fermes le navigateur.")}</span></button>
        <button class="mv-way" data-act="runhere" ${items.length && !runActive() ? "" : "disabled"}>${ic("play")}<b>${make ? uiText("Make", "Créer") : uiText("Fill in", "Compléter")} here</b>
          <span>${uiText("In this tab. Closing it stops the run.", "Dans cet onglet. Sa fermeture interrompt le traitement.")}</span></button></div>
      ${runActive() ? `<div class="mv-note mv-warnt">${uiText("Another background job is running: one at a time.", "Une autre tâche est en cours. Attends sa fin.")}</div>` : ""}</div>`;
  }
  // `from`: a selector for the button that opened it; the focus goes back
  // there when the user closes the sheet (THEME: sheets)
  function openSheet(kind, keys, more, from) {
    if (!keys.length || runActive()) return;
    S.sheet = { kind, keys, opts: { ...S.defaults }, ...(more || {}), from: from || "" };
    render();
    // focus into the sheet, so Tab and Enter start there
    const sh = pageEl && pageEl.querySelector(".mv-sheet");
    if (sh) { sh.setAttribute("tabindex", "-1"); sh.focus({ preventScroll: true }); }
  }
  // Focus stays on the control just used after a redraw: found again by its data- key
  function refocus(sel) {
    let el = null;
    try { el = sel && pageEl ? pageEl.querySelector(sel) : null; } catch (_) {}
    if (el && el.focus) el.focus({ preventScroll: true });
  }
  // closed by the user (×, Cancel, a click outside an untouched sheet)
  function closeSheet() {
    const from = S.sheet && S.sheet.from;
    S.sheet = null; render();
    refocus(from);
  }
  // 1.8.0: the scan's sheet (scanSheetHtml), opened by the Scan buttons on Find
  function openScanSheet(mode, act) {
    if (runActive()) return;
    openSheet("scan", [mode], { mode }, act ? `[data-act="${act}"]` : "");
  }
  function startSheet(where) {
    const items = sheetItems(), kind = S.sheet.kind, opts = { ...S.sheet.opts, scrapeScenes: S.sheet.opts.scrapeScenes && !!(S.setup && S.setup.tpdbKey) };
    const jobs = items.map((c) => jobFor(c, kind));
    if (!items.length) return;
    const pending = kind === "make" && jobs.find(({ look, cand }) =>
      look?.choices?.length && !look.movie && !look.scraped && !look.pick && !cand.pick);
    if (pending) {
      S.sheet = null;
      S.msg = pending.cand.title + " · " + uiText("Choose an edition or select “None of these editions” before creating the movie.",
        "Choisis une édition ou « Aucune de ces éditions » avant de créer le film.");
      render();
      return;
    }
    const label = kind === "make" ? `${uiText("Making", "Création")} ${plural(items.length, "movie")}` : `${uiText("Filling in", "Complément")} ${plural(items.length, "movie")}`;
    // returned so the hub's quick action can wait for the start
    return where === "bg" ? runBackground(kind, jobs, opts, label) : runHere(kind, jobs, opts, label);
  }

  // ── Find: one step card, Scan -> Review -> Done (1.3.0) ──────────────────
  // Galleries Toolkit's flow, which the user found clearer: the card says
  // where the user is and the one next step, one primary button at a time;
  // the movies below are the detail view. Statuses come from the scan (or a
  // movie's own look-up when it is opened without one).

  // Where a movie stands, in words a newcomer reads at a glance.
  const statusOf = (c) => statusFor(c, S.look.get(c.key), S.pickKeys.has(c.key));
  const STATUS = {
    found: [uiText("Found", "Trouvé"), "gr"], byname: [uiText("Matched by name", "Identifié par nom"), "bl"], pick: [uiText("Needs a pick", "À départager"), "ye"], notfound: [uiText("Not found", "Introuvable"), "tx2"],
    linked: [uiText("Not scanned", "Non analysé"), "tx2"], names: [uiText("Not scanned", "Non analysé"), "tx2"], done: [uiText("Done", "Terminé"), "gr"],
  };
  // A pill's text in the hue's text token (4.5:1 on the theme's panels);
  // the plain yellow and cyan are 3:1 or so in light themes (2026-10-20
  // audit X4). Greys stay as named.
  const txCol = (c) => (/^tx/.test(c) ? c : `sx-${c}-tx`);
  function badge(c) {
    const s = statusOf(c), [label, col] = STATUS[s];
    const r = S.look.get(c.key);
    const pct = s === "byname" && r && r.pick ? ` ${Math.round(r.pick.score * 100)}%` : "";
    return `<span class="mv-st" style="--c:var(--${txCol(col)})">${label}${pct}</span>`;
  }
  const FILTERS = () => [["all", uiText("To review", "À traiter")], ["ready", uiText("Ready", "Prêt")], ["pick", uiText("Needs a pick", "À départager")], ["notfound", uiText("Not found", "Introuvable")], ["todo", uiText("Not scanned", "Non analysé")],
    ["add", uiText("Adds to a movie", "Ajout à un film")], ["full", uiText("Long files", "Fichiers longs")]];
  function hitFor(c, f) {
    if (f === "all") return true;
    if (f === "ready" || f === "todo") return pileOf(statusOf(c)) === f;
    if (f === "pick" || f === "notfound") return statusOf(c) === f;
    return candidateState(c) === f;
  }
  const filterHit = (c) => hitFor(c, S.filter);
  const pileList = (k) => (S.cands || []).filter((c) => visible(c) && pileOf(statusOf(c)) === k);

  const STEPS = () => [["scan", uiText("Scan", "Analyser")], ["review", uiText("Review", "Vérifier")], ["done", uiText("Done", "Terminé")]];
  // 1.5.4: the steps are buttons, as in Performers Toolkit 0.16.1 (user: "I
  // can not navigate back to Scan"). Scan is always open, Review once some
  // movie was scanned, Done only when there really is nothing left; the
  // step shown is the one picked until a new scan starts (S.flowView), else
  // the one the counts say.
  const stepsHtml = (at, ok) => `<div class="mv-steps" role="tablist">${STEPS().map(([k, l], i) => `<button type="button" role="tab" aria-selected="${k === at}" class="mv-step${k === at ? " on" : STEPS().findIndex((x) => x[0] === at) > i ? " past" : ""}" data-act="flowstep" data-step="${k}" ${ok[k] ? "" : "disabled"}><b>${i + 1}</b>${l}</button>`).join("")}</div>`;
  const bgLine = () => `<div class="mv-note mv-bgline">${ic("clock")}<span>${uiText("Three jobs run in the background as Stash tasks, one at a time, so you can close the browser:", "Trois traitements peuvent tourner en arrière-plan via Stash, un à la fois. Tu peux fermer le navigateur :")} <b>${uiText("the scan", "l’analyse")}</b> ${uiText("(it only reads),", "(lecture seule),")}
    <b>${uiText("making the ready movies", "la création des films prêts")}</b> and <b>${uiText("filling in your movies", "le complément des fiches")}</b> ${uiText("(they write; History can undo them). Everything else happens here, after a look.", "(écriture avec annulation dans Historique). Le reste attend ta vérification.")}</span></div>`;
  // rough: ThePornDB has answered in 10-20 s a request lately
  const scanSecs = (n) => n * (4 + (S.setup && S.setup.tpdbKey ? 10 : 0));
  const fmtMins = (secs) => { const m = Math.round(secs / 60); return m < 2 ? uiText("about a minute", "environ une minute") : m < 60 ? `about ${m} min` : `about ${Math.floor(m / 60)} h${m % 60 >= 10 && m < 600 ? ` ${Math.round((m % 60) / 10) * 10} min` : ""}`; };
  function flowHtml() {
    const vis = S.cands.filter(visible);
    const n = { ready: 0, pick: 0, notfound: 0, todo: 0 };
    for (const c of vis) { const k = pileOf(statusOf(c)); if (k in n) n[k] += 1; }
    const R = S.run, scanning = runActive() && R.kind === "scan", writing = runActive() && R.kind !== "scan";
    n.scanning = scanning;
    const auto = flowStep(n);
    const ok = { scan: !scanning, review: !scanning && auto !== "scan", done: auto === "done" };
    // a scan started anywhere (another tab) ends the picked view too
    if (scanning) S.flowView = null;
    const step = !scanning && S.flowView && ok[S.flowView] ? S.flowView : auto;
    const back = step !== auto && auto !== "scan" ? `<button class="mv-link" data-act="flowstep" data-step="${auto}">${uiText("Back to", "Retour à")} ${auto === "review" ? uiText("the review", "la vérification") : uiText("Done", "Terminé")}</button>` : "";
    const job = R && !scanning ? `<div data-a="run">${runCard()}</div>` : "";
    const card = (title, body) => `<div class="mv-card mv-flow">${stepsHtml(step, ok)}<div class="mv-flowt" role="heading" aria-level="2">${title}</div>${job}${body}${bgLine()}</div>`;
    const row = (head, sub, btn, small) => `<div class="mv-frow${small ? " mv-fsub" : ""}"><div class="mv-cmain">${head}<span class="mv-muted">${sub}</span></div>${btn}</div>`;
    const canScan = serverScan() && !runActive();
    const warn = S.server && S.server.ok && !serverScan() ? `<div class="mv-note mv-warnt">${uiText("The scan needs the server part", "L’analyse nécessite le serveur")} ${SCAN_MIN} ${uiText("(yours is", "(ta version est")} ${esc(S.server.version || "older")}): Settings > ${uiText("Plugins, update Movies Toolkit, Reload plugins.", "Plugins, mettre à jour Movies Toolkit, recharger les plugins.")}</div>` : "";
    if (scanning) {
      const pct = R.total ? Math.round((R.done / R.total) * 100) : 0;
      const did = R.done - (R.skipped || 0);
      const left = did > 2 && R.startedAt ? (((Date.now() - R.startedAt) / did) * (R.total - R.done)) / 1000 : null;
      return card(`${spin}${uiText("Scanning", "Analyse")} ${plural(R.total, "movie")}`, `<div class="mv-track"><i style="width:${pct}%"></i></div>
        <div class="mv-line">${fmtN(R.done)} of ${fmtN(R.total)}${left != null ? ` · ${esc(fmtMins(left))} left` : ""}${R.now ? ` ${uiText("· now", "· en cours")} ${esc(R.now)}` : ""}<span class="mv-grow"></span>
          <button class="mv-btn mv-sm" data-act="stop" ${R.stopAsked ? "disabled" : ""}>${R.stopAsked ? uiText("Stopping…", "Arrêt…") : uiText("Stop", "Arrêter")}</button></div>
        <div class="mv-rcs">${scanCounts(R)}</div>
        <div class="mv-intro">${uiText("It runs in Stash's tasks: you can close the browser and come back. The piles fill in as it goes.", "La tâche Stash continue après fermeture du navigateur. Les résultats arrivent progressivement.")}</div>`);
    }
    if (step === "scan") {
      return card(uiText("Scan for movies", "Rechercher des films"), `<div class="mv-intro">${uiText("Your scenes point at", "Tes scènes renvoient à")} ${plural(n.todo,"movie")}. ${uiText("The scan checks movie links and file names, then searches by name. It creates nothing. Review ready, uncertain and missing matches separately.","L’analyse consulte les liens et noms de fichiers puis cherche par titre. Aucune création. Vérifie séparément les résultats prêts, ambigus ou introuvables.")}</div>
        <div class="mv-line">${auto === "scan" ? `<button class="mv-btn mv-pri mv-big" data-act="scan" ${canScan ? "" : "disabled"}>${ic("search")} ${uiText("Scan", "Analyser")} ${plural(n.todo, "movie")}…</button>
          <span class="mv-muted">${esc(fmtMins(scanSecs(n.todo)))}</span>`
          : `${n.todo ? `<button class="mv-btn mv-pri mv-big" data-act="scantodo" ${canScan ? "" : "disabled"}>${ic("search")} ${uiText("Scan", "Analyser")} ${plural(n.todo, "movie")} ${uiText("not scanned…", "non analysés…")}</button>` : ""}
          <button class="${n.todo ? "mv-link" : "mv-btn mv-pri mv-big"}" data-act="rescan" ${canScan ? "" : "disabled"}>${n.todo ? "" : `${ic("search")} `}${uiText("Scan all", "Tout analyser")} ${plural(vis.length, "movie")} ${uiText("again…", "à nouveau…")}</button>`}${back ? `<span class="mv-grow"></span>${back}` : ""}</div>${warn}
        <div class="mv-note">${uiText("Or look at them one by one without a scan: open a movie below (it is looked up as you open it).", "Tu peux aussi ouvrir chaque fiche pour lancer une recherche individuelle.")}</div>`);
    }
    if (step === "review") {
      const prim = flowPrimary(n);
      const pri = (k) => (prim === k ? " mv-pri" : "");
      const rows = [
        n.ready ? row(`<b class="mv-c-gr">${plural(n.ready, "movie")} ${uiText("ready to make in one go", "prêts à créer ensemble")}</b>`,
          uiText("Found through a link on its scenes, ThePornDB, or a clear match by name. You see the list first; untick any.", "Trouvés via un lien, ThePornDB ou un titre concordant. Décoche les propositions indésirables."),
          `<button class="mv-btn${pri("ready")} mv-big" data-act="readysheet" ${writing ? "disabled" : ""}>${ic("check")} ${uiText("Make", "Créer")} ${fmtN(n.ready)}…</button>`) : "",
        n.pick ? row(`<b class="mv-c-ye">${fmtN(n.pick)} ${uiText("need a pick", "à départager")}</b>`,
          uiText("The search found a few that are close. Pick the right one; it is then ready.", "Plusieurs résultats proches. Choisis le bon pour préparer la création."),
          `<button class="mv-btn${pri("pick")} mv-big" data-act="reviewpick">${ic("play")} ${uiText("Review", "Vérifier")} ${fmtN(n.pick)}</button>`) : "",
        n.notfound ? row(`<b>${fmtN(n.notfound)} ${uiText("not found", "introuvables")}</b>`,
          uiText("No link on their scenes could be read and a search by name found nothing. Made anyway, a movie gets only its title and links; or open it and look it up again later.", "Aucun lien lisible ni résultat par titre. Tu peux créer une fiche avec le titre et les liens ou réessayer plus tard."),
          `<button class="mv-link" data-filter="notfound">${uiText("Show them", "Voir la liste")}</button>`, true) : "",
        n.todo ? row(`<b>${fmtN(n.todo)} ${uiText("not scanned yet", "pas encore analysés")}</b>`, uiText("New movies in your scenes, or a scan that was stopped.", "Nouveaux films ou analyse interrompue."),
          prim === "scan" ? `<button class="mv-btn mv-pri mv-big" data-act="scantodo" ${canScan ? "" : "disabled"}>${ic("search")} ${uiText("Scan", "Analyser")} ${fmtN(n.todo)}…</button>`
            : `<button class="mv-link" data-act="scantodo" ${canScan ? "" : "disabled"}>${uiText("Scan them…", "Les analyser…")}</button>`, prim !== "scan") : ""].join("");
      return card(uiText("Review what the scan found", "Vérifier les résultats"), `${rows ? `<div class="mv-frows">${rows}</div>` : `<div class="mv-intro">${uiText("Nothing is left to review.", "Vérification terminée.")}</div>`}${warn}`);
    }
    const files = chapterFiles();
    const gapsN = (S.groups || []).filter((g) => gaps(g).length).length;
    return card(uiText("Done", "Terminé"), `<div class="mv-intro">${uiText("Every movie your scenes point at is made, or was not found. What is next:", "Tous les films détectés sont créés ou introuvables. Étape suivante :")}</div>
      <div class="mv-frows">
        ${n.notfound ? row(`<b>${fmtN(n.notfound)} ${uiText("not found", "introuvables")}</b>`, uiText("Made anyway, a movie gets its title and links only.", "Seuls le titre et les liens seront enregistrés."), `<button class="mv-link" data-filter="notfound">${uiText("Show them", "Voir la liste")}</button>`, true) : ""}
        ${row(`<b>${uiText("Chapters", "Chapitres")}</b>`, `${files.length ? `${plural(files.length, uiText("whole-movie file", "fichier de film complet"))}${uiText(": chapters", " : chapitres")}` : uiText("Chapters", "Chapitres")} ${uiText("at each scene's start, from Adult Empire's scene times or ThePornDB.", "au début de chaque scène, selon Adult Empire ou ThePornDB.")}`,
          `<button class="mv-btn mv-pri mv-big" data-tab="chapters">${ic("flag")} ${uiText("Open Chapters", "Ouvrir Chapitres")}</button>`)}
        ${row(`<b>${uiText("Your movies", "Tes films")}</b>`, gapsN ? `${plural(gapsN, "movie")} ${uiText("missing a cover, date, studio or other details: Fill in finds them.", "sans jaquette, date, studio ou autres données. Utilise Compléter.")}` : uiText("Covers, details and scene order for every movie you have.", "Jaquettes, informations et ordre des scènes de chaque film."),
          `<button class="mv-link" data-tab="movies">${uiText("Open Your movies", "Ouvrir Compléter")}</button>`, true)}</div>
      <div class="mv-line"><button class="mv-link" data-act="rescan" ${canScan ? "" : "disabled"}>${uiText("Scan again…", "Relancer l’analyse…")}</button></div>`);
  }

  // 1.8.0 (audit 2026-11-10, S3): before every finder read is in, Find says
  // what each one found as it lands; the piles need all of them (a movie's
  // scenes come from several), so they show "Reading…" until then.
  function findingHtml() {
    const err = S.findErr && !S.refreshing;
    const rows = FINDERS.map((_, i) => {
      const got = FOUND.parts[i];
      return `<div class="mv-frow mv-fsub"><div class="mv-cmain"><b>${esc(FINDER_NAMES[i] || `${uiText("Finder", "Recherche")} ${i + 1}`)}</b></div>
        <span class="mv-muted">${got ? plural(got.length, "scene") : err ? uiText("Not read", "Non lu") : uiText("Reading…", "Lecture…")}</span></div>`;
    }).join("");
    const piles = [uiText("Ready", "Prêt"), uiText("Needs a pick", "À départager"), uiText("Not found", "Introuvable"), uiText("Not scanned", "Non analysé")].map((l) => `<span class="mv-rc">${l}: ${err ? uiText("not read", "non lu") : uiText("Reading…", "Lecture…")}</span>`).join("");
    return `<div class="mv-card mv-flow"><div class="mv-flowt" role="heading" aria-level="2">${err ? "" : spin}${err ? uiText("Your scenes were not all read", "Lecture partielle de tes scènes") : `${uiText("Reading your scenes…", "Lecture des scènes…")} ${fmtN(FOUND.parts.filter(Boolean).length)} of ${fmtN(FINDERS.length)}`}</div>
      <div class="mv-intro">${uiText("Movies are found by the movie links on your scenes, by file names like “Movie - Scene 3” and by whole-movie lengths. Your movies, Chapters and History are ready meanwhile.", "La recherche utilise les liens de films, les noms comme « Film - Scene 3 » et la durée. Les fiches, chapitres et l’historique restent accessibles.")}</div>
      <div class="mv-rcs">${piles}</div>
      <div class="mv-frows">${rows}</div>
      ${err ? `<div class="mv-note mv-err">${uiText("Not read:", "Non lu :")} ${esc(S.findErr)} <button class="mv-link" data-act="retry">${uiText("Try again", "Réessayer")}</button></div>` : ""}</div>`;
  }

  // ── By folder (1.9.0) ──────────────────────────────────────────────────────
  // Pick a folder of the library (every scene's folder, read once a visit),
  // its scenes are read, the movies they may be are worked out (folderCands),
  // and each is looked up with Movies' own look-up (`lookup`: the movie
  // scrapers on its links, ThePornDB, then a search by name; read-only, the
  // same cache as Find), one at a time with a pause, with progress and Stop.
  // A match is made with Find's own sheet (preview, run here or in the
  // background, History's Undo).
  const FOLD_PAUSE = 600;
  const allCands = () => (S.cands || []).concat(((S.fold && S.fold.cands) || []).filter((c) => !(S.cands || []).some((x) => x.key === c.key)));
  const candOf = (key) => allCands().find((x) => x.key === key);
  // A Stash older than 0.27 refuses the query by name ("Cannot query field
  // \"findFolders\" on type \"Query\""); a timeout or a server error is not that
  const noFindFolders = (e) => /Cannot query field\W+findFolders/i.test(String((e && e.message) || e || ""));
  async function readFolders() {
    const F = S.fold;
    if (F.paths || F.busy) return;
    F.busy = true; F.err = ""; render();
    try {
      // Stash's folder list (findFolders, Stash 0.27 and later); else every scene's path.
      // 1.10.0 (audit 2026-12-10, B2): the whole library is read only on a Stash without
      // findFolders (it says so in a schema error); any other failure is said, as it is
      try {
        const d = await gql(`{ findFolders(filter: {per_page: -1}) { folders { path } } }`);
        F.folders = ((d && d.findFolders && d.findFolders.folders) || []).map((x) => x.path).filter(Boolean);
        F.full = new Map(F.folders.map((p) => [normDir(p).replace(/^\/+/, ""), p]));
        F.paths = [];
      } catch (e0) {
        if (!noFindFolders(e0)) throw e0;
        const d = await gql(`{ findScenes(filter: {per_page: -1}) { scenes { id files { path } } } }`);
        F.paths = (d && d.findScenes && d.findScenes.scenes) || [];
      }
    } catch (e) { F.err = `${uiText("The folders could not be read:", "Lecture des dossiers impossible :")} ${e.message}`; }
    F.busy = false; render();
  }
  async function openFolder(key, under) {
    const F = S.fold;
    if (F.look && F.look.on) return;
    F.key = key; F.under = !!under; F.scenes = null; F.cands = null; F.err = ""; F.look = null; F.shown = 40;
    render();
    try {
      let scenes = [];
      if (F.folders) {
        // the scenes whose path has the folder's, then only those with a file in it (or below it)
        const d = await gql(`query ($f: SceneFilterType) { findScenes(scene_filter: $f, filter: {per_page: -1}) { scenes { ${SCENE_FIELDS} files { path } } } }`,
          { f: { path: { value: (F.full && F.full.get(key)) || key, modifier: "INCLUDES" } } });
        scenes = folderScenes((d && d.findScenes && d.findScenes.scenes) || [], key, under);
      } else {
        const ids = folderScenes(F.paths || [], key, under).map((s) => String(s.id));
        for (let i = 0; i < ids.length; i += 500) {
          const d = await gql(`query ($ids: [ID!]) { findScenes(ids: $ids, filter: {per_page: -1}) { scenes { ${SCENE_FIELDS} files { path } } } }`, { ids: ids.slice(i, i + 500) });
          scenes.push(...((d && d.findScenes && d.findScenes.scenes) || []));
        }
      }
      if (F.key !== key) return;
      F.scenes = scenes;
      F.cands = folderCands(scenes, S.groups || [], S.cands || [], key);
      // what this browser looked up before (Find's cache) shows at once
      const cache = await cacheAll();
      for (const c of F.cands) {
        if (S.look.has(c.key)) continue;
        const v = cache.get(c.key);
        if (v && v.v === CACHE_V && v.at > Date.now() - LOOK_DAYS * 86400000 && (!v.sig || v.sig === scanSig(c))) {
          S.look.set(c.key, { state: "ok", scraped: v.scraped, movie: v.movie, notes: v.notes || [], pick: v.pick || null, choices: v.choices || [], searched: v.searched || [], at: v.at });
          if (v.pick && !S.pick.has(c.key)) S.pick.set(c.key, v.pick);
        }
      }
    } catch (e) { F.err = `${uiText("The folder's scenes could not be read:", "Lecture des scènes du dossier impossible :")} ${e.message}`; }
    render();
  }
  // The look-ups, one at a time; `again` asks the ones looked up before too
  async function folderLook(again) {
    const F = S.fold;
    if (!F.cands || (F.look && F.look.on)) return;
    const todo = F.cands.filter((c) => candidateState(c) !== "done" && (again || pileOf(statusFor(c, S.look.get(c.key), false)) === "todo"));
    F.look = { on: true, stop: false, done: 0, total: todo.length, failed: 0 };
    render();
    for (const c of todo) {
      if (F.look.stop || !pageEl) break;
      F.look.now = c.title;
      S.look.set(c.key, { state: "busy" }); render();
      try { S.look.set(c.key, { state: "ok", ...(await lookUp(c, !!again)) }); }
      catch (e) { S.look.set(c.key, { state: "err", err: e.message }); F.look.failed += 1; }
      F.look.done += 1;
      render();
      if (!F.look.stop) await new Promise((res) => setTimeout(res, FOLD_PAUSE));
    }
    F.look.on = false; F.look.now = ""; F.look.endedAt = Date.now();
    render();
  }
  function drawFolderList() {
    const el = pageEl && pageEl.querySelector('[data-a="flist"]');
    if (el) el.innerHTML = folderListHtml(); else render();
  }
  function folderListHtml() {
    const F = S.fold, list = folderList(F.paths || [], F.q, F.folders);
    if (!list.length) return `<div class="mv-note">${F.q ? uiText("No matching folder.", "Aucun dossier correspondant.") : uiText("No folders.", "Aucun dossier.")}</div>`;
    return `<div class="mv-frows">${list.slice(0, F.fshown).map((g) => `<div class="mv-frow mv-fsub mv-fold" data-fopen="${esc(g.key)}${g.under ? "|under" : ""}" role="button" tabindex="0" title="${esc(g.key)}">
        <div class="mv-cmain"><b>${esc(g.label)}</b>${g.key===g.label.replaceAll(" / ","/")?"":'<span class="mv-muted">'+esc(g.key)+'</span>'}</div>${g.n != null ? `<span class="mv-muted">${plural(g.n, uiText("scene", "scène"))}</span>` : ""}</div>`).join("")}</div>
      ${list.length > F.fshown ? `<button class="mv-btn mv-more" data-act="fmore">${uiText("Show", "Afficher")} ${fmtN(Math.min(60, list.length - F.fshown))} ${uiText("more folders", "dossiers de plus")}</button>` : ""}`;
  }
  function renderFolder() {
    const F = S.fold, L = F.look;
    if (!F.paths) {
      if (!F.busy && !F.err) setTimeout(readFolders, 0);
      // (not loadingHtml: Find's progress writes into its data-a="reading" while its reads go)
      return F.err ? `<div class="mv-card mv-err">${esc(F.err)} <button class="mv-link" data-act="freread">${uiText("Retry", "Réessayer")}</button></div>` : `<div class="mv-load"><span>${uiText("Reading folders…", "Lecture des dossiers…")}</span><div class="mv-lbar"><i></i></div></div>`;
    }
    const intro = `<div class="mv-intro">${uiText("Choose a folder to find its movies. Review each suggestion before confirming.", "Choisis un dossier pour rechercher ses films. Tu pourras vérifier chaque proposition avant de la valider.")}</div>`;
    if (!F.key) return `<div class="mv-card"><div class="mv-ch"><b role="heading" aria-level="2">${uiText("Folders", "Dossiers")}</b><span class="mv-muted">${fmtN(F.folders ? F.folders.length : groupScenes(F.paths).length)}</span></div>${intro}
      <div class="mv-line"><input class="mv-input" data-a="fq" placeholder="${uiText("Folder name or path", "Nom ou chemin du dossier")}" value="${esc(F.q)}" autocomplete="off" aria-label="${uiText("Find a folder", "Rechercher un dossier")}"></div>
      <div data-a="flist">${folderListHtml()}</div></div>`;
    const head = `<div class="mv-card"><div class="mv-ch"><button class="mv-link" data-act="fback">${ic("back")} ${uiText("All folders", "Tous les dossiers")}</button><b>${esc(F.key.split("/").pop() || F.key)}</b>
        <span class="mv-muted">${esc(F.key)}${F.under ? uiText(" and the folders in it", " et ses sous-dossiers") : ""}</span><span class="mv-grow"></span>
        <button class="mv-link" data-act="funder" ${F.look && F.look.on ? "disabled" : ""}>${F.under ? uiText("Only this folder", "Ce dossier uniquement") : uiText("Also the folders in it", "Inclure les sous-dossiers")}</button></div>`;
    if (F.err) return `${head}<div class="mv-note mv-err">${esc(F.err)}</div></div>`;
    if (!F.scenes) return `${head}<div class="mv-note">${spin}${uiText("Reading the folder's scenes…", "Lecture des scènes du dossier…")}</div></div>`;
    const n = folderCounts(F.cands, S.look, F.scenes);
    const chip = (k, text, cls) => (n[k] ? `<span class="mv-rc${cls ? ` ${cls}` : ""}"><b>${fmtN(n[k])}</b> ${text}</span>` : "");
    const ready = F.cands.filter((c) => pileOf(statusOf(c)) === "ready");
    const lookable = F.cands.filter((c) => candidateState(c) !== "done").length;
    const bar = L && L.on
      ? `<div class="mv-line">${spin}<span>${uiText("Looking up", "Recherche de")} ${fmtN(L.done + 1)} of ${fmtN(L.total)}${L.now ? `: ${esc(L.now)}` : ""}</span><span class="mv-grow"></span>
          <button class="mv-btn mv-sm" data-act="fstop" ${L.stop ? "disabled" : ""}>${L.stop ? uiText("Stopping…", "Arrêt…") : uiText("Stop", "Arrêter")}</button></div>
        <div class="mv-track"><i style="width:${L.total ? Math.round((L.done / L.total) * 100) : 0}%"></i></div>`
      : `<div class="mv-line"><button class="mv-btn mv-pri" data-act="flook" ${n.todo && !runActive() ? "" : "disabled"}>${ic("search")} ${uiText("Look up", "Rechercher")} ${plural(n.todo, "movie")}</button>
          ${lookable > n.todo ? `<button class="mv-link" data-act="flookagain">${uiText("Look them all up again", "Tout rechercher à nouveau")}</button>` : ""}
          ${ready.length ? `<button class="mv-btn" data-act="freadysheet" ${runActive() ? "disabled" : ""}>${ic("check")} ${uiText("Make the", "Créer les")} ${plural(ready.length, "movie")} ${uiText("found…", "trouvés…")}</button>` : ""}
          ${L && L.endedAt ? `<span class="mv-muted">${L.stop ? uiText("Stopped", "Arrêté") : uiText("Done", "Terminé")}${L.failed ? `, ${fmtN(L.failed)} failed` : ""}.</span>` : ""}</div>
        <div class="mv-note">${esc(fmtMins(n.todo * (S.setup && S.setup.tpdbKey ? 8 : 4)).replace(/^a/, "A"))}${uiText(", in this tab: closing it stops the look-ups.", ", dans cet onglet. Sa fermeture interrompt les recherches.")}</div>`;
    return `${head}<div class="mv-rcs">${chip("ready", "found", "mv-c-gr")}${chip("pick", uiText("need a pick", "à départager"), "mv-c-ye")}${chip("notfound", uiText("not found", "introuvables"))}${chip("todo", uiText("not looked up", "non recherchés"))}${chip("done", uiText("made already", "déjà créés"))}
        <span class="mv-rc"><b>${fmtN(n.scenes)}</b> ${n.scenes === 1 ? "scene" : "scenes"} here${n.covered < n.scenes ? `, ${fmtN(n.scenes - n.covered)} ${uiText("in no movie (no name to look up)", "sans film identifié (aucun nom à rechercher)")}` : ""}</span></div>
      ${bar}</div>
      ${F.cands.length ? F.cands.filter((c) => candidateState(c) !== "done").concat(F.cands.filter((c) => candidateState(c) === "done")).slice(0, F.shown).map(candCard).join("") : !F.scenes.length ? emptyHtml(uiText("No scenes in this folder.", "Aucune scène dans ce dossier."), F.under ? uiText("Nor in the folders in it.", "Ni dans ses sous-dossiers.") : uiText("It may hold pictures or other files; Also the folders in it looks below it.", "Ce dossier peut contenir des images ou d’autres fichiers. Essaie d’inclure les sous-dossiers.")) : emptyHtml(uiText("Nothing to look up here.", "Rien à rechercher ici."), uiText("These scenes have no movie link, no “Scene 3” in their names, and the folder's name says no movie.", "Aucun lien ni numéro de scène dans les noms. Le nom du dossier ne précise pas le film."))}
      ${F.cands.length > F.shown ? `<button class="mv-btn mv-more" data-act="fcmore">${uiText("Show", "Afficher")} ${fmtN(Math.min(40, F.cands.length - F.shown))} more</button>` : ""}`;
  }

  function groupReviewCard(g,done){
    return `<div class="mv-card mv-line">
      <b>${esc(g.name)}</b><span class="mv-muted">${uiText("Existing movie","Film existant")} #${esc(String(g.id))} · ${plural(g.scenes?.length||0,"scene")}</span>
      <span class="mv-grow"></span>
      <a class="mv-link" href="${PAGE_PATH}?g=${encodeURIComponent(g.id)}">${uiText("Edit movie","Modifier la fiche")}</a>
      <button class="mv-btn mv-sm" data-act="group-review" data-id="${esc(String(g.id))}" data-back="${done?"no":"yes"}" ${runActive()||savingDone?"disabled":""}>${done?uiText("Reopen","Remettre à traiter"):uiText("Mark as done","Marquer comme fait")}</button>
    </div>`;
  }
  function renderFind() {
    if (!S.cands) return `<div data-a="finding">${findingHtml()}</div>`;
    const vis = S.cands.filter(visible);
    const closed=[], review=[];
    for(const g of S.groups||[]) (markedDone.has("review:"+g.id)?review:closed).push(g);
    const finished=S.cands.filter(c=>isMarked(c)&&!c.scenes.every(x=>x.inGroup));
    const doneView=S.filter==="manual";
    const counts = Object.fromEntries(FILTERS().map(([k]) => [k, vis.filter((c) => hitFor(c, k)).length]));
    const list = doneView?finished:vis.filter(filterHit);
    counts.all+=review.length;
    const cards=(doneView?closed:S.filter==="all"?review:[]).map(existing=>({existing}));
    const display=doneView?[...list,...cards]:[...cards,...list];
    const n = list.filter(ticked).length;
    return `<div data-a="flow">${!doneView && vis.length?flowHtml():""}</div>
      <div class="mv-sh mv-listh" role="heading" aria-level="2">${doneView?uiText("Done","Faits"):uiText("To review","À traiter")}</div>
      <div class="mv-intro">${doneView?uiText("No library changes. Reopen an item to review it again.","Aucune modification de la bibliothèque. Remets un film à traiter pour le réexaminer."):uiText("From movie links and file names like “Movie - Scene 3”. Open one to see what it would get, pick the right match, or change the scene numbers.", "Recherche par liens et noms de fichiers comme « Film - Scene 3 ». Ouvre une fiche pour vérifier les données, choisir la correspondance ou modifier les numéros.")}</div>
      <div class="mv-tbar" data-a="list"><button class="mv-chip${doneView?" on":""}" data-filter="manual">✓ ${uiText("Done","Faits")} ${finished.length+closed.length}</button>${FILTERS().map(([k, l]) => counts[k] || k === "all" ? `<button class="mv-chip${S.filter === k ? " on" : ""}" data-filter="${k}">${l} ${fmtN(counts[k])}</button>` : "").join("")}
        <span class="mv-grow"></span>
        <button class="mv-link" ${doneView?"hidden":""} data-act="tickall">${uiText("tick all", "tout cocher")}</button><button class="mv-link" ${doneView?"hidden":""} data-act="ticknone">${uiText("none","aucun")}</button></div>
      ${display.length ? display.slice(0, S.shown).map(x=>x.existing?groupReviewCard(x.existing,doneView):candCard(x)).join("") : emptyHtml(uiText("Nothing here.", "Aucun résultat."), uiText("Another filter shows the rest.", "Essaie un autre filtre."))}
      ${display.length > S.shown ? `<button class="mv-btn mv-more" data-act="more">${uiText("Show", "Afficher")} ${fmtN(Math.min(40, display.length - S.shown))} ${uiText("more","de plus")}</button>` : ""}
      ${!doneView && list.length ? `<div class="mv-apply" role="navigation" aria-label="${uiText("Ticked movies", "Films cochés")}"><span class="mv-muted">${plural(n, "movie")} ticked</span>${statHtml(S.stat)}
        <button class="mv-btn" data-act="make" ${S.busy || runActive() || !n ? "disabled" : ""}>${ic("check")} ${uiText("Make", "Créer")} ${fmtN(n)} ${uiText("ticked…", "cochés…")}</button></div>` : ""}`;
  }
  // Feedback for what was done on Find (a pick) has its own place in the
  // list's sticky bar, never over a button (Galleries Toolkit 0.3.0, the
  // user: the floating notice sat on top of the buttons).
  function statHtml(st) {
    return `<span class="mv-stat${st ? ` mv-s-${st.kind}` : ""}" role="status" aria-live="polite">${st ? `<span>${esc(st.text)}</span>${st.fn ? `<button class="mv-link" data-act="statfn">${uiText("Undo", "Annuler")}</button>` : ""}` : ""}</span>`;
  }
  function drawStat() { const el = pageEl && pageEl.querySelector(".mv-apply .mv-stat"); if (el) el.outerHTML = statHtml(S.stat); }
  let statTimer = 0;
  function findStatus(text, kind, fn) {
    clearTimeout(statTimer);
    S.stat = { text, kind: kind || "info", fn: fn || null };
    if (pageEl && pageEl.querySelector(".mv-apply")) drawStat(); else noteMsg(text, kind === "error", fn ? { label: uiText("Undo", "Annuler"), fn } : null);
    statTimer = setTimeout(() => { S.stat = null; drawStat(); }, toastSpec(kind, !!fn).ms);
  }
  // Two channels (audit T2, 2026-11-03): a result the user just caused is
  // the toast (with Undo when there is one), only an error that must stay is
  // the card above the page (S.msg). A long result stays 8 s.
  function noteMsg(text, err, btn) {
    if (err) { S.msg = text; render(); return; }
    showToast(text, "done", btn, String(text).length > 100 ? 8000 : undefined);
    render();
  }
  // THEME: an empty state is a raised card, one bold line and one muted
  // line; loading is "Reading your …" over Insights' thin sliding bar.
  const emptyHtml = (bold, muted) => `<div class="mv-card mv-empty"><b>${esc(bold)}</b>${muted ? `<span>${esc(muted)}</span>` : ""}</div>`;
  const loadingHtml = (text) => `<div class="mv-load"><span data-a="reading">${esc(text)}</span><div class="mv-lbar"><i></i></div></div>`;
  const tog = (k, on, label, disabled) => `<button class="mv-tog${on ? " on" : ""}" data-tog="${k}" ${disabled ? "disabled" : ""}><i></i>${label}</button>`;

  function candCard(c) {
    const marked=isMarked(c);
    const toggle=`<button class="mv-btn mv-sm" data-act="manual-done" data-key="${esc(c.key)}" data-mark="${marked?"no":"yes"}" ${runActive()||savingDone?"disabled":""}>${marked?uiText("Reopen","Remettre à traiter"):uiText("Mark as done","Marquer comme fait")}</button>`;
    if(marked)return `<div class="mv-card mv-line"><b>✓ ${esc(c.title)}</b><span class="mv-muted">${c.scenes.length} ${uiText("scene(s)","scène(s)")}</span><span class="mv-grow"></span>${toggle}</div>`;
    const st = candidateState(c), open = S.open.has(c.key), r = S.look.get(c.key);
    const on = ticked(c);
    const full = c.scenes.find((x) => durOf(x.scene) >= FULL_SEC);
    const editions=(r?.choices||[]).filter(x=>x.src!=="tpdb_scene" && x.base>=.9 && x.duration);
    const excerpt=editions.some(x=>x.likelyExcerpt) && !editions.some(x=>Math.abs(durOf(full?.scene||{})-x.duration)<=x.duration*.05);
    const preview=r?.state==="ok"?editionData(c,r).d:null;
    const cover=preview?.front_image==="1"?null:preview?.front_image;
    const name=preview?.name||c.title;
    const total = r && r.state === "ok" && r.movie && r.movie.scenes.length;
    const sub = [total && total >= c.scenes.length ? `${fmtN(c.scenes.length)} of ${fmtN(total)} scenes` : plural(c.scenes.length, "scene"),
      full ? `${excerpt?uiText("likely excerpt,", "extrait probable,"):uiText("long file to check,", "fichier long à vérifier,")} ${fmtLong(durOf(full.scene))}` : "", c.studios.slice(0, 2).join(", "),
      preview?.date ? String(preview.date).slice(0, 4) : ""].filter(Boolean).map(esc).join(" · ");
    return `<div class="mv-card mv-cand${on ? "" : " off"}">
      <div class="mv-crow" data-open="${esc(c.key)}">
        <button class="mv-box" data-tick="${esc(c.key)}" aria-label="${on ? uiText("Untick", "Décocher") : uiText("Tick", "Cocher")}">${on ? ic("check") : ""}</button>
        <div class="mv-cov">${cover ? `<img src="${esc(cover)}" alt="" loading="lazy">` : ic("film")}</div>
        <div class="mv-cmain"><div class="mv-ctitle"><b>${esc(name)}</b>${badge(c)}
          ${st === "add" ? `<span class="mv-pill mv-acc">${uiText("adds to your", "ajoute à")} ${esc(c.group.name)}</span>` : ""}</div>
          <div class="mv-csub">${sub}</div></div>
        ${st==="done"?"":toggle}
        <span class="mv-more2">${r && r.state === "busy" ? uiText("Searching…", "Recherche en cours…") : open ? uiText("Close", "Fermer") : statusOf(c) === "pick" ? uiText("Choose", "Choisir") : uiText("Review", "Examiner")}</span>
        <button class="mv-tx${open ? " open" : ""}" aria-expanded="${open ? "true" : "false"}" aria-label="${open ? uiText("Hide", "Masquer") : statusOf(c) === "pick" ? uiText("Choose a match for", "Choisir une correspondance pour") : uiText("Review", "Vérifier")} ${esc(name)}">${ic("chev")}</button>
      </div>
      ${open ? candDetail(c, r) : ""}</div>`;
  }

  // Review only. Nothing writes until the user confirms one scene.
  const castBusy = new Set();
  const castReceipt = id => "Movies.cast.v1." + id;
  function lastCast(id) {
    try { return JSON.parse(localStorage.getItem(castReceipt(id)) || "null"); }
    catch (_) { return null; }
  }
  function castButtons(c, v, id) {
    const local = v.local?.[id];
    if (!local) return "";
    const action = (act, label) => '<button type="button" class="mv-link" data-act="' + act +
      '" data-key="' + esc(c.key) + '" data-scene="' + esc(id) + '">' + label + '</button>';
    const available = (v.options?.[id] || []).some(p => !local.performers.some(x => x.id === p.local));
    return '<br>' + (available ? action("cast-review", uiText("Review actresses…", "Valider les actrices…")) : "") +
      (lastCast(id) ? " " + action("cast-undo", uiText("Undo last addition", "Annuler le dernier ajout")) : "");
  }
  function castSnapshot(s) {
    return JSON.stringify([s.updated_at, s.files.map(f => String(f.id || f)).sort(), s.performers.map(p => p.id).sort()]);
  }
  async function castRead(id) {
    const d = await gql("query($id:ID!){findScene(id:$id){id updated_at files{id} performers{id name}}}", {id});
    if (!d.findScene) throw Error(uiText("Scene not found.", "Scène introuvable."));
    return d.findScene;
  }
  async function castWrite(id, before, ids, mode) {
    const current = await castRead(id);
    if (castSnapshot(current) !== castSnapshot(before)) throw Error(uiText("Scene changed. Check again.", "Scène modifiée. Relance la vérification."));
    const expected = new Set(current.performers.map(p => p.id));
    for (const pid of ids) {
      if (mode === "ADD") {
        if (expected.has(pid)) throw Error(uiText("Performer already linked.", "Actrice déjà associée."));
        expected.add(pid);
      } else if (mode !== "REMOVE" || !expected.delete(pid)) throw Error(uiText("Link not found.", "Association absente."));
    }
    const d = await gql("mutation($i:BulkSceneUpdateInput!){bulkSceneUpdate(input:$i){id}}",
      {i:{ids:[id], performer_ids:{ids,mode}}});
    const after = await castRead(id);
    if (d.bulkSceneUpdate?.[0]?.id !== id || after.performers.length !== expected.size ||
        after.performers.some(p => !expected.has(p.id))) throw Error(uiText("Check this update in Stash.", "Mise à jour à vérifier dans Stash."));
    return after;
  }
  async function resolveCast(p) {
    if (p.local) {
      const r = await gql("query($id:ID!){findPerformer(id:$id){id name}}", {id:p.local});
      if (r.findPerformer?.name !== p.name) throw Error(uiText("Record changed. Check again.", "Fiche modifiée. Relance la vérification."));
      return p.local;
    }
    if (p.hint || !p.remote_site_id || !p.endpoint || !["FEMALE","TRANSGENDER_FEMALE"].includes(p.gender))
      throw Error(uiText("Creation not verified.", "Création non vérifiée."));
    const d = await gql("query($q:String!){findPerformers(filter:{q:$q,per_page:1}){count}}", {q:p.name});
    if (d.findPerformers.count) throw Error(uiText("Possible existing record. Check again.", "Fiche existante possible. Relance la vérification."));
    const r = await gql("mutation($i:PerformerCreateInput!){performerCreate(input:$i){id}}",
      {i:{name:p.name,gender:p.gender,stash_ids:[{endpoint:p.endpoint,stash_id:p.remote_site_id}]}});
    return r.performerCreate.id;
  }
  function chooseCast(id, local, options) {
    return new Promise(resolve => {
      const dlg = document.createElement("dialog");
      dlg.style.cssText = "background:#172331;color:#edf4fa;border:1px solid #618295;border-radius:12px;padding:24px;width:min(460px,92vw);max-height:88vh;overflow:auto";
      dlg.innerHTML = `<form method="dialog"><h4>${uiText("Scene", "Scène")} ` + esc(id) + ` ${uiText("· Actresses", "· Actrices")}</h4><p>${uiText("Already linked ·", "Déjà associés ·")} ` +
        esc(local.performers.map(p => p.name).join(", ") || "aucun") + '</p>' +
        options.map((p,i) => '<label style="display:block;padding:9px 0"><input type="checkbox" value="' + i + '"> ' +
          esc(p.name) + ' · ' + (p.local ? "fiche " + esc(p.local) : uiText("CREATE PROFILE", "CRÉER LA FICHE")) +
          '<br><small>' + (p.hint ? uiText("Inferred only. Verify the identity before selecting.", "Déduction uniquement. Vérifie son identité avant de cocher.") : esc(p.source) + uiText(" · exact fingerprint", " · empreinte exacte")) +
          '</small></label>').join("") +
        `<p style="font-size:13px">${uiText("Only checked entries will be added. Undo removes links and keeps the created profiles.", "Seules les cases cochées seront ajoutées. Annuler un ajout retire les liens, sans supprimer les fiches créées.")}</p>` +
        `<button type="submit" class="btn btn-secondary" value="cancel">${uiText("Close", "Fermer")}</button> ` +
        `<button type="submit" class="btn btn-primary" value="ok" disabled>${uiText("Continue", "Continuer")}</button></form>`;
      dlg.onchange = () => { dlg.querySelector('[value="ok"]').disabled = !dlg.querySelector("input:checked"); };
      dlg.onclose = () => {
        const picked = [...dlg.querySelectorAll("input:checked")].map(x => options[Number(x.value)]);
        dlg.remove();
        resolve(dlg.returnValue === "ok" ? picked : []);
      };
      document.body.appendChild(dlg);
      dlg.showModal();
    });
  }
  async function castAction(c, v, id, undo) {
    if (castBusy.has(id) || !v?.local?.[id] || !c.scenes.some(x => String(x.id) === id)) return;
    castBusy.add(id);
    try {
      const before = await castRead(id);
      const old = lastCast(id);
      const key = castReceipt(id);
      if (undo) {
        if (!old || old.after !== castSnapshot(before)) throw Error(uiText("Scene changed. Undo blocked to preserve your changes.", "La scène a changé. Annulation bloquée pour préserver tes modifications."));
        if (!window.confirm(uiText("Scene ", "Scène ") + id + uiText(" · Remove only the links to ", " · Retirer uniquement les associations de ") + old.names.join(", ") + " ?")) return;
        v.local[id] = await castWrite(id, before, old.ids, "REMOVE");
        localStorage.removeItem(key);
      } else {
        if (castSnapshot(before) !== castSnapshot(v.local[id])) throw Error(uiText("Run the check again to continue.", "Relance la vérification avant de continuer."));
        const options = (v.options?.[id] || []).filter(p => !before.performers.some(x => x.id === p.local));
        const picked = await chooseCast(id, before, options);
        if (!picked.length) return;
        const names = picked.map(p => p.name);
        const summary = picked.map(p => p.name + (p.hint ? uiText(" (inferred)", " (déduction)") : "") + (!p.local ? uiText(" (create profile)", " (créer la fiche)") : "")).join(", ");
        if (!window.confirm(uiText("Scene ", "Scène ") + id + uiText(" · Add ", " · Ajouter ") + summary + uiText(" ? Existing links will be kept.", " ? Les associations existantes seront conservées."))) return;
        localStorage.setItem(key + ".test", "1");
        localStorage.removeItem(key + ".test");
        if (castSnapshot(await castRead(id)) !== castSnapshot(before)) throw Error(uiText("Scene changed. Check again.", "Scène modifiée. Relance la vérification."));
        const ids = [];
        for (const p of picked) ids.push(await resolveCast(p));
        const after = await castWrite(id, before, ids, "ADD");
        localStorage.setItem(key, JSON.stringify({ids,names,after:castSnapshot(after)}));
        v.local[id] = after;
      }
      const row = c.scenes.find(x => String(x.id) === id);
      row.scene.performers = v.local[id].performers;
      S.msg = uiText("Scene ", "Scène ") + id + (undo ? uiText(" · Addition undone.", " · Ajout annulé.") : uiText(" · Cast updated.", " · Distribution mise à jour."));
    } catch (e) {
      window.alert((e.message || uiText("Validation failed.", "Échec de la validation.")) + uiText(" Check the scene and any new profiles before retrying.", " Vérifie la scène et les éventuelles nouvelles fiches avant de réessayer."));
    } finally { castBusy.delete(id); render(); }
  }
  const reviews = new Map();
  function runReview(c,r,auto=false) {
    const key=reviewKey(c,r), url=editionLink(c,r);
    if(reviews.get(key)?.busy || (auto && (reviews.has(key) || !/^https:\/\/theporndb\.net\/scenes\//.test(url) ||
       c.scenes.length<2 || c.scenes.length>12))) return;
    reviews.set(key,{busy:true}); render();
    return serverOp("editionReview",{ids:JSON.stringify(c.scenes.map(x=>String(x.id))),url})
      .then(v=>reviews.set(key,v?.rows?v:{error:uiText("Response unavailable.", "Réponse indisponible.")}))
      .catch(e=>reviews.set(key,{error:e.message || uiText("Check failed.", "Échec de la vérification.")}))
      .finally(render);
  }

  function sceneInfo(c,v,id) {
    const m=v.metadata?.[id];
    if(!m) return "";
    const links=m.links.map(u=>`<a href="${esc(u)}" target="_blank" rel="noreferrer">${u.includes("stashdb.org")?"StashDB":"TPDB"}</a>`).join(" · ");
    return `<div class="mv-sc-meta"><b>${esc(m.title)}</b> · ${esc(m.date)} · ${esc(m.studio)}
      ${m.studio && !m.studioId?uiText(" (studio to match)", " (studio à rapprocher)"):""}
      <div>${links} ${m.cross?uiText(" · TPDB matched by title, studio and cast", " · TPDB recoupé par titre, studio et distribution"):""}
      ${m.unavailable?uiText(" · Cross-check unavailable", " · Recoupement indisponible"):""}</div>
      ${m.remoteDuration?`<small>${uiText("TPDB version ·", "Version TPDB ·")} ${fmtLong(m.remoteDuration)} ${uiText("· local duration kept", "· durée locale conservée")}</small>`:""}
      <details><summary>${uiText("Synopsis and thumbnail", "Synopsis et vignette")}</summary>
      ${m.poster?`<img loading="lazy" referrerpolicy="no-referrer" style="max-width:min(100%,240px)" src="${esc(m.poster)}" alt="Vignette TPDB">`:""}
      <p>${esc(m.details || uiText("No synopsis", "Synopsis absent"))}</p></details>
      ${m.strong?`<button class="mv-link" data-act="scene-meta" data-key="${esc(c.key)}" data-scene="${esc(id)}">${uiText("Enrich this scene…", "Enrichir cette scène…")}</button>`:""}</div>`;
  }

  function sceneFields(m,s) {
    const fields=[];
    for(const [key,label] of [["title",uiText("Title", "Titre")],["date","Date"],["details","Synopsis"]])
      if(!s[key] && m[key]) fields.push([key,label+" · "+m[key],m[key]]);
    if(!s.studio && m.studioId) fields.push(["studio_id","Studio · "+m.studio,m.studioId]);
    const old=s.stash_ids||[], ids=m.ids.filter(x=>!old.some(y=>y.endpoint===x.endpoint));
    if(ids.length) fields.push(["stash_ids",uiText("IDs verified by both fingerprints · ", "Identifiants par double empreinte · ")+ids.map(x=>x.endpoint).join(", "),old.concat(ids)]);
    const links=m.links.filter(u=>!(s.urls||[]).some(z=>z===u || z.startsWith(u.split("/scenes/")[0]+"/scenes/")));
    if(links.length) fields.push(["urls",uiText("Add links · ", "Ajouter les liens · ")+links.join(", "),(s.urls||[]).concat(links)]);
    if(m.poster) fields.push(["cover_image",uiText("Replace current thumbnail with TPDB image", "Remplacer la vignette actuelle par celle de TPDB"),m.poster]);
    return fields;
  }

  async function enrichScene(c,v,id) {
    const m=v?.metadata?.[id];
    if(!m?.strong || castBusy.has(id) || !c.scenes.some(x=>String(x.id)===id)) return;
    castBusy.add(id);
    try {
      const read=async()=> (await gql("query($id:ID!){findScene(id:$id){id updated_at title details date urls studio{id name} stash_ids{endpoint stash_id} files{id} performers{id name}}}",{id})).findScene;
      const s=await read();
      if(!s || castSnapshot(s)!==castSnapshot(v.local[id])) throw Error(uiText("Scene changed. Check again.", "Scène modifiée. Relance la vérification."));
      if(m.ids.some(x=>s.stash_ids?.some(y=>y.endpoint===x.endpoint && y.stash_id!==x.stash_id)))
        throw Error(uiText("Conflicting ID. Check associations before enriching this scene.", "Identifiant en conflit. Vérifie les associations avant d’enrichir cette scène."));
      const fields=sceneFields(m,s);
      if(!fields.length) {window.alert(uiText("All fields are already filled in.", "Tous les champs sont déjà renseignés."));return;}
      const dlg=document.createElement("dialog");
      dlg.style.cssText="background:#172331;color:#edf4fa;border:1px solid #618295;border-radius:12px;padding:24px;width:min(620px,92vw);max-height:85vh;overflow:auto;overflow-wrap:anywhere";
      dlg.innerHTML=`<form method="dialog"><h4>${uiText("Scene #", "Scène #")}${esc(id)} · ${esc(m.title)}</h4><p>${uiText("Choose fields to save. Approve actresses separately.", "Choisis les champs à enregistrer. Les actrices se valident séparément.")}</p>
        ${fields.map(([k,label],i)=>`<label style="display:block;margin:12px 0"><input type="checkbox" value="${i}"> ${esc(label)}</label>`).join("")}
        <button class="btn btn-secondary" value="cancel">${uiText("Cancel", "Annuler")}</button> <button class="btn btn-primary" value="ok" disabled>${uiText("Save to Stash", "Enregistrer dans Stash")}</button></form>`;
      dlg.onchange=()=>{dlg.querySelector('[value="ok"]').disabled=!dlg.querySelector("input:checked");};
      document.body.appendChild(dlg);
      await new Promise(resolve=>{dlg.onclose=resolve;dlg.showModal();});
      dlg.remove();
      if(dlg.returnValue!=="ok")return;
      const input={id};
      for(const check of dlg.querySelectorAll("input:checked")){
        const [k,,value]=fields[Number(check.value)];input[k]=value;
      }
      if(Object.keys(input).length<2)return;
      if(JSON.stringify(await read())!==JSON.stringify(s)) throw Error(uiText("Scene changed. Check again.", "Scène modifiée. Relance la vérification."));
      const result=await gql("mutation($i:SceneUpdateInput!){sceneUpdate(input:$i){id}}",{i:input});
      if(result?.sceneUpdate?.id!==id) throw Error(uiText("Verify the update.", "Écriture à vérifier."));
      const after=await read();
      v.local[id]=after;
      const row=c.scenes.find(x=>String(x.id)===id);
      for(const k of ["title","date","urls","studio","stash_ids"]) row.scene[k]=after[k];
      S.msg=uiText("Metadata saved for scene #", "Métadonnées enregistrées pour la scène #")+id;
    } catch(e) {window.alert(e.message || uiText("Update failed.", "Échec de la mise à jour."));}
    finally {castBusy.delete(id);render();}
  }

  function editionLink(c, r) {
    if (r.pick?.none) return "";
    const link = (r.pick && r.pick.url) || (c.links || []).find((l) => ["adm","tpdb"].includes(l.src))?.url;
    if (link) return link;
    const refs=(c.group?.urls||[]).filter(u=>/^https:\/\/theporndb\.net\/scenes\/[a-zA-Z0-9_-]+$/.test(u));
    if(refs.length===1)return refs[0];
    const likely=(r.choices||[]).filter((x,i)=>x.src==="tpdb_scene" && x.probable && !r.hidden?.has(i));
    if(likely.length===1 && !r.movie && !r.scraped) return likely[0].url;
    const good = (r.choices || []).filter((x) => ["adm","tpdb"].includes(x.src) && x.score >= 0.9);
    return good.length === 1 ? good[0].url : "";
  }
  function reviewKey(c, r) {
    return JSON.stringify([c.key, editionLink(c, r), c.scenes.map(x => String(x.id))]);
  }
  function reviewPanel(c, r, rows, order) {
    const url = editionLink(c, r);
    const v = reviews.get(reviewKey(c, r));
    if (!v) return "";
    if (v.busy) return '<span role="status">'+uiText("Checking…", "Vérification…")+'</span>';
    if (v.error) return '<div class="mv-note">'+esc(v.error)+'</div>';
    const side = (name) => {
      const dims = v.covers[name];
      return !dims ? uiText("not provided", "non fourni") : dims.length ? dims.join(" × ") + " px" : uiText("unverified link", "lien non vérifié");
    };
    const source = movieKeyOf(url);
    const cmp=v.comparison;
    const info = cmp ? `${cmp.verified}/${rows.length} ${uiText("scenes with both fingerprints ·", "scènes à double empreinte ·")} ${cmp.common}/${cmp.expected} ${uiText("movie performers found ·", "interprètes du film retrouvés ·")} ${cmp.extra} ${uiText("outside the record", "hors fiche")}` : source && ["adm","tpdb"].includes(source.src)
      ? esc(SRC_NAME[source.src]) + ' · ' + esc(source.key) + uiText(" · Front ", " · Recto ") + side("front") + uiText(" · Back ", " · Verso ") + side("back")
      : uiText("Fingerprint results · check each file’s cast.", "Résultats par empreintes · vérifie la distribution de chaque fichier.");
    const art = (v.art || []).filter(a => /^https:\/\//.test(a.url)).map(a =>
      '<a class="mv-link" target="_blank" rel="noopener noreferrer" href="' + esc(a.url) + '">' +
      esc(a.source) + (a.side === "front" ? uiText(" · Front ", " · Recto ") : uiText(" · Back ", " · Verso ")) + esc(a.size.join(" × ")) + ' px</a>').join(" · ");
    const lines = rows.map(x => {
      const hits = v.rows[x.id] || [];
      const hint = v.hypothesis?.scene === String(x.id);
      if (v.conflicts?.includes(String(x.id))) return `<span>${uiText("File", "Fichier")} ` + esc(String(x.id)) + `</span><span>${uiText("Multiple scenes for one fingerprint · check this cut", "Plusieurs scènes pour la même empreinte · vérifier le montage")}</span>`;
      const detail = hits.map(h => esc(h.names.join(", ")) + " (" + esc(h.source) + ", " + esc(h.proof?.join(" + ").toUpperCase() || h.kind) + ")").join("<br>");
      return `<span>${uiText("Scene", "Scène")} ` + esc(String(order.get(x.id) || x.n || x.id)) + "</span><span>" +
        (detail || (hint ? esc(v.hypothesis.name) + uiText(" · inferred, needs confirmation", " · par déduction, à confirmer") : uiText("No exact fingerprint", "Aucune empreinte exacte"))) + sceneInfo(c,v,String(x.id)) + castButtons(c, v, String(x.id)) + "</span>";
    }).join("");
    return '<div class="mv-note">' + info + (art ? "<br>" + art : "") + (v.failed.length ? uiText(" · Unavailable ", " · Indisponible ") + esc(v.failed.join(", ")) : "") +
      '</div><div class="mv-facts">' + lines + `</div><div class="mv-note">${uiText("Confirm metadata and actresses separately. Undo only affects actress links.", "Validation séparée pour les métadonnées et les actrices. L’annulation concerne uniquement les associations d’actrices.")}</div>`;
  }
  function candDetail(c, r) {
    if (!r || r.state === "busy") return `<div class="mv-cbody mv-muted">${uiText("Searching…", "Recherche en cours…")}</div>`;
    if (r.state === "err") return `<div class="mv-cbody mv-err">${esc(r.err)} <button class="mv-link" data-relook="${esc(c.key)}">${uiText("try again", "réessayer")}</button></div>`;
    const {d} = editionData(c,r);
    if (!S.order.has(c.key)) S.order.set(c.key, sceneOrder(c, r.movie));
    const order = S.order.get(c.key);
    const miss = missingScenes(c, r.movie, order);
    const rows = c.scenes.slice().sort((a, b) => order.get(a.id) - order.get(b.id));
    const fact = (k, v) => (v ? `<span>${k}</span><span>${esc(v)}</span>` : "");
    const total = r.movie && r.movie.scenes.length;
    return `<div class="mv-cbody">
      ${nameBlock(c, r)}
      ${reviewPanel(c, r, rows, order)}
      <div class="mv-facts">${fact("Date", d.date)}${fact("Studio", d.studio_name + (d.studio_name && !d.studio_id ? uiText(" (not in your Stash)", " (absent de Stash)") : ""))}
        ${fact(uiText("Director", "Réalisation"), d.director)}${fact(uiText("Length", "Durée"), d.duration ? fmtLong(d.duration) : "")}${fact("Synopsis", d.synopsis.length > 260 ? `${d.synopsis.slice(0, 260)}…` : d.synopsis)}
        ${d.tag_ids.length || d.parked_tags.length ? `<span>${uiText("Tags", "Étiquettes")}</span><span>${d.tag_ids.length ? plural(d.tag_ids.length, "tag") : ""}${d.parked_tags.length
          ? `<span class="mv-muted">${d.tag_ids.length ? " · " : ""}${esc(d.parked_tags.join(", "))} ${uiText("left out (parked in Tags Toolkit)", "ignorés (mis de côté dans Tags Toolkit)")}</span>` : ""}</span>` : ""}</div>
      ${r.notes && r.notes.length ? `<div class="mv-note">${esc(r.notes.join(" · "))}</div>` : ""}
      ${!r.scraped && !r.movie && !(r.choices || []).length ? `<div class="mv-note">${uiText("No record found. Only title and links will be kept.", "Aucune fiche trouvée. Seuls le titre et les liens seront conservés.")}</div>` : ""}
      ${shortFile(c, d) ? `<div class="mv-note mv-warnt">${uiText("File", "Fichier")} ${fmtLong(durOf(shortFile(c, d).scene))}${uiText(", movie", ", film")} ${fmtLong(d.duration)}. ${uiText("This looks like one scene.","Il s’agit probablement d’une scène isolée.")}</div>` : ""}
      <div class="mv-sh">${total && total >= c.scenes.length ? `${fmtN(c.scenes.length)} of ${fmtN(total)} scenes` : plural(c.scenes.length, "scene")}${total && total < c.scenes.length ? ` ${uiText("(ThePornDB lists", "(ThePornDB indique")} ${fmtN(total)})` : ""}${c.group ? ` · ${plural(c.scenes.filter((x) => x.inGroup).length, "is", "are")} ${uiText("in it already", "déjà associées")}` : ""}
        <span class="mv-muted">${uiText("· numbers are their order in the movie", "· les numéros indiquent l’ordre des scènes")}</span></div>
      ${rows.map((x) => `<div class="mv-srow"><input class="mv-num" data-num="${esc(c.key)}|${esc(x.id)}" value="${order.get(x.id)}" inputmode="numeric" aria-label="${uiText("Scene number", "Numéro de scène")}">
        <a class="mv-sname" href="/scenes/${esc(x.id)}" data-go="/scenes/${esc(x.id)}">${esc(x.scene.title || (x.scene.files[0] && x.scene.files[0].basename) || `${uiText("Scene", "Scène")} ${x.id}`)}</a>
        ${x.inGroup ? `<span class="mv-pill">${uiText("in it", "associée")}</span>` : ""}<span class="mv-tc">${durOf(x.scene) ? fmtTime(durOf(x.scene)) : ""}</span></div>`).join("")}
      ${miss.map((x) => `<div class="mv-srow mv-miss"><span class="mv-num">${x.n}</span><span class="mv-sname">${esc(x.title || `${uiText("Scene", "Scène")} ${x.n}`)}${x.performers.length ? ` · ${esc(x.performers.join(", "))}` : ""}</span><span class="mv-pill">${uiText("not in your library", "absente de la bibliothèque")}</span></div>`).join("")}
      <div class="mv-line mv-cfoot">${c.byName ? `<span class="mv-note">${uiText("Matched by file name only. Tick it if these are one movie.", "Nom de fichier uniquement. Coche si les scènes appartiennent au même film.")}</span>` : ""}
        <span class="mv-grow"></span><button class="mv-link" data-relook="${esc(c.key)}">${uiText("Search again", "Relancer la recherche")}</button>
        <button class="mv-btn mv-sm" data-makeone="${esc(c.key)}" ${runActive() ? "disabled" : ""}>${c.group ? uiText("Add to group…", "Ajouter au groupe…") : uiText("Create movie…", "Créer le film…")}</button></div></div>`;
  }

  // How a movie was found by name, or the closest few to pick from.
  const editionFields = () => ({name:uiText("Title", "Titre"),date:"Date",studio_name:"Studio",duration:uiText("Duration", "Durée"),director:uiText("Director", "Réalisation"),front_image:uiText("Front", "Recto"),back_image:uiText("Back", "Verso"),synopsis:"Synopsis"});
  const artField = k => k === "front_image" || k === "back_image";
  function editionData(c,r) {
    const d = mergeDetails(c.title, linksOf(c,r.pick), r.scraped, r.movie, S.parked);
    const sources = {};
    if (r.scraped) sources.scraped = mergeDetails("",[],r.scraped,null,S.parked);
    if (r.scraped?.studio?.name && !r.scraped.studio.stored_id && lc(r.scraped.studio.name)!==lc(r.movie?.studio)) d.studio_id=null;
    if (r.movie) sources.movie = mergeDetails("",[],null,r.movie,S.parked);
    if (r.extra) sources.extra = mergeDetails("",[],r.extra.scraped,r.extra.movie,S.parked);
    for (const [key,id] of Object.entries(r.fields || {})) {
      if (!sources[id]?.[key]) continue;
      d[key] = sources[id][key];
      if (key === "studio_name") d.studio_id = sources[id].studio_id;
    }
    return {d,sources};
  }
  function editionPanel(c,r) {
    const {d,sources} = editionData(c,r), g=c.group;
    const names = {scraped:SRC_NAME[movieKeyOf(r.scraped?.urls?.[0])?.src] || uiText("Stash scraper", "Scraper Stash"),movie:r.movie?.sceneSource?SRC_NAME.tpdb_scene:"ThePornDB",extra:uiText("Other edition · ", "Autre édition · ")+(SRC_NAME[r.extra?.src] || "")};
    const ids=Object.keys(sources), key=esc(c.key);
    const hint=r.compareNote ? '<p role="status" class="mv-note">'+esc(r.compareNote)+'</p>' : "";
    if (!ids.length) return hint;
    const display=(k,v)=>k==="duration"?fmtLong(v):artField(k)?(v==="1"?uiText("Available · no cached preview", "Disponible · aperçu en cache indisponible"):`<img loading="lazy" referrerpolicy="no-referrer" src="${esc(v)}" alt="${editionFields()[k]}">`):esc(v);
    const summary=[];
    const rows=Object.entries(editionFields()).map(([k,label])=>{
      const locked=g && (k==="name" || (k==="studio_name"?g.studio:artField(k)?hasCover(g[k+"_path"]):g[k]));
      if (locked || !ids.some(id=>sources[id][k])) return "";
      const chosen=r.fields?.[k] || ids.find(id=>sources[id][k] && sources[id][k]===d[k]);
      if (chosen && d[k] && (!g || k!=="studio_name" || d.studio_id)) {
        summary.push(`<li><strong>${label}</strong> · ${esc(names[chosen])} · ${artField(k)?uiText("Cover selected", "Jaquette sélectionnée"):display(k,d[k])}</li>`);
      }
      return `<div class="mv-field"><b>${label}</b>${ids.map(id=>{
        const v=sources[id][k], active=id===chosen;
        return v?`<button type="button" data-edition="${key}" data-field="${k}" data-source="${id}" aria-pressed="${active}"><small>${active?"✓ ":""}${esc(names[id])}</small>${display(k,v)}</button>`:'<span class="mv-muted">—</span>';
      }).join("")}</div>`;
    }).join("");
    if (!rows) return hint;
    const recap=`<details class="mv-recap"><summary>${uiText("Preview selected fields ·", "Aperçu des champs retenus ·")} ${summary.length}</summary><ul>${summary.join("")}</ul></details>`;
    const cached=["front_image","back_image"].some(k=>r.scraped?.[k]==="1");
    const reload=cached?`<button class="mv-link" data-edition="${key}" data-art="1" ${r.loadingExtra?"disabled":""}>${uiText("Show covers", "Afficher les jaquettes")}</button>`:"";
    if(ids.length===1 && !r.extra) return hint+reload+recap;
    return hint+`<section class="mv-compare" style="--cols:${ids.length}"><div class="mv-line"><b>${uiText("Choose metadata", "Choisir les métadonnées")}</b>${reload}<span class="mv-grow"></span><button class="mv-link" data-edition="${key}" data-reset="1">${uiText("Reset", "Réinitialiser")}</button></div>
      <p class="mv-muted">${g?uiText("Only empty fields are shown. ", "Seuls les champs vides sont proposés. "):""}${uiText("Click a value to keep it. Links and tags come from the primary record.", "Clique sur la valeur à garder. Les liens et les tags restent ceux de la fiche principale.")}</p>
      ${rows}<div class="mv-note">${uiText("Preview ·", "Aperçu ·")} ${[g?.name||d.name,g?.date||d.date,g?.studio?.name||d.studio_name].filter(Boolean).map(esc).join(" · ")}</div>${recap}</section>`;
  }
  function editionEvidence(c,x) {
    const rows=[c.group,...c.scenes.map(s=>s.scene)].filter(Boolean);
    const bits=[lc(c.title)===lc(x.title)?uiText("Exact title", "Titre exact"):uiText("Different title", "Titre différent")];
    for(const [label,v,get] of [["Studio",x.studio,s=>s.studio?.name],[uiText("Year", "Année"),String(x.date||"").slice(0,4),s=>s.date?.slice(0,4)]]) {
      const local=rows.map(get).filter(Boolean).map(lc);
      if(v && local.length) bits.push(label+(local.includes(lc(v))?" identique":uiText(" to check", " à vérifier")));
    }
    const cast=new Set(rows.flatMap(s=>(s.performers||[]).map(p=>lc(p.name))));
    if(cast.size && x.performers?.length) bits.push(uiText("Shared performers: ", "Interprètes en commun : ")+new Set(x.performers.map(p=>lc(p.name||p)).filter(n=>cast.has(n))).size);
    return bits.join(" · ");
  }
  async function changeEdition(t) {
    const {edition:key,field,source,compare}=t.dataset, r=S.look.get(key);
    if (!r || r.state!=="ok") return;
    if (t.dataset.ignore!=null || t.dataset.restore) {
      if(t.dataset.restore) r.hidden=null;
      else {
        const i=Number(t.dataset.ignore);
        (r.hidden ||= new Set()).add(i);
        if(r.extra?.url===r.choices[i]?.url){
          delete r.extra; delete r.compareNote;
          for(const k of Object.keys(r.fields||{})) if(r.fields[k]==="extra") delete r.fields[k];
        }
      }
      render(); return;
    }
    if (t.dataset.art) {
      const c=key.startsWith("g:")?groupCand(groupById(key.slice(2))):candOf(key);
      if(!c || r.loadingExtra) return;
      r.loadingExtra=true; r.compareNote=uiText("Loading covers…", "Chargement des jaquettes…"); render();
      try {
        const fresh=await serverOp("lookup",{cand:JSON.stringify(candPayloadOf(c,r.pick))});
        if(!fresh?.scraped || fresh.scraped.name!==r.scraped.name) throw Error();
        const sides=["front_image","back_image"].filter(k=>r.scraped[k]==="1");
        if(sides.some(k=>!fresh.scraped[k] || fresh.scraped[k]==="1")) throw Error();
        for(const k of sides) r.scraped[k]=fresh.scraped[k];
        r.compareNote="";
      } catch { r.compareNote=uiText("Covers unavailable. Search again.", "Jaquettes indisponibles. Relance la recherche."); }
      finally { r.loadingExtra=false; }
    } else if (t.dataset.search) {
      const c=key.startsWith("g:")?groupCand(groupById(key.slice(2))):candOf(key);
      if(!c || r.loadingExtra) return;
      r.loadingExtra=true; r.compareNote=uiText("Finding editions…", "Recherche des éditions…"); render();
      try {
        const response=await serverOp("lookup",{cand:JSON.stringify({...candPayloadOf(c,null),links:[]})});
        if(!response) throw Error();
        r.choices=response.choices||[]; r.hidden=null;
        S.showChoices.add(key);
        r.compareNote=r.choices.length?uiText("Select Compare to see an edition without replacing the record.", "Sélectionne Comparer pour consulter une édition sans remplacer la fiche."):uiText("No other editions found.", "Aucune autre édition trouvée.");
      } catch { r.compareNote=uiText("Search unavailable. Try again later.", "Recherche indisponible. Réessaie plus tard."); }
      finally { r.loadingExtra=false; }
    } else if (compare!=null) {
      const x=r.choices[Number(compare)], scene=x?.src==="tpdb_scene";
      const link=scene?{src:x.src,url:x.url}:movieKeyOf(x?.url);
      const c=key.startsWith("g:")?groupCand(groupById(key.slice(2))):candOf(key);
      if(!link || r.loadingExtra) return;
      r.loadingExtra=true; r.compareNote=uiText("Reading record…", "Lecture de la fiche…"); render();
      try {
        const response=await serverOp("lookup",{cand:JSON.stringify(scene?candPayloadOf(c,x):{title:x.title,links:[link],pick:x,scenes:[]})});
        const movie=scene||link.src==="tpdb"?response?.movie:null, scraped=scene||link.src==="tpdb"?null:response?.scraped;
        if(!movie && !scraped) throw Error();
        r.extra={movie,scraped,url:link.url,src:link.src};
        for(const k of Object.keys(r.fields||{})) if(r.fields[k]==="extra") delete r.fields[k];
        r.compareNote=uiText("Comparing with ", "Comparaison avec ")+x.title+" · "+(x.date||uiText("unknown date", "date inconnue"));
      } catch {r.compareNote=uiText("Record unavailable. Previous choices kept.", "Fiche indisponible. Les choix précédents sont conservés.");}
      finally {r.loadingExtra=false;}
    } else if(field) {
      (r.fields ||= {})[field]=source;
    } else r.fields={};
    render();
    if(field) Array.from(pageEl.querySelectorAll("[data-edition]")).find(b=>b.dataset.edition===key && b.dataset.field===field && b.dataset.source===source)?.focus({preventScroll:true});
  }

  function castClues(proof) {
    if(!proof?.known)return "";
    if(!proof.available)return "<small>"+uiText("Cast unavailable","Distribution indisponible")+"</small>";
    const hits=proof.matches;
    const comparisons=(proof.pairs||[]).map(r=>{
      const studio=r.sameStudio===true?uiText("Same studio","Même studio"):r.sameStudio===false?uiText("Different studio","Studio différent"):uiText("Studio unknown","Studio inconnu");
      const status=(r.origin==="StashDB"?"StashDB · ":"")+(r.unique?uiText("Strong clue","Indice fort"):uiText("Check match","À vérifier"));
      return '<div class="'+(r.unique?"":"mv-caution")+'"><b>'+status+' · #'+esc(r.local)+'</b><br>'+esc(r.people.join(", "))+' · '+esc(r.title)+'<br>'+esc(studio)+' · '+esc(r.studio||"")+'<br>'+fmtLong(r.seconds)+' · Δ '+esc(String(r.delta))+' s</div>';
    });
    const summary=comparisons.length?comparisons[0]+(comparisons.length>1?'<details><summary>'+uiText("Other comparisons","Autres comparaisons")+' ('+(comparisons.length-1)+')</summary>'+comparisons.slice(1).join("")+'</details>' :"" ):"";
    const lines=hits.map(p=>{
      const via=p.via==="id"?"TPDB ID":p.via==="alias"?"Alias":uiText("Name","Nom");
      const refs=p.scenes.map(s=>esc(s.title||uiText("Listed scene","Scène référencée"))+(s.duration?" · "+fmtLong(s.duration):""));
      const local=p.local.filter(id=>/^\d+$/.test(id)).map(id=>'<a href="/scenes/'+id+'" target="_blank" rel="noopener">#'+id+'</a>').join(", ");
      return '<div><b>'+esc(p.name)+'</b> · '+via+(local?' · Stash '+local:'')+'<br>'+(refs.join("<br>")||uiText("Movie credit only","Crédit du film uniquement"))+'</div>';
    });
    if(!hits.length)return '<small class="mv-caution">'+uiText("No shared performer listed","Aucun interprète commun indiqué")+'</small>';
    return '<div class="mv-cast-clues"><small>'+uiText("Local cast","Distribution locale")+' · '+hits.length+'/'+proof.known+'</small>'+summary+lines[0]+(hits.length>1?'<details><summary>+ '+(hits.length-1)+'</summary>'+lines.slice(1).join("")+'</details>':"")+'</div>';
  }
  function nameBlock(c, r) {
    const p = r.pick, ch = r.choices || [];
    const open = S.showChoices.has(c.key);
    const linked=c.links.length>0 && !!(r.movie || r.scraped);
    const label=p?.none?uiText("No match selected", "Aucune proposition retenue"):p?(p.auto?uiText("Automatic suggestion", "Proposition automatique"):uiText("Selected edition", "Édition retenue"))+" · "+p.title:ch.length?uiText("Compare editions", "Comparer les éditions"):"";
    const head=label?`<div class="mv-line"><b>${esc(label)}</b>${p && ch.length?`<button class="mv-link" data-notit="${esc(c.key)}">${open?uiText("Hide editions", "Masquer les éditions"):uiText("Compare editions", "Comparer les éditions")}</button>`:""}</div>`:"";
    const cmp=reviews.get(reviewKey(c,r))?.comparison;
    const verifiedFor=x=>cmp && cmp.url===x.url && cmp.verified===c.scenes.length && cmp.common===cmp.expected && !cmp.extra;
    // The same percentage controls both the card and the collapsed list, even for cached records.
    const percent=x=>Number.isFinite(x.score)?Math.min(100,Math.round((x.score*100+(verifiedFor(x)?10-(x.points?.cast||0):0))*100)/100):null;
    const isWeak=x=>percent(x)!==null && percent(x)<40;
    const card=(x,i)=>{
      const scene=x.src==="tpdb_scene", key=esc(c.key);
      const verified=verifiedFor(x);
      const reasons=(x.evidence||[editionEvidence(c,x)]).map(v=>{
        if(verified && /^(Correspondance individuelle|Check individual scene matches)/.test(v)) v="✓ "+cmp.verified+uiText(" scenes with both fingerprints · ", " scènes à double empreinte · ")+cmp.common+"/"+cmp.expected+uiText(" performers", " interprètes");
        const warn=/différent|à vérifier|^0 interprète|different|to check|^0 shared|^check /i.test(v);
        return `<small class="mv-reason ${warn?"mv-caution":""}">${warn?"⚠":"·"} ${esc(v)}</small>`;
      }).join("");
      const canCreate=scene && !linked && !c.group && c.scenes.length>1;
      const url=/^https?:\/\//i.test(x.url)?x.url:"";
      const active=p?.url===x.url || c.links.some(l=>l.url===url), score=percent(x)===null?"":(isWeak(x)&&percent(x)>=39.5?percent(x):Math.round(percent(x)))+" %";
      const compare=!active && (scene || movieKeyOf(x.url));
      return `<article class="mv-choice ${x.probable?"mv-probable":""}"><div class="mv-cov">${x.cover?`<img src="${esc(x.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:ic("film")}</div>
        <div><a href="${esc(url)}" target="_blank" rel="noreferrer"><b>${esc(x.title)}</b></a>${x.studio?" — "+esc(x.studio):""}
        <div>${x.probable?`<strong class="mv-likely">${uiText("✓ Likely match ·", "✓ Correspondance probable ·")} </strong>`:""}${score}</div>
        <small>${esc(SRC_NAME[x.src]||x.src)}${x.date?" · "+esc(x.date):""}${!scene && x.duration?" · "+fmtLong(x.duration):""}</small>
        ${castClues(x.castEvidence)}${reasons}</div>
        <div class="mv-line">
        ${compare?`<button class="mv-link" data-edition="${key}" data-compare="${i}" ${r.loadingExtra?"disabled":""}>${scene?uiText("Compare metadata", "Comparer les métadonnées"):uiText("Compare", "Comparer")}</button>`:""}
        ${linked && !active || scene && !c.group && !canCreate?"":`<button class="mv-btn mv-sm" data-usepick="${key}|${i}" ${canCreate?'data-create="1"':""} ${active||runActive()?"disabled":""}>${active?uiText("✓ Selected", "✓ Retenue"):canCreate?uiText("Create movie…", "Créer le film…"):uiText("Choose", "Choisir")}</button>`}
        ${!active?`<button class="mv-link" data-edition="${key}" data-ignore="${i}">${uiText("Ignore", "Ignorer")}</button>`:""}</div></article>`;
    };
    const grid=weak=>ch.map((x,i)=>isWeak(x)===weak && !r.hidden?.has(i)?card(x,i):"").join("");
    const n=ch.filter((x,i)=>isWeak(x) && !r.hidden?.has(i)).length;
    const list=ch.length && (open || !p)?`<div class="mv-choices">${grid(false)}</div>
      ${n?`<details class="mv-weak"><summary>${uiText("Weak matches (", "Correspondances faibles (")}${n})</summary><div class="mv-choices">${grid(true)}</div></details>`:""}
      ${r.hidden?.size?`<button class="mv-link" data-edition="${esc(c.key)}" data-restore="1">${uiText("Show ignored editions (", "Réafficher les éditions ignorées (")}${r.hidden.size})</button>`:""}
      ${linked?uiText("Existing links kept. Compare records to fill missing fields.", "Liens existants conservés. Compare les fiches pour compléter les champs."):`<button class="mv-link" data-nopick="${esc(c.key)}">${uiText("None of these editions", "Aucune de ces éditions")}</button>`}`:"";
    const search=!ch.length && (r.movie||r.scraped)?`<button class="mv-link" data-edition="${esc(c.key)}" data-search="1" ${r.loadingExtra?"disabled":""}>${uiText("Find other editions", "Rechercher d’autres éditions")}</button>`:"";
    return head+search+list+editionPanel(c,r);
  }
  async function repick(key, pick) {
    const c = key.startsWith("g:") ? groupCand(groupById(key.slice(2)) || {}) : candOf(key);
    if (!c || !c.key) return;
    const old = S.look.get(key) || {};
    if (pick) S.pick.set(key, pick); else S.pick.delete(key);
    S.showChoices.delete(key); S.order.delete(key); S.pickKeys.delete(key);
    S.look.set(key, { state: "busy" }); render();
    try { const r = await lookUp(c, true); S.look.set(key, { state: "ok", ...r, choices: (r.choices || []).length ? r.choices : old.choices || [] }); }
    catch (e) { S.look.set(key, { state: "err", err: e.message }); }
    render();
  }

  // A one-file "movie" much shorter than the movie it links to.
  const shortFile = (c, d) => (c.scenes.length === 1 && d.duration && durOf(c.scenes[0].scene) < d.duration * 0.6 ? c.scenes[0] : null);

  async function openCand(c) {
    if (S.look.has(c.key) && S.look.get(c.key).state !== "err") return;
    S.look.set(c.key, { state: "busy" });
    render();
    try { S.look.set(c.key, { state: "ok", ...(await lookUp(c, false)) }); }
    catch (e) { S.look.set(c.key, { state: "err", err: e.message }); }
    render();
  }

  // ── Your movies ────────────────────────────────────────────────────────────

  function gaps(g) {
    const out = [];
    if (!hasCover(g.front_image_path)) out.push("cover");
    if (!g.date) out.push("date");
    if (!g.studio) out.push("studio");
    if (!g.director) out.push("director");
    if (!g.synopsis) out.push("synopsis");
    if (!g.duration) out.push("length");
    return out;
  }
  const canLook = (g) => groupCand(g).links.length > 0 || !!g.name;
  function renderFocus() {
    const back = `<div class="mv-line"><button class="mv-link" data-act="unfocus">${uiText("← All movies", "← Tous les films")}</button></div>`;
    if (!S.focus) return `${back}${loadingHtml(uiText("Reading your movie…", "Lecture du film…"))}`;
    S.gopen = S.focus.id;
    return back + groupRow(S.focus);
  }
  function renderMovies() {
    const G = S.groups || [];
    const linked = (g) => groupCand(g).links.length > 0;
    const withGaps = G.filter((g) => gaps(g).length);
    const list = S.gfilter === "gaps" ? withGaps : S.gfilter === "nolink" ? G.filter((g) => !linked(g)) : G;
    const sel = list.filter((g) => S.gsel.has(g.id));
    const target = sel.length ? sel : list.filter((g) => gaps(g).length && canLook(g));
    if (!G.length) return emptyHtml(uiText("No groups.", "Aucun groupe."), uiText("Open Identify to search for movies.", "Ouvre Identifier pour rechercher des films."));
    return `<div class="mv-hero"><b role="heading" aria-level="2">${uiText("Records to complete", "Fiches à compléter")}</b><span class="mv-muted">${fmtN(withGaps.length)} ${uiText("incomplete out of", "fiches incomplètes sur")} ${G.length} ${uiText("groups","groupes")}</span></div>
      <div class="mv-tbar">
        <button class="mv-chip${S.gfilter === "gaps" ? " on" : ""}" data-gf="gaps">${uiText("Incomplete", "Incomplètes")} ${fmtN(withGaps.length)}</button>
        <button class="mv-chip${S.gfilter === "nolink" ? " on" : ""}" data-gf="nolink">${uiText("No link", "Sans lien")} ${fmtN(G.filter((g) => !linked(g)).length)}</button>
        <button class="mv-chip${S.gfilter === "all" ? " on" : ""}" data-gf="all">${uiText("All", "Toutes")} ${fmtN(G.length)}</button>
        <span class="mv-grow"></span><button class="mv-link" data-act="gselall">${uiText("Select all", "Tout sélectionner")}</button><button class="mv-link" data-act="gselnone">${uiText("Clear", "Effacer")}</button></div>
      ${list.length ? list.slice(0, S.gshown).map(groupRow).join("") : S.gfilter === "gaps" ? emptyHtml(uiText("No incomplete records.", "Aucune fiche à compléter."), uiText("The All filter shows every group.", "Le filtre Toutes affiche tous les groupes."))
        : emptyHtml(uiText("No results.", "Aucun résultat."), uiText("Try a different filter.", "Essaie un autre filtre."))}
      ${list.length > S.gshown ? `<button class="mv-btn mv-more" data-act="gmore">${uiText("Show more", "Afficher plus")}</button>` : ""}
      ${target.length ? `<div class="mv-apply" role="navigation" aria-label="${uiText("Fill in movies", "Compléter les films")}"><span class="mv-muted">${sel.length ? `${plural(sel.length, "groupe")} ${uiText("selected", "sélectionnés")}` : `${plural(target.length, "groupe")} ${uiText("to complete", "à compléter")}`}</span><span class="mv-grow"></span>
        <button class="mv-btn mv-pri" data-act="fillsel" ${S.busy || runActive() ? "disabled" : ""}>${ic("check")} ${uiText("Complete", "Compléter")} ${fmtN(target.length)}…</button></div>` : ""}`;
  }
  function groupRow(g) {
    const gp = gaps(g), open = S.gopen === g.id;
    const files=splitSources(g), single=files.length===1 && g.scenes.length===1;
    const split=S.server?.splitter && files.length===1;
    const total = (g.scenes || []).reduce((a, s) => a + durOf(s), 0);
    const r = S.look.get(`g:${g.id}`);
    const on = S.gsel.has(g.id);
    return `<div class="mv-card mv-grp">
      <div class="mv-crow mv-film-actions" data-gopen="${esc(g.id)}">
        <button class="mv-box" data-gsel="${esc(g.id)}" aria-label="${on ? uiText("Unselect", "Désélectionner") : uiText("Select", "Sélectionner")}">${on ? ic("check") : ""}</button>
        <div class="mv-cov">${hasCover(g.front_image_path) ? `<img src="${esc(g.front_image_path)}" alt="" loading="lazy">` : ic("film")}</div>
        <div class="mv-cmain"><div class="mv-ctitle"><b>${esc(g.name)}</b>${gp.length ? "" : `<span class="mv-st" style="--c:var(--gr)">${uiText("Complete", "Complet")}</span>`}</div>
          <div class="mv-csub">${single?uiText("1 long file","1 fichier long"):plural((g.scenes || []).length, "scene")}${total ? ` · ${fmtLong(total)}` : ""}${g.date ? ` · ${esc(String(g.date).slice(0, 4))}` : ""}
            ${gp.length ? `<span class="mv-muted">${uiText("· Missing ·", "· Manque ·")} ${esc(gp.map(k=>({cover:uiText("front cover","recto"),director:uiText("director", "réalisation"),length:uiText("duration", "durée")}[k]||k)).join(", "))}</span>` : ""}</div></div>
        ${split?splitButton(g,files[0]):""}
        ${movieItems(g).length ? `<button class="mv-btn${split?"":" mv-pri"}" data-movie-play="${esc(g.id)}">${ic("play")} ${uiText("Play movie","Lire le film")}</button>` : ""}
        <span class="mv-more2">${open ? uiText("Close", "Fermer") : uiText("Details", "Détails")}</span>
        <button class="mv-tx${open ? " open" : ""}" aria-expanded="${open ? "true" : "false"}" aria-label="${open ? uiText("Close", "Fermer") : uiText("Details for", "Détails de")} ${esc(g.name)}">${ic("chev")}</button></div>
      ${open ? groupDetail(g, r) : ""}</div>`;
  }
  function groupDetail(g, r) {
    const c = groupCand(g);
    let found = "";
    if (r && r.state === "busy") found = `<div class="mv-muted">${uiText("Searching…", "Recherche en cours…")}</div>`;
    else if (r && r.state === "err") found = `<div class="mv-err">${esc(r.err)}</div>`;
    else if (r && r.state === "ok") {
      const {d} = editionData(c,r);
      const { what } = gapFill(g, d);
      found = `${nameBlock(c, r)}<div class="mv-line">${what.length ? `${uiText("Fields to complete:", "Champs à compléter :")} ${esc(what.map(k=>({length:uiText("duration", "durée"),director:uiText("director", "réalisation"),cover:uiText("front cover","recto"),"back cover":uiText("back cover","verso"),links:uiText("links","liens")}[k]||k)).join(", "))}.` : uiText("Nothing to add.", "Aucune donnée à compléter.")}
        ${what.length ? `<button class="mv-btn mv-pri" data-fill="${esc(g.id)}" ${S.busy || runActive() ? "disabled" : ""}>${ic("check")} ${uiText("Complete…", "Compléter…")}</button>` : ""}</div>
        ${r.notes && r.notes.length ? `<div class="mv-note">${esc(r.notes.join(" · "))}</div>` : ""}`;
    }
    const rows = (g.scenes || []).map((s) => ({ s, idx: ((s.groups || []).find((x) => String(x.group.id) === g.id) || {}).scene_index }))
      .sort((a, b) => (a.idx ?? 999) - (b.idx ?? 999));
    return `<div class="mv-cbody">
      ${splitPanel(g,S.server?.splitter,true)}
      ${matchPanel(g)}
      ${rows.length && rows.length<=100?reviewPanel(c,{},rows.map(({s})=>({id:String(s.id)})),new Map(rows.map(({s,idx})=>[String(s.id),idx]))):""}
      ${found || `<div class="mv-line">${canLook(g) ? `<button class="mv-btn" data-glook="${esc(g.id)}">${ic("search")} ${uiText("Find metadata", "Rechercher les métadonnées")}</button>` : ""}
        <span class="mv-muted">${c.links.length ? `Source · ${esc([...new Set(c.links.map((l) => SRC_NAME[l.src]))].join(", "))}` : canLook(g) ? uiText("By title", "Par titre") : uiText("Add a link below.", "Ajoute un lien ci-dessous.")}</span></div>`}
      <div class="mv-line"><input class="mv-input" data-a="paste" placeholder="${uiText("Paste movie URL", "Coller le lien du film")}" value="${esc(S.gopen === g.id ? S.paste : "")}">
        <button class="mv-btn" data-addurl="${esc(g.id)}">${uiText("Add link", "Ajouter le lien")}</button></div>
      <div class="mv-sh">${uiText("Scene order", "Ordre des scènes")}</div>
      ${rows.map(({ s, idx }) => `<div class="mv-srow"><input class="mv-num" data-gnum="${esc(g.id)}|${esc(s.id)}" value="${idx ?? ""}" inputmode="numeric" aria-label="${uiText("Scene number", "Numéro de scène")}">
        <a class="mv-sname" href="/scenes/${esc(s.id)}" data-go="/scenes/${esc(s.id)}">${esc(s.title || (s.files[0] && s.files[0].basename) || `${uiText("Scene", "Scène")} ${s.id}`)}</a><span class="mv-tc">${durOf(s) ? fmtTime(durOf(s)) : ""}</span></div>`).join("")}
      <div class="mv-line"><button class="mv-btn" data-saveorder="${esc(g.id)}">${uiText("Save order", "Enregistrer l’ordre")}</button><a class="mv-btn" href="/groups/${esc(g.id)}" data-go="/groups/${esc(g.id)}">${uiText("Open in Stash", "Ouvrir dans Stash")}</a></div></div>`;
  }

  // ── Chapters tab: find them for every whole-movie file, then review ─────
  // User, 0.3.3: "set them all from ThePornDB, then ask me to review; it is
  // faster". Nothing is saved until Save. "Exact" is ThePornDB's markers;
  // "estimated" is its scene lengths stretched to the file.
  const CB = { counts: null, legacy: null, loading: false, res: new Map(), run: null, saving: null, moving: null, filter: "review" };
  function chapterFiles() {
    const seen = new Set(), out = [];
    for (const g of S.groups || []) for (const s of g.scenes || []) {
      if (seen.has(s.id) || !wholeMovie(durOf(s), g.duration, (g.scenes || []).length, !!sceneNameOf(s))) continue;
      seen.add(s.id); out.push({ s, g, key: String(s.id) });
    }
    return out;
  }
  // How many chapters each scene has: its custom field (read with the
  // groups), else 1.0's [Chapter] markers, which are also listed for the move.
  async function loadChapterCounts() {
    if (CB.loading) return;
    CB.loading = true;
    const m = new Map(), legacy = [];
    for (const g of S.groups || []) for (const sc of g.scenes || []) {
      const n = parseChapters(sc.custom_fields).length;
      if (n) m.set(String(sc.id), n);
    }
    try {
      const tagId = await chapterTag(false);
      if (tagId) {
        const d = await gql(`query ($t: [ID!]) { findSceneMarkers(scene_marker_filter: {tags: {value: $t, modifier: INCLUDES}}, filter: {per_page: -1}) { scene_markers { id title seconds end_seconds primary_tag { id } tags { id } scene { id } } } }`, { t: [tagId] });
        for (const x of d?.findSceneMarkers?.scene_markers || []) {
          // INCLUDES also finds a marker of the user's with the chapter tag
          // among its tags: only 1.0's own chapter markers move
          if (!legacyChapter(x, tagId)) continue;
          legacy.push({ id: String(x.id), scene: String(x.scene.id), title: x.title, seconds: x.seconds, end_seconds: x.end_seconds ?? null,
            primary_tag_id: String(x.primary_tag.id), tag_ids: (x.tags || []).map((t) => String(t.id)) });
          if (!m.has(String(x.scene.id)) || legacy.filter((y) => y.scene === String(x.scene.id)).length > m.get(String(x.scene.id))) m.set(String(x.scene.id), legacy.filter((y) => y.scene === String(x.scene.id)).length);
        }
      }
    } catch (e) { S.msg = `${uiText("Could not read your chapters:", "Lecture des chapitres impossible :")} ${e.message}`; }
    CB.counts = m; CB.legacy = legacy; CB.loading = false;
    render();
  }
  // Move 1.0's chapter markers into each scene's custom field, then delete
  // the markers (user: "it makes them as markers and markers have to
  // generate previews... help me remove all those markers"). Per scene: the
  // field is written first (merged with any chapters already there), and
  // only when that worked are that scene's markers deleted, so a failure
  // never loses a chapter. One History entry; its undo puts the markers
  // and the fields back.
  async function moveChapterMarkers() {
    const legacy = CB.legacy || [];
    if (!legacy.length || CB.moving) return;
    const byScene = new Map();
    for (const x of legacy) { if (!byScene.has(x.scene)) byScene.set(x.scene, []); byScene.get(x.scene).push(x); }
    CB.moving = { done: 0, total: byScene.size, failed: 0 };
    render();
    const batchId = `b${Date.now()}`;
    const tagId = await chapterTag(false);
    const entry = { id: batchId, at: Date.now(), kind: "chapters", label: `${uiText("Moved", "Transféré")} ${plural(legacy.length, "chapter")} ${uiText("out of markers", "depuis les marqueurs")}`, groups: [], scenes: [],
      chapters: [], markers: { made: [], changed: [], removed: [] } };
    let msg = "", err = false;
    try {
      await updateLog((L) => L.concat(entry));
      const ids = [...byScene.keys()];
      const d = await gql(`query ($ids: [ID!]) { findScenes(ids: $ids, filter: {per_page: -1}) { scenes { id custom_fields } } }`, { ids: ids.map(String) });
      const field = new Map((d?.findScenes?.scenes || []).map((x) => [String(x.id), parseChapters(x.custom_fields)]));
      for (const [scene, marks] of byScene) {
        const before = field.get(scene) || [];
        try {
          // 1.10.0 (audit 2026-12-10, D4): `after`, what the field was written with, for Undo's check;
          // each marker's id, so Undo makes again only one that is gone
          const after = mergeChapters(before, marks.map((x) => ({ title: x.title, seconds: x.seconds })));
          await gql(M.sceneUpdate, { i: chaptersUpdate(scene, after) });
          entry.chapters.push({ scene, before, after });
          for (const x of marks) {
            await gql(M.markerDestroy, { id: x.id });
            entry.markers.removed.push({ id: x.id, scene_id: scene, title: x.title, seconds: x.seconds, primary_tag_id: x.primary_tag_id || tagId,
              tag_ids: x.tag_ids || [], end_seconds: x.end_seconds ?? null });
          }
          CB.counts.set(scene, mergeChapters(before, marks).length);
        } catch (e) { CB.moving.failed += 1; log(`${uiText("move chapters, scene", "transfert de chapitres, scène")} ${scene}: ${e.message}`, "error"); }
        CB.moving.done += 1;
        render();
      }
      await patchBatch(batchId, (b) => ({ ...b, chapters: entry.chapters, markers: entry.markers }));
      msg = CB.moving.failed ? `${uiText("Moved, but", "Transféré, sauf")} ${plural(CB.moving.failed, "scene")} ${uiText("could not be: their markers were left.", "dont les marqueurs ont été conservés.")}` : `${uiText("Moved", "Transféré")} ${plural(legacy.length, "chapter")}. The markers are gone.`;
      err = !!CB.moving.failed;
    } catch (e) { msg = `${uiText("Not moved:", "Non transféré :")} ${e.message}`; err = true; }
    CB.moving = null; CB.counts = null;      // read again
    noteMsg(msg, err, err ? null : { label: uiText("Undo", "Annuler"), fn: () => undo(batchId) });
  }
  // Where a movie's scenes start: Adult Empire's page and ThePornDB, through
  // the server part; kept a month like other look-ups.
  async function chapterSources(group, c) {
    const ck = `ch2:${group.id}`;   // ch2: with Adult Empire scene times (0.3.4)
    const hit = await cacheGet(ck);
    if (hit && (hit.ae || hit.movie)) return hit;
    const r = await serverOp("lookup", { cand: JSON.stringify({ ...candPayload(c), needMovie: true }) });
    const out = { movie: (r && r.movie) || null, ae: (r && r.ae) || null };
    if (out.movie || out.ae) cachePut(ck, out);
    return out;
  }
  async function guessFor(f) {
    CB.res.set(f.key, { state: "busy" });
    try {
      const c = groupCand(f.g);
      const src = await chapterSources(f.g, c);
      const g = suggestChapters(src.ae, src.movie, durOf(f.s));
      CB.res.set(f.key, g.rows.length ? { state: g.kind, rows: g.rows, from: g.from }
        : { state: "none", why: src.ae || src.movie ? uiText("No scene times.", "Aucun horaire de scène.") : uiText("Not found.", "Introuvable.") });
    } catch (e) { CB.res.set(f.key, { state: "none", why: e.message }); }
  }
  // "Check while watching": the suggestions go with the scene, in local
  // storage so a new tab (middle-click) has them too; read once there.
  function handOver(key) {
    const res = CB.res.get(key);
    if (res && res.rows) { try { localStorage.setItem(`mvGuess:${key}`, JSON.stringify(res.rows)); } catch (_) {} }
  }
  async function findAllChapters() {
    const todo = chapterFiles().filter((f) => !CB.counts.get(f.key) && !CB.res.has(f.key));
    if (!todo.length || CB.run) return;
    CB.run = { done: 0, total: todo.length, stop: false };
    render();
    let i = 0;
    const worker = async () => {
      while (i < todo.length && CB.run && !CB.run.stop) {
        await guessFor(todo[i++]);
        CB.run.done += 1;
        if (S.tab === "chapters") render();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    CB.run = null;
    render();
  }
  // Save the suggested chapters of these files: one History entry for all.
  async function saveGuesses(keys) {
    const items = keys.map((k) => [k, CB.res.get(k)]).filter(([, r]) => r && r.rows && r.rows.length);
    if (!items.length || CB.saving) return;
    CB.saving = { done: 0, total: items.length };
    render();
    const batchId = `b${Date.now()}`;
    try {
      await updateLog((L) => L.concat({ id: batchId, at: Date.now(), kind: "chapters", label: `${uiText("Chapters for", "Chapitres pour")} ${plural(items.length, "movie")}`, groups: [], scenes: [], chapters: [] }));
      const done = [];
      for (const [k, r] of items) {
        try {
          await gql(M.sceneUpdate, { i: chaptersUpdate(k, r.rows.map((row) => ({ title: row.title, seconds: Math.round(row.seconds) }))) });
          done.push({ scene: k, before: [] });     // only files without chapters are offered
          CB.res.set(k, { state: "saved", n: r.rows.length });
          CB.counts.set(k, r.rows.length);
        } catch (e) { CB.res.set(k, { ...r, why: `${uiText("Not saved:", "Non enregistré :")} ${e.message}` }); }
        CB.saving.done += 1;
        render();
      }
      await patchBatch(batchId, (b) => ({ ...b, chapters: done }));
    } catch (e) { S.msg = `${uiText("Not saved:", "Non enregistré :")} ${e.message}`; }
    CB.saving = null;
    render();
  }
  const CB_KIND = { exact: ["Exact", "gr", ""], estimated: [uiText("Estimated", "Estimation"), "ye", uiText("Check it.", "À vérifier.")],
    none: [uiText("Not found", "Introuvable"), "tx2", ""], saved: [uiText("Saved", "Enregistré"), "gr", ""], skipped: [uiText("Skipped", "Ignoré"), "tx2", ""] };
  function renderChapters() {
    if (!CB.counts) { loadChapterCounts(); return loadingHtml(uiText("Reading your chapters…", "Lecture des chapitres…")); }
    const files = chapterFiles();
    const r = (f) => CB.res.get(f.key);
    const has = (f) => CB.counts.get(f.key);
    const kinds = { review: files.filter((f) => r(f) && (r(f).state === "exact" || r(f).state === "estimated")) };
    kinds.exact = kinds.review.filter((f) => r(f).state === "exact");
    kinds.estimated = kinds.review.filter((f) => r(f).state === "estimated");
    kinds.none = files.filter((f) => r(f) && r(f).state === "none");
    kinds.done = files.filter((f) => has(f));
    kinds.todo = files.filter((f) => !has(f) && !r(f));
    CB.filter = chapterFilter(kinds, CB.filter);
    const list = kinds[CB.filter];
    if (!files.length) return emptyHtml(uiText("No whole-movie files yet.", "Aucun fichier de film complet."), uiText("On any scene, C adds a chapter.", "Dans une scène, C ajoute un chapitre."));
    const chip = (k, l) => (kinds[k].length ? `<button class="mv-chip${CB.filter === k ? " on" : ""}" data-cbf="${k}">${l} ${fmtN(kinds[k].length)}</button>` : "");
    const legacyN = (CB.legacy || []).length;
    return `<div class="mv-hero"><b role="heading" aria-level="2">${plural(files.length, uiText("whole-movie file", "fichier de film complet"))}</b><span class="mv-muted">${fmtN(kinds.done.length)} ${uiText("with chapters", "avec chapitres")}</span></div>
      ${CB.moving ? `<div class="mv-card mv-busy">${uiText("Moving chapters out of markers ·", "Transfert des chapitres depuis les marqueurs ·")} ${fmtN(CB.moving.done)} of ${fmtN(CB.moving.total)}…</div>`
        : legacyN ? `<div class="mv-card mv-warnc"><div class="mv-ch"><b>${plural(legacyN, "chapter")} ${legacyN === 1 ? uiText("is a marker", "est un marqueur") : uiText("are markers", "sont des marqueurs")}</b><span class="mv-grow"></span>
          <button class="mv-btn mv-pri mv-sm" data-act="cbmove">${uiText("Move them", "Transférer")}</button></div>
          <div class="mv-note">${uiText("Earlier versions saved chapters as markers, and Stash makes previews for markers. Move them into the scenes' chapter field; the markers are then deleted. Undo is in History.", "Les anciennes versions utilisaient des marqueurs pour les chapitres. Stash en génère des aperçus. Le transfert copie les chapitres dans le champ de la scène puis supprime les marqueurs. Annulation dans Historique.")}</div></div>` : ""}

      ${CB.run ? `<div class="mv-card"><div class="mv-ch"><b>${uiText("Finding chapters ·", "Recherche des chapitres ·")} ${fmtN(CB.run.done)} of ${fmtN(CB.run.total)}</b><span class="mv-grow"></span>
          <button class="mv-btn mv-sm" data-act="cbstop">${uiText("Stop", "Arrêter")}</button></div><div class="mv-track"><i style="width:${Math.round((CB.run.done / CB.run.total) * 100)}%"></i></div>
          <div class="mv-note">${uiText("Nothing is saved yet.", "Aucun enregistrement pour le moment.")}</div></div>`
        : kinds.todo.length ? `<div class="mv-line"><button class="mv-btn mv-pri" data-act="cbfind">${ic("search")} ${uiText("Find chapters for", "Rechercher les chapitres pour")} ${fmtN(kinds.todo.length)}</button>
          <span class="mv-muted">${uiText("You review them before anything is saved.", "Vérifie les résultats avant tout enregistrement.")}</span></div>` : ""}
      ${CB.saving ? `<div class="mv-card mv-busy">${uiText("Saving", "Enregistrement")} ${fmtN(CB.saving.done)} of ${fmtN(CB.saving.total)}…</div>` : ""}
      <div class="mv-tbar">${chip("review", uiText("To review", "À vérifier"))}${chip("exact", "Exact")}${chip("estimated", uiText("Estimated", "Estimation"))}${chip("none", uiText("Not found", "Introuvable"))}${chip("todo", uiText("Not looked up", "Non recherché"))}${chip("done", uiText("Have chapters", "Avec chapitres"))}
        <span class="mv-grow"></span>
        ${kinds.exact.length && ["review", "exact"].includes(CB.filter) ? `<button class="mv-btn mv-sm" data-act="cbsaveexact" ${CB.saving ? "disabled" : ""}>${uiText("Save all exact (", "Enregistrer les résultats exacts (")}${fmtN(kinds.exact.length)})</button>` : ""}
        ${kinds.review.length && ["review", "estimated"].includes(CB.filter) ? `<button class="mv-btn mv-sm mv-pri" data-act="cbsaveall" ${CB.saving ? "disabled" : ""}>${uiText("Save all", "Tout enregistrer")} ${fmtN(CB.filter === "estimated" ? kinds.estimated.length : kinds.review.length)}</button>` : ""}</div>
      ${list.map((f) => chapterCard(f, r(f), has(f))).join("") || emptyHtml(uiText("Nothing here.", "Aucun résultat."), uiText("Another filter shows the rest.", "Essaie un autre filtre."))}`;
  }
  function chapterCard(f, res, have) {
    const name = f.s.title || (f.s.files[0] && f.s.files[0].basename) || `${uiText("Scene", "Scène")} ${f.s.id}`;
    const dur = durOf(f.s);
    const kind = res && CB_KIND[res.state];
    const open = `<a class="mv-btn mv-sm" href="/scenes/${esc(f.key)}?mvchapters=1" data-go="/scenes/${esc(f.key)}?mvchapters=1" data-cbopen="${esc(f.key)}">${res && res.rows ? uiText("Check while watching", "Vérifier pendant la lecture") : uiText("Open", "Ouvrir")}</a>`;
    return `<div class="mv-card mv-chcard"><div class="mv-ch"><b>${esc(f.g.name)}</b>${kind ? `<span class="mv-st" style="--c:var(--${txCol(kind[1])})">${kind[0]}</span>` : ""}
        ${have ? `<span class="mv-st" style="--c:var(--gr)">${plural(have, "chapter")}</span>` : ""}<span class="mv-grow"></span><span class="mv-muted">${fmtLong(dur)}</span></div>
      ${name !== f.g.name ? `<div class="mv-csub">${esc(name)}</div>` : ""}
      ${res && res.rows ? `<div class="mv-cbar">${res.rows.map((x) => `<i style="left:${pinPct(x.seconds, dur)}%" title="${esc(x.title)} · ${fmtTime(x.seconds)}"></i>`).join("")}</div>
        <div class="mv-csub">${plural(res.rows.length, "chapter")}: ${res.rows.map((x) => fmtTime(x.seconds)).join(" · ")}</div>
        <div class="mv-note">${uiText("From", "Depuis")} ${esc(res.from || "")}.${kind[2] ? ` ${kind[2]}` : ""}</div>` : res && res.why ? `<div class="mv-note">${esc(res.why)}</div>` : ""}
      <div class="mv-line mv-cfoot"><span class="mv-grow"></span>${res && res.state === "busy" ? `<span class="mv-muted">${uiText("Searching…", "Recherche en cours…")}</span>` : ""}
        ${open}${res && res.rows ? `<button class="mv-btn mv-sm" data-cbskip="${esc(f.key)}">${uiText("Skip", "Ignorer")}</button>
        <button class="mv-btn mv-sm mv-pri" data-cbsave="${esc(f.key)}" ${CB.saving ? "disabled" : ""}>${ic("check")} ${uiText("Save", "Enregistrer")} ${plural(res.rows.length, "chapter")}</button>` : ""}</div></div>`;
  }

  // ── History ────────────────────────────────────────────────────────────────

  // Audit is read-only until a per-record preview is explicitly confirmed.
  const auditUI = { filter: "active", query: "", selected: "", busy: false, events: null, error: "" };
  const auditOp = command => serverOp("auditRepair", {command: JSON.stringify(command)});
  function auditRows(groups, labelFor=uiText) {
    const bySignature = new Map(), byLink = new Map(), byScene = new Map();
    const add = (map, key, row) => { if (!map.has(key)) map.set(key, []); map.get(key).push(row); };
    const rows = groups.map(g => {
      const scenes = g.scenes || [], issues = [], conflicts = new Set(), missing = [];
      const slots = scenes.map(s => [String(s.id), (s.groups || []).find(x => String(x.group.id) === String(g.id))?.scene_index ?? null])
        .sort((a,b) => a[0].localeCompare(b[0]));
      const urls = [...(g.urls || [])].sort();
      const signature = JSON.stringify([g.name, urls, slots]);
      const row = {g, signature, slots, issues, conflicts, missing, twins: [], titles: new Set(), years: new Set()};
      if (slots.length && urls.length) add(bySignature, signature, row);
      for (const url of urls) add(byLink, movieKeyOf(url)?.key || url, row);
      if (scenes.length === 1) {
        const links = scenes[0].urls || [];
        const web = links.some(u => /^https?:\/\/(?:www\.)?(?:theporndb\.net|data18\.com)\/scenes?\//i.test(u));
        const film = [...urls,...links].some(u => ["adm","ade","afdb","tpdb","data18"].includes(movieKeyOf(u)?.src));
        if (web && !film) issues.push(labelFor("Web scene · confirm movie", "Scène web · film à confirmer"));
      }
      if (!g.date) missing.push("date");
      if (!g.studio) missing.push("studio");
      if (!urls.length) missing.push(labelFor("link","lien"));
      if (!hasCover(g.front_image_path)) missing.push(labelFor("front","recto"));
      if (!hasCover(g.back_image_path)) missing.push(labelFor("back","verso"));
      const noCast = scenes.filter(s => !s.performers?.length).length;
      if (noCast) missing.push(noCast + labelFor(" without cast", " sans distribution"));
      const numbers = slots.map(x => x[1]).filter(x => x != null);
      if (new Set(numbers).size !== numbers.length) conflicts.add(labelFor("Repeated scene numbers", "Numéros de scène répétés"));
      for (const s of scenes) {
        add(byScene, String(s.id), row);
        if (!urls.length) continue;
        const name = s.files?.[0]?.basename || "";
        const parsed = sceneNumberOf(name);
        if (parsed) row.titles.add(parsed.title);
        const year = name.match(/(?:^|[. (\[])(19\d{2}|20[012]\d)(?=[.) \]]|$)/);
        if (year) row.years.add(year[1]);
      }
      const core = t => norm(t.replace(/,?\s+the$/i, "").replace(/^the\s+/i, ""));
      if (row.titles.size && ![...row.titles].some(t => core(t) === core(g.name)))
        issues.push(labelFor("File title differs", "Titre des fichiers différent"));
      if (g.date && [...row.years].some(y => Math.abs(Number(y) - Number(g.date.slice(0,4))) >= 3))
        issues.push(labelFor("Date differs by at least 3 years", "Écart de date ≥ 3 ans"));
      const studios = new Set(scenes.map(s => s.studio?.name).filter(Boolean));
      if (urls.length && studios.size === 1 && g.studio && norm([...studios][0]) !== norm(g.studio.name))
        issues.push(labelFor("Scene studio · ", "Studio des scènes · ") + [...studios][0]);
      const sameLength = new Set();
      for (const s of scenes) {
        const sec = s.files?.[0]?.duration;
        if (sec && urls.length && sameLength.has(sec)) conflicts.add(labelFor("Identical durations to review", "Durées identiques à examiner"));
        sameLength.add(sec);
      }
      return row;
    });
    for (const family of bySignature.values()) if (family.length > 1) {
      family.sort((a,b) => Number(!!b.g.studio) - Number(!!a.g.studio) || Number(a.g.id) - Number(b.g.id));
      for (const row of family) row.twins = family.map(x => String(x.g.id));
    }
    for (const [map, label] of [[byLink,labelFor("Shared link, different content", "Lien commun, contenu différent")],[byScene,labelFor("Scene in multiple groups", "Scène dans plusieurs groupes")]]) {
      for (const list of map.values()) if (list.length > 1) for (const row of list) {
        const other = list.filter(x => x.signature !== row.signature);
        if (other.length) row.conflicts.add(label + " · " + other.map(x => "#" + x.g.id).join(", "));
      }
    }
    return rows.sort((a,b) => b.twins.length - a.twins.length || b.conflicts.size - a.conflicts.size || b.issues.length - a.issues.length || +a.g.id - +b.g.id);
  }
  // An accepted edition only resolves identification warnings. A changed
  // title, source, year, scene, or studio invalidates the previous decision.
  function auditEvidence(r) {
    return JSON.stringify([r.signature,r.g.date,r.g.studio?.id,r.g.studio?.name,r.stableIssues||r.issues,
      (r.g.scenes||[]).map(s=>[s.id,s.studio?.name,s.files?.[0]?.basename]).sort()]);
  }
  function reviewedRows() {
    // Existing decisions were stored with French issue labels. Keep that storage format across languages.
    const stable=new Map(auditRows(S.groups||[],(_,fr)=>fr).map(r=>[r.g.id,r.issues]));
    return auditRows(S.groups||[]).map(r=>{
      r.stableIssues=stable.get(r.g.id);
      r.key="movies.audit.identity."+r.g.id;
      r.verified=false;
      try {r.verified=!!r.issues.length && localStorage.getItem(r.key)===auditEvidence(r);} catch (_) {}
      r.pending=r.verified?[]:r.issues;
      r.active=!!(r.pending.length||r.twins.length||r.conflicts.size);
      return r;
    });
  }
  function auditFeedback(r) {
    const notes=[...r.pending,...r.conflicts];
    if(r.twins.length)notes.push(uiText("Possible duplicate", "Doublon possible"));
    return "#"+r.g.id+" · "+(notes.length?uiText("Check · ", "À vérifier · ")+notes.join(" · "):uiText("No active identification warnings.", "Identification sans alerte active."))+
      (r.missing.length?uiText(" Missing data · ", " Données à compléter · ")+r.missing.join(", "):"");
  }

  function auditButton(act, id, label, extra = "") {
    return '<button type="button" class="mv-btn mv-sm" data-act="audit-' + act + '" data-id="' + esc(id) + '" ' +
      extra + (auditUI.busy ? " disabled" : "") + ">" + esc(label) + "</button>";
  }
  const proofChecks = new Map();
  function proofPanel(id) {
    const {busy, data, note}=proofChecks.get(id)||{};
    const button=(act,label)=>`<button type="button" class="mv-btn mv-sm" data-proof="${esc(id)}" data-mode="${act}" ${busy?"disabled":""}>${esc(label)}</button>`;
    const labels={unknown:uiText("Insufficient fingerprints", "Empreintes insuffisantes"),ambiguous:uiText("Multiple matches", "Plusieurs correspondances"),endpoint:uiText("Check TPDB connection", "Vérifier la connexion TPDB"),weak:uiText("One fingerprint only", "Une seule empreinte"),fix:uiText("Needs correction", "À corriger"),ok:uiText("Verified", "Conforme")};
    const image=(src,alt)=>src?`<img loading="lazy" referrerpolicy="no-referrer" alt="${esc(alt)}" src="${esc(src)}">`:"";
    const people=names=>esc((names||[]).filter(Boolean).join(", ")||uiText("Unknown cast", "Distribution inconnue"));
    const duration=v=>v?fmtTime(Math.round(v)):uiText("Unknown duration", "Durée inconnue");
    const cards=(data?.rows||[]).map(r=>{
      const from=(r.fromSlots||[]).map(x=>"nº "+x).join(", ")||uiText("unidentified", "non identifié");
      const photo=/^https:\/\//i.test(r.image||"")?r.image:"";
      return `<article class="mv-proofrow"><div class="mv-line"><b>${uiText("Group position", "Position dans le groupe")} ${r.slot??"–"} · ${labels[r.state]}</b>
        <span class="mv-grow"></span>${esc((r.proof||[]).map(x=>x==="phash"?"pHash":"OSHash").join(" + "))}</div>
        <div class="mv-proofpair"><div>${image("/scene/"+r.id+"/screenshot",uiText("Stash preview", "Aperçu Stash"))}
          <b><a href="/scenes/${esc(r.id)}" target="_blank" rel="noopener">Stash #${esc(r.id)}</a> · ${duration(r.duration)}</b>
          <div>${esc(r.title||uiText("Untitled", "Sans titre"))}</div><small>${people(r.cast)}</small></div>
          <div>${image(photo,uiText("TPDB preview", "Aperçu TPDB"))}<b>${r.number?uiText("TPDB # ", "TPDB nº ")+r.number+" · "+duration(r.seconds):uiText("Check source", "Source à vérifier")}</b>
          <div>${esc(r.remote||"")}</div><small>${people(r.people)}</small></div></div>
        ${r.state==="fix"?`<div class="mv-note">${uiText("Current link ·", "Lien actuel ·")} ${esc(from)} ${uiText("→ TPDB #", "→ TPDB nº")} ${r.number} · ${r.fields.map(k=>k==="urls"?"URL":"identifiant").join(" et ")}</div>`:""}</article>`;
    }).join("");
    return `<div class="mv-proof"><div class="mv-line">${button("preview",busy?uiText("Checking…", "Vérification…"):data?uiText("Recheck fingerprints", "Revérifier les empreintes"):uiText("Check fingerprints", "Vérifier les empreintes"))}</div>
      <div role="status">${esc(note||"")}</div>${cards}
      ${data?.count?`<p>${uiText("Only TPDB scene links and IDs will change. Files, local order, titles, performers and other sources stay intact.", "Seuls les liens et identifiants de scène TPDB changent. Les fichiers, l’ordre local, les titres, les interprètes et les autres sources restent intacts.")}</p>${button("apply",uiText("Fix TPDB links (", "Corriger les liens TPDB (")+data.count+")")}`:""}</div>`;
  }
  async function checkProof({proof:id,mode}) {
    const state=proofChecks.get(id)||{};
    if(state.busy)return;
    const write=mode==="apply";
    if(write && (!state.data?.count || !window.confirm(`${uiText("Fix TPDB links for", "Corriger les liens TPDB de")} ${state.data.count} ${uiText("scene(s) in “", "scène(s) dans «")} ${state.data.film} ${uiText("”? Local order will be kept. You can undo this in History.", "» ? L’ordre local sera conservé. Annulation dans Historique.")}`)))return;
    state.busy=true;state.note="";proofChecks.set(id,state);render();
    try {
      const result=await serverOp("checkAssociations",{command:JSON.stringify({group:id,action:mode,token:state.data?.token})});
      if(!result?.rows)throw Error(uiText("Preview unavailable.", "Aperçu indisponible."));
      state.data=result;
      if(write){
        matches.delete(id);S.look.delete("g:"+id);catalogChecks.clear();
        state.note=uiText("TPDB links corrected and verified. Undo is available in History.", "Liens TPDB corrigés et vérifiés. Annulation disponible dans Historique.");
        await reloadGroups();S.log=await readLog();
      }
    } catch(e){state.note=(write?uiText("Check History before resuming. ", "Vérifier l’historique avant de reprendre. "):"")+e.message;state.data=null;}
    finally {state.busy=false;render();}
  }

  const matches = new Map();
  function matchPanel(g) {
    const links=(g.urls||[]).map(movieKeyOf).filter(x=>x?.src==="tpdb");
    if (!links.length && !(g.scenes?.length===1 && ((g.scenes[0].urls||[]).some(tpdbSceneOf) ||
        (g.scenes[0].stash_ids||[]).some(x=>/theporndb/i.test(x.endpoint))))) return "";
    const id=String(g.id), state=matches.get(id)||{}, data=state.data;
    const link=sid=>`<a href="/scenes/${esc(sid)}" target="_blank" rel="noopener">#${esc(sid)}</a>`;
    const time=sec=>sec?fmtTime(Math.round(sec)):uiText("unknown duration", "durée inconnue");
    let body="";
    if(data?.rows.length) {
      const principal=data.rows.filter(r=>!r.bonus), extras=data.rows.length-principal.length;
      body=`<p><b>${principal.filter(r=>r.linked).length}/${principal.length} ${uiText("main scenes confirmed", "scènes principales confirmées")}</b>${extras?" · "+extras+uiText(" possible extras", " bonus probable(s)"):""} · ${esc(data.film)} · TPDB ${time(data.duration)}</p>`;
      if(data.rows.some(r=>r.bonus || r.conflict)) body+=`<p class="mv-note">${uiText("Bonus or conflict detected. Check catalog order and durations before linking.", "Bonus ou conflit détecté. Vérifie l’ordre du catalogue et les durées avant toute association.")}</p>`;
      for(const f of [...data.full,...data.unplaced]) {
        const candidate=data.full.includes(f)||f.seconds>=FULL_SEC;
        const split=candidate&&S.server?.splitter&&!(g.scenes||[]).some(s=>String(s.id)===String(f.id))?`<button type="button" class="mv-btn mv-pri mv-sm" data-split-file="${esc(f.id)}" data-catalog-ticket="${esc(f.catalogTicket||"")}" ${state.busy?"disabled":""}>${uiText("Split movie","Découper le film")}</button>`:"";
        body+=`<div class="mv-note mv-line"><span>${link(f.id)} · ${time(f.seconds)} · ${data.full.includes(f)?uiText("Possible full movie", "Film complet possible"):f.seconds>=FULL_SEC?uiText("Long file to check", "Fichier long à vérifier"):uiText("Check position", "Position à vérifier")} ${uiText("· not counted", "· hors décompte")}</span>${split}</div>`;
      }
      body+=data.rows.map(r=>{
        const hits=r.hits.map(h=>{
          const reason=h.durationOnly?uiText("Duration only · check", "Durée seule · à vérifier"):h.conflict?uiText("Conflicting evidence", "Indices contradictoires"):h.exact?uiText("TPDB ID", "Identifiant TPDB"):uiText("Similar title and duration", "Titre et durée proches");
          const button=r.canLink && h.exact?`<button class="mv-btn mv-sm" data-match="${esc(id)}" data-slot="${r.number}" data-sid="${esc(h.id)}" ${state.busy?"disabled":""}>${uiText("Link…", "Associer…")}</button>`:"";
          return `<div class="mv-line">${link(h.id)} ${esc(h.title)} · ${time(h.seconds)} · ${reason}${h.linked?uiText(" · In group", " · Dans le groupe")+(h.slot?" nº "+h.slot:""):""} ${button}</div>`;
        }).join("");
        const status=r.conflict?uiText("Conflict to review", "Conflit à vérifier"):r.linked?uiText("Linked", "Associée"):r.occupied.length?uiText("Number taken", "Numéro occupé"):r.canLink?uiText("Found in Stash", "Trouvée dans Stash"):hits?uiText("Compare", "À comparer"):uiText("No match detected", "Aucune correspondance détectée");
        return `<div class="mv-matchrow"><div class="mv-line"><b>${r.number}. ${esc((r.bonus?uiText("Possible extra · ", "Bonus probable · "):"")+(r.title||uiText("Untitled", "Sans titre")))}</b> · ${time(r.seconds)} <span class="mv-grow"></span><strong>${status}</strong></div>${hits}
          ${r.occupied.length&&!r.linked?uiText("Already at this position · ", "Déjà à cette position · ")+r.occupied.map(link).join(", "):""}</div>`;
      }).join("");
    } else if(data && !data.message && !state.note) body=`<p>${uiText("TPDB provides no scene list for this edition.", "TPDB ne fournit pas de liste de scènes pour cette édition.")}</p>`;
    return `<section class="mv-match"><div class="mv-line"><b>${uiText("Movie scenes", "Scènes du film")}</b><span class="mv-grow"></span>
      <button class="mv-btn mv-sm" data-match="${esc(id)}" ${state.busy?"disabled":""}>${state.busy?uiText("Checking…", "Vérification…"):data?uiText("Refresh", "Actualiser"):uiText("Search Stash", "Rechercher dans Stash")}</button></div>
      <div role="status">${esc([state.note,data?.message].filter(Boolean).join(" "))}</div>${links.length===1?proofPanel(id):""}${body}</section>`;
  }
  async function checkMatches({match:id,slot,sid}) {
    let state=matches.get(id)||{};
    if(state.busy)return;
    const cmd={group:id,action:"preview"};
    const run=command=>serverOp("reconcile",{command:JSON.stringify(command)});
    if(slot){
      const row=state.data?.rows.find(r=>r.number===Number(slot));
      if(!row?.canLink || !window.confirm(`${uiText("Link Stash scene #", "Associer la scène Stash #")}${sid} ${uiText("to “","à « ")}${state.data.film} ${uiText("” (group #", "» (groupe #")}${id}), position ${slot} ${uiText("? Other groups will be kept.", "? Les autres groupes seront conservés.")}`))return;
    }
    state={busy:true,data:state.data,note:""};matches.set(id,state);render();
    try {
      if(slot){
        const saved=await run({...cmd,action:"link",token:state.data.token,number:Number(slot),scene:sid});
        if(saved?.linked!==sid)throw Error(uiText("Link not confirmed.", "Association non confirmée."));
        state.note=uiText("Scene linked. Undo is available in History.", "Scène associée. Annulation disponible dans Historique.");
        state.data=null;
        await reloadGroups();
        S.log=await readLog();
      }
      state.data=await run(cmd);
      if(!state.data?.rows)throw Error(uiText("Catalog unavailable.", "Catalogue indisponible."));
    } catch(e){state.note+=" "+e.message;state.data=null;}
    finally {state.busy=false;render();}
  }

  const catalogChecks = new Map();
  function catalogPanel(g) {
    if(g.scenes?.length!==1) return "";
    const sid=String(g.scenes[0].id), info=catalogChecks.get(sid);
    const explanation={busy:uiText("Reading TPDB…", "Lecture de TPDB…"),none:uiText("TPDB links this scene to no movie. Likely a standalone scene.", "TPDB ne relie cette scène à aucun film. Scène isolée probable."),
      unknown:uiText("Movie link unknown. TPDB has insufficient data.", "Lien film inconnu. TPDB ne fournit pas assez d’informations."),error:uiText("TPDB unavailable. Check again later.", "TPDB indisponible. Vérification à reprendre.")};
    const films=(info?.films||[]).map(f=>esc(f.name)+" · "+(f.count?f.count+uiText(" scene(s) in catalog", " scène(s) au catalogue"):uiText("unknown scene count", "nombre de scènes inconnu"))+
      (f.number?uiText(" · local scene # ", " · scène locale nº ")+f.number:uiText(" · confirm position", " · position à confirmer"))).join("<br>");
    return `<div class="mv-note" role="status">${uiText("1 local record ·", "1 fiche locale ·")} `+
      auditButton("catalog",sid,uiText("Check related movies on TPDB", "Vérifier les films associés sur TPDB"))+
      (info?"<br>"+(films||explanation[info.state]||explanation.unknown):"")+"</div>";
  }
  function auditDetails(row) {
    const g = row.g, c = groupCand(g), order = new Map(row.slots);
    const others = row.twins.filter(x => x !== String(g.id));
    const links = (g.urls || []).filter(u => /^https?:\/\//i.test(u)).map(u =>
      '<a class="mv-link" rel="noopener noreferrer" target="_blank" href="' + esc(u) + '">' + esc(u) + '</a>');
    return '<div class="mv-cbody" style="overflow-wrap:anywhere">' +
      (links.length ? links.join("<br>") : uiText("No catalog link", "Aucun lien de catalogue")) + splitPanel(g,S.server?.splitter) + matchPanel(g) + catalogPanel(g) +
      '<div class="mv-line">' + auditButton("edit",g.id,uiText("Edit details", "Corriger la fiche")) + auditButton("lookup",g.id,uiText("Metadata and order", "Métadonnées et ordre")) +
      (row.issues.length?auditButton(row.verified?"reopen":"verify",g.id,row.verified?uiText("Reopen identification", "Réouvrir l’identification"):uiText("Confirm identification", "Valider cette identification")):"") + '</div>' +
      (row.issues.length?`<div class="mv-muted">${uiText("Confirmation is saved in this browser only. Changed evidence triggers another review.", "Validation dans ce navigateur uniquement. Un changement des indices réactive la vérification.")}</div>`:"") +
      (others.length ? `<p>${uiText("Keep #", "Conserver #")}` + esc(g.id) + ` ${uiText("and its metadata. Only duplicates without extra information can be removed.", "et ses métadonnées. Seuls les doublons sans donnée supplémentaire peuvent être retirés.")}</p><div class="mv-line">` +
        others.map(x => auditButton("merge",x,uiText("Compare and merge #", "Comparer et fusionner #") + x + " → #" + g.id, 'data-keep="' + esc(g.id) + '"')).join("") + '</div>' : "") +
      (c.scenes.length && c.scenes.length <= 100 ? reviewPanel(c, {}, c.scenes, order) : "") +
      '<div style="max-height:270px;overflow:auto">' + c.scenes.map(x =>
        '<div class="mv-line"><a class="mv-link" href="/scenes/' + esc(x.id) + '" target="_blank" rel="noopener">#' + esc(x.id) + '</a> · ' +
        esc(x.scene.files?.[0]?.basename || x.scene.title) + '</div>').join("") + '</div></div>';
  }
  function renderAudit() {
    const rows = reviewedRows(), a = auditUI;
    const families = rows.filter(r => r.twins[0] === String(r.g.id));
    const surplus = families.reduce((n,r) => n + r.twins.length - 1, 0);
    const filters = [["active",uiText("To do", "À traiter"),r=>r.active],["dups",uiText("Duplicates", "Doublons"),r=>r.twins.length],["wrong","Identification",r=>r.pending.length],
      ["conflict",uiText("Conflicts", "Conflits"),r=>r.conflicts.size],["gaps",uiText("Missing data", "Données manquantes"),r=>r.missing.length],["verified",uiText("Verified", "Validées"),r=>r.verified],["all",uiText("All", "Tous"),()=>true]];
    const tabs = filters.map(([k,label,fn]) => auditButton("filter", k, label + " · " + rows.filter(fn).length,
      'aria-pressed="' + (a.filter === k) + '" ' + (a.filter === k ? 'style="background:#17665c;color:white"' : ""))).join("");
    const head = `<div class="mv-card"><div class="mv-ch"><b>${uiText("Group audit", "Audit des groupes")}</b><span class="mv-grow"></span>` +
      auditButton("reload","",uiText("Refresh", "Actualiser")) + auditButton("history","",uiText("Correction history", "Historique des corrections")) +
      '</div><div class="mv-cbody"><b>' + families.length + uiText(" duplicate sets · ", " séries de doublons · ") + surplus + ` ${uiText("potentially redundant groups", "groupes potentiellement superflus")}</b>` +
      `<p class="mv-muted">${uiText("Corrected records leave “To do” when no warnings remain. Missing fields are tracked separately.", "Les fiches corrigées quittent « À traiter » quand il ne reste aucune alerte. Les champs absents sont suivis séparément.")}</p>` +
      '<div class="mv-line">' + tabs + `</div><input class="mv-input" data-a="audit-query" placeholder="${uiText("Title, studio or group number", "Titre, studio ou numéro de groupe")}" aria-label="${uiText("Find a group", "Rechercher un groupe")}" value="` + esc(a.query) + '">' +
      (a.error ? '<div class="mv-err">' + esc(a.error) + '</div>' : "") + '</div></div>';
    if (a.events) return head + '<div class="mv-card"><div class="mv-cbody">' + auditButton("close","",uiText("Back to audit", "Retour à l’audit")) +
      (a.events.length ? a.events.map(e => '<div class="mv-line">' + esc(new Date(+e.key/1000).toLocaleString()) +
        ' · #' + esc(e.id) + ' ' + esc(e.name) + (e.keep ? ' → #' + esc(e.keep) : ' · Correction') +
        (["done","restoring"].includes(e.state) ? auditButton("undo",e.key,e.state === "done" ? uiText("Cancel", "Annuler") : uiText("Resume restore", "Reprendre la restauration")) :
          e.state === "undone" ? uiText(" · Undone", " · Annulé") + (e.restored ? ' · #' + esc(e.restored) : '') : uiText(" · Check status", " · État à contrôler")) + '</div>').join("") :
        `<p>${uiText("No corrections in this tab.", "Aucune correction dans cet onglet.")}</p>`) + '</div></div>';
    const list = rows.filter(filters.find(x => x[0] === a.filter)[2]);
    return head + (list.map(r => {
      const g = r.g, id = String(g.id), open = a.selected === id;
      const notes = [r.twins.length ? uiText("Duplicates · #", "Doublons · #") + r.twins.join(", #") : "", ...r.conflicts, ...r.pending].filter(Boolean);
      return '<div class="mv-card" data-audit-row="' + esc([id,g.name,g.studio?.name].join(" ").toLowerCase()) + '"><div class="mv-ch">' +
        '<b>#' + esc(id) + ' · ' + esc(g.name) + (r.verified?uiText(" · Identification confirmed", " · Identification validée"):"") + '</b><span class="mv-grow"></span>' + auditButton("open",id,open ? uiText("Close", "Fermer") : uiText("Review", "Examiner")) +
        '</div><div class="mv-cbody">' + esc([g.studio?.name,g.date,r.slots.length + uiText(" scene(s)", " scène(s)")].filter(Boolean).join(" · ")) +
        (notes.length ? '<div class="mv-note mv-warnt">' + notes.map(esc).join(" · ") + '</div>' : "") +
        (r.titles.size ? `<div>${uiText("Files ·", "Fichiers ·")} ` + esc([...r.titles].slice(0,3).join(", ")) + '</div>' : "") +
        (r.missing.length ? `<div class="mv-muted">${uiText("Missing ·", "Manque ·")} ` + esc(r.missing.join(", ")) + '</div>' : "") +
        '</div>' + (open ? auditDetails(r) : "") + '</div>';
    }).join("") || `<div class="mv-note">${uiText("No groups match this filter.", "Aucun groupe pour ce filtre.")}</div>`);
  }

  function auditEdit(g) {
    return new Promise(resolve => {
      const dlg = document.createElement("dialog");
      dlg.style.cssText = "background:#172331;color:#edf4fa;border:1px solid #618295;border-radius:12px;padding:24px;width:min(560px,92vw)";
      const fields = [["name",uiText("Title", "Titre"),g.name],["date",uiText("Date (YYYY-MM-DD)", "Date (AAAA-MM-JJ)"),g.date],["studio_id",uiText("Existing studio ID", "Identifiant du studio existant"),g.studio?.id],["urls",uiText("Links (one per line)", "Liens (un par ligne)"),(g.urls || []).join("\n")]];
      dlg.innerHTML = `<form method="dialog"><h4>${uiText("Edit group #", "Corriger le groupe #")}` + esc(g.id) + '</h4>' + fields.map(([k,l,v]) =>
        '<label style="display:block;margin:10px 0">' + l + '<textarea style="display:block;width:100%;padding:6px" name="' + k + '" rows="' + (k === "urls" ? 4 : 1) + '">' + esc(v || "") + '</textarea></label>').join("") +
        `<button class="btn btn-secondary" value="cancel">${uiText("Close", "Fermer")}</button> <button class="btn btn-primary" value="ok">${uiText("Preview changes", "Voir les changements")}</button></form>`;
      dlg.onclose = () => {
        const patch = {};
        for (const [key,,value] of fields) {
          const s = dlg.querySelector('[name="' + key + '"]').value.trim();
          if (s !== String(value || "")) patch[key] = key === "urls" ? s.split("\n").map(v=>v.trim()).filter(Boolean) : s || null;
        }
        dlg.remove();
        resolve(dlg.returnValue === "ok" ? patch : null);
      };
      document.body.appendChild(dlg); dlg.showModal();
    });
  }
  function filterAudit() {
    const input = pageEl.querySelector('[data-a="audit-query"]');
    if (!input) return;
    input.oninput = () => {
      auditUI.query = input.value;
      for (const el of pageEl.querySelectorAll("[data-audit-row]"))
        el.style.display = el.dataset.auditRow.includes(input.value.trim().toLowerCase()) ? "" : "none";
    };
    input.oninput();
  }
  async function auditAction(d) {
    const a = auditUI, act = d.act.slice(6), id = d.id;
    if (a.busy) return;
    a.error = "";
    if (act === "filter" || act === "close") { a.filter = id || "active"; a.events = null; a.selected = ""; render(); return; }
    if (act==="catalog") {
      if(catalogChecks.get(id)?.state==="busy")return;
      catalogChecks.set(id,{state:"busy"}); render();
      try { catalogChecks.set(id,await serverOp("sceneCatalog",{scene:id}) || {state:"error"}); }
      catch (_) { catalogChecks.set(id,{state:"error"}); }
      render(); return;
    }
    if (act==="verify" || act==="reopen") {
      const row=reviewedRows().find(r=>String(r.g.id)===id);
      if(!row?.issues.length)return;
      try {
        if(act==="verify")localStorage.setItem(row.key,auditEvidence(row));
        else localStorage.removeItem(row.key);
        const fresh=reviewedRows().find(r=>r.key===row.key);
        S.msg=(fresh.verified?uiText("Identification confirmed. ", "Identification validée. "):uiText("Identification reopened. ", "Identification réouverte. "))+auditFeedback(fresh);
        a.selected="";
      } catch (_) { a.error=uiText("Local storage unavailable. Confirmation not saved.", "Stockage local indisponible. Validation non enregistrée."); }
      render();return;
    }
    if (act === "open") { a.selected = a.selected === id ? "" : id; render(); return; }
    if (act === "lookup") { setTab("movies"); S.gfilter="all"; S.gopen=id; render(); openFocus(id); return; }
    if (S.busy || runActive()) { a.error=uiText("Wait for the current operation to finish.", "Attends la fin du traitement en cours."); render(); return; }
    a.busy = true;
    try {
      if (act === "history") { a.events = (await auditOp({action:"history"})).events; return; }
      if (act === "undo") {
        if (!window.confirm(uiText("Undo this correction? Undoing a merge recreates the group with a new ID.", "Annuler cette correction ? Une fusion annulée recrée le groupe avec un nouvel identifiant."))) return;
        const r = await auditOp({action:"undo",key:id});
        S.msg = r.restored ? uiText("Group restored · #", "Groupe restauré · #") + r.restored : uiText("Correction undone.", "Correction annulée.");
      } else if (act === "edit" || act === "merge") {
        const cmd = {action:act,id,keep:d.keep};
        if (act === "edit") {
          cmd.patch = await auditEdit(groupById(id));
          if (!cmd.patch) return;
          if (!Object.keys(cmd.patch).length) {a.error=uiText("No changes. To accept a reissue, use “Confirm identification”.", "Aucun changement. Pour accepter une réédition, utilise « Valider cette identification ».");return;}
        }
        const preview = await auditOp(cmd);
        const text = act === "merge" ? uiText("Keep #", "Conserver #") + d.keep + uiText(" and delete the duplicate record #", " et supprimer la fiche redondante #") + id +
          ". Les " + preview.count + uiText(" scenes stay with the retained group. Undo creates a new ID.", " scènes restent sur le groupe conservé. Annuler recréera un autre identifiant.") :
          Object.entries(preview.patch).map(([k,v])=> k + " · " + JSON.stringify(preview.before[k]) + " → " + JSON.stringify(v)).join("\n");
        if (!window.confirm(preview.name + " (#" + id + ")\n\n" + text + uiText("\n\nConfirm this action?", "\n\nConfirmer cette opération ?"))) return;
        const saved = await auditOp({...cmd,token:preview.token});
        if (!saved?.ok) throw Error(uiText("Check the result in Stash.", "Réponse à vérifier dans Stash."));
        S.msg=uiText("Correction saved.", "Correction enregistrée.");
      } else if (act !== "reload") return;
      a.selected = ""; a.events = null; reviews.clear();
      await reloadGroups();
      if(act==="edit"){
        const row=reviewedRows().find(r=>String(r.g.id)===id);
        if(row)S.msg+=" "+auditFeedback(row);
      }
    } catch (e) { a.error = e.message || String(e); }
    finally { a.busy = false; render(); }
  }

  function renderHistory() {
    const L = S.log.slice().reverse();
    if (!L.length) return emptyHtml(uiText("Nothing yet.", "Aucun changement."), uiText("Every change shows up here and can be undone.", "Les modifications apparaissent ici et peuvent être annulées."));
    return `<div class="mv-intro">${uiText("Undo puts things back as they were. Added covers stay.", "Annuler restaure les valeurs précédentes. Les jaquettes ajoutées restent.")}</div>
      ${L.map((b) => `<div class="mv-card mv-hrow${b.undone ? " mv-done" : ""}"><div class="mv-cmain"><b>${esc(b.label || b.kind)}</b>
        <div class="mv-csub">${fmtAgo(b.at, Date.now())} · ${esc(batchWords(b))}${b.undone ? uiText(" · undone", " · annulé") : ""}</div></div>
        ${b.undone ? "" : `<button class="mv-btn${S.armed === b.id ? " mv-danger" : ""}" data-undo="${esc(b.id)}">${ic("undo")} ${S.armed === b.id ? uiText("Click again to undo", "Clique à nouveau pour annuler") : uiText("Undo", "Annuler")}</button>`}</div>`).join("")}`;
  }

  // ── Events ─────────────────────────────────────────────────────────────────

  let armTimer = 0;
  function onClick(ev) {
    const playMovie=ev.target.closest?.("[data-movie-play]");
    if(playMovie){ev.preventDefault();loadMovieQueue(playMovie.dataset.moviePlay);return;}
    const proofButton=ev.target.closest?.("[data-proof]");
    if(proofButton){ev.preventDefault();checkProof(proofButton.dataset);return;}
    const matchButton=ev.target.closest?.("[data-match]");
    if(matchButton){ev.preventDefault();checkMatches(matchButton.dataset);return;}
    const edition=ev.target.closest?.("[data-edition]");
    if(edition){ev.preventDefault();changeEdition(edition);return;}
    const splitFile=ev.target.closest?.("[data-split-file]");
    if(splitFile){ev.preventDefault();openGroupSplit(splitFile);return}
    const guide=ev.target.closest?.("[data-v3]");
    if(guide){ev.preventDefault();deskAction(guide.dataset.v3,guide.dataset.id);return}
    const fi=ev.target.closest?.("[data-fi]");
    if(fi){ev.preventDefault();filmAction(fi.dataset);return}
    if(ev.target.closest?.(".mv-films")&&!ev.target.closest?.("[data-go],button[data-tab]"))return;
    // audit 2026-11-10 (D7): a sheet that was clicked in (a tick, a switch) is not closed by a stray click outside
    if (S.sheet && ev.target.closest && ev.target.closest(".mv-sheet") && !ev.target.closest('[data-act="closesheet"]')) S.sheet.touched = true;
    const t = ev.target.closest && ev.target.closest("[data-tab],[data-filter],[data-tick],[data-open],[data-relook],[data-tog],[data-act],[data-go],[data-gf],[data-gopen],[data-gsel],[data-glook],[data-fill],[data-addurl],[data-saveorder],[data-undo],[data-usepick],[data-nopick],[data-notit],[data-makeone],[data-cbf],[data-cbsave],[data-cbskip],[data-cbopen],[data-sheetoff],[data-fopen]");
    if (!t || !pageEl.contains(t)) return;
    if (ev.target.closest("input,select,textarea") || t.classList.contains("mv")) return;
    if (ev.target.closest("[data-sxs-host]")) return;   // 1.9.4: the Settings cards handle their own clicks (the root's data-tab would match)
    const d = t.dataset;
    if (d.cbopen) handOver(d.cbopen);
    if (d.tab) { leaveFocus(); setTab(d.tab); if(d.tab!=="full"&&!S.groups)loadAll(); else if(d.tab==="find" && !runActive() && !S.refreshing) loadAll(true); S.armed = false; S.msg = ""; render(); return; }
    if (d.act==="group-review"){setDone(S.groups.find(g=>String(g.id)===d.id),d.back==="yes",true);return;}
    if (d.act==="manual-done"){setDone(candOf(d.key),d.mark==="yes");return;}
    if (d.filter) { S.filter = d.filter; S.shown = 40; render(); return; }
    if (d.tick) {
      const c = candOf(d.tick);
      if (c) { const on = ticked(c); if (c.byName) { if (on) S.on.delete(c.key); else S.on.add(c.key); } else if (on) S.off.add(c.key); else S.off.delete(c.key); }
      render(); return;
    }
    // 1.9.0: By folder
    if (d.fopen) { const [k, u] = d.fopen.split("|under"); openFolder(k, u !== undefined); return; }
    if (d.sheetoff) { const X = S.sheet; if (X && X.off) { if (X.off.has(d.sheetoff)) X.off.delete(d.sheetoff); else X.off.add(d.sheetoff); render(); } return; }
    if (d.gsel) { if (S.gsel.has(d.gsel)) S.gsel.delete(d.gsel); else S.gsel.add(d.gsel); render(); return; }
    if (d.act?.startsWith("audit-")) { auditAction(d); return; }
    if (d.act === "cast-review" || d.act === "cast-undo") {
      const g = d.key.startsWith("g:") && groupById(d.key.slice(2));
      const c = g ? groupCand(g) : candOf(d.key), r = g ? {} : S.look.get(d.key);
      if (c && r) castAction(c, reviews.get(reviewKey(c, r)), d.scene, d.act === "cast-undo");
      return;
    }
    if (d.act === "scene-meta") {
      const g=d.key.startsWith("g:") && groupById(d.key.slice(2));
      const c=g?groupCand(g):candOf(d.key), r=g?{}:S.look.get(d.key);
      if(c && r) enrichScene(c,reviews.get(reviewKey(c,r)),d.scene);
      return;
    }
    if (d.act==="setup-done") {
      setupClosed=true;
      try { localStorage.setItem(setupFlag,"1"); } catch {}
      render();return;
    }
    if (d.relook) {
      const c = candOf(d.relook);
      if (c) { S.look.delete(c.key); S.order.delete(c.key); S.look.set(c.key, { state: "busy" }); render();
        lookUp(c, true).then((r) => S.look.set(c.key, { state: "ok", ...r })).catch((e) => S.look.set(c.key, { state: "err", err: e.message })).then(render); }
      return;
    }
    if (d.open) {
      const c = candOf(d.open);
      if (!c) return;
      if (S.open.has(c.key)) { S.open.delete(c.key); render(); } else { S.open.add(c.key); openCand(c).then(()=>{const r=S.look.get(c.key);if(r?.state==="ok" && S.open.has(c.key))runReview(c,r,true);}); render(); }
      return;
    }
    if (d.tog) { toggle(d.tog); return; }
    if (d.go) {
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey) { if (!t.matches("a[href]")) { ev.preventDefault(); window.open(d.go, "_blank", "noopener"); } return; }
      ev.preventDefault();
      navigate(d.go);
      return;
    }
    if (d.usepick) {
      // a link inside the card (the movie's page on the site) stays a link
      if (ev.target.closest("a[href]") && t.contains(ev.target.closest("a[href]"))) return;
      const pos=d.usepick.lastIndexOf("|"), key=d.usepick.slice(0,pos), i=d.usepick.slice(pos+1);
      const x = ((S.look.get(key) || {}).choices || [])[Number(i)];
      if (!x) return;
      const before = S.pick.get(key) || null;
      repick(key, { src: x.src, url: x.url, title: x.title, score: x.score, auto: false })
        .then(() => {
          const r=S.look.get(key);
          if(r?.state!=="ok" || r.pick?.url!==x.url) return;
          if(d.create && r.movie?.sceneSource) openSheet("make",[key]);
          else findStatus(`${uiText("Selected edition · “", "Édition retenue · “")}${x.title}”.`, "done", () => repick(key,before));
        });
      return;
    }
    if (d.nopick) { repick(d.nopick, { none: true }); return; }
    if (d.notit) { if (S.showChoices.has(d.notit)) S.showChoices.delete(d.notit); else S.showChoices.add(d.notit); render(); return; }
    if (d.makeone) { openSheet("make", [d.makeone]); return; }
    if (d.cbf) { CB.filter = d.cbf; render(); return; }
    if (d.cbsave) { saveGuesses([d.cbsave]); return; }
    if (d.cbskip) { CB.res.set(d.cbskip, { state: "skipped" }); render(); return; }

    if (d.gf) { S.gfilter = d.gf; S.gshown = 60; render(); return; }
    if (d.gopen) { S.gopen = S.gopen === d.gopen ? null : d.gopen; S.paste = ""; render(); return; }
    if (d.glook) { const g = groupById(d.glook); if (g) lookGroup(g); return; }
    if (d.fill) { openSheet("fill", [`g:${d.fill}`]); return; }
    if (d.addurl) { const g = groupById(d.addurl); if (g) addUrl(g); return; }
    if (d.saveorder) {
      const g = groupById(d.saveorder);
      if (!g) return;
      const rows = [...pageEl.querySelectorAll(`[data-gnum^="${CSS.escape(g.id)}|"]`)].map((el) => ({ id: el.dataset.gnum.split("|")[1], n: parseInt(el.value, 10) }))
        .filter((r) => r.n > 0);
      S.busy = uiText("Saving the order…", "Enregistrement de l’ordre…"); render();
      // 1.8.0 (audit 2026-11-10): "History can undo it." carries the Undo
      let saved = "";
      saveOrder(g, rows).then((id) => { saved = id; refetchSoon(); return reloadGroups(); })
        .then(() => { S.busy = ""; noteMsg(uiText("Order saved. History can undo it.", "Ordre enregistré. Annulation possible dans Historique."), false, { label: uiText("Undo", "Annuler"), fn: () => undo(saved) }); })
        .catch((e) => { S.busy = ""; noteMsg(`${uiText("Not saved:", "Non enregistré :")} ${e.message}`, true, saved ? { label: uiText("Undo", "Annuler"), fn: () => undo(saved) } : null); });
      return;
    }
    if (d.undo) {
      // click again: 6 s armed, and not within 400 ms of the first click (audit 2026-11-10: a double-click undid at once)
      if (S.armed !== d.undo) { S.armed = d.undo; S.armedAt = Date.now(); clearTimeout(armTimer); armTimer = setTimeout(() => { S.armed = false; render(); }, ARM_MS); render(); refocus(`[data-undo="${CSS.escape(d.undo)}"]`); return; }
      if (!armReady(S.armedAt, Date.now())) return;
      clearTimeout(armTimer);
      undo(d.undo); return;
    }
    const a = d.act;
    if (a === "more") { S.shown += 40; render(); }
    else if (a === "gmore") { S.gshown += 60; render(); }
    else if (a === "refresh") { SETTINGS.forget(); S.look.clear(); S.order.clear(); CB.counts = null; loadAll(true); }
    else if (a === "retry") loadAll();
    else if (a === "settings") { leaveFocus(); setTab("sources"); render(); }   // 1.9.4: the old Settings button's action opens the Settings tab
    else if (a === "setup") { S.setupOpen = true; render(); }
    else if (a === "setupdone") { S.setupOpen = false; setPref("setupSeen", true); render(); }
    else if (a === "dismissmsg") { S.msg = ""; render(); }
    else if (a === "flowstep") { S.flowView = d.step || null; render(); }
    else if (a === "unfocus") { leaveFocus(); render(); }
    else if (a === "tickall" || a === "ticknone") {
      for (const c of S.cands.filter((x) => visible(x) && filterHit(x))) {
        if (c.byName) { if (a === "tickall") S.on.add(c.key); else S.on.delete(c.key); }
        else if (a === "tickall") S.off.delete(c.key); else S.off.add(c.key);
      }
      render();
    } else if (a === "gselall" || a === "gselnone") {
      const list = S.gfilter === "gaps" ? (S.groups || []).filter((g) => gaps(g).length) : S.gfilter === "nolink" ? (S.groups || []).filter((g) => !groupCand(g).links.length) : (S.groups || []);
      for (const g of list) { if (a === "gselall") S.gsel.add(g.id); else S.gsel.delete(g.id); }
      render();
    } else if (a === "make") openSheet("make", S.cands.filter((c) => visible(c) && ticked(c) && filterHit(c)).map((c) => c.key));
    else if (a === "readysheet") openSheet("make", pileList("ready").map((c) => c.key), { ready: true, off: new Set() });
    // 1.9.0: By folder
    else if (a === "freadysheet") openSheet("make", (S.fold.cands || []).filter((c) => pileOf(statusOf(c)) === "ready").map((c) => c.key), { ready: true, off: new Set() });
    else if (a === "flook" || a === "flookagain") folderLook(a === "flookagain");
    else if (a === "fstop") { if (S.fold.look) { S.fold.look.stop = true; render(); } }
    else if (a === "fback") { if (!(S.fold.look && S.fold.look.on)) { S.fold.key = ""; S.fold.scenes = null; S.fold.cands = null; S.fold.look = null; render(); } }
    else if (a === "fmore") { S.fold.fshown += 60; drawFolderList(); }
    else if (a === "fcmore") { S.fold.shown += 40; render(); }
    else if (a === "freread") { S.fold.err = ""; readFolders(); }
    else if (a === "funder") { if (S.fold.key) openFolder(S.fold.key, !S.fold.under); }
    // 1.8.0 (audit 2026-11-10): every scan starts from its sheet
    else if (a === "scan") openScanSheet("all", a);
    else if (a === "scantodo") openScanSheet("todo", a);
    else if (a === "rescan") openScanSheet("again", a);
    else if (a === "scango" && S.sheet && S.sheet.kind === "scan") { const m = S.sheet.mode; startScan(scanSheetList(m), m === "again"); }
    else if (a === "reviewpick") {
      // the movies that need a pick, opened in the list below with their choices
      const list = pileList("pick");
      S.filter = "pick"; S.shown = Math.max(40, Math.min(list.length, 80));
      for (const c of list.slice(0, S.shown)) S.open.add(c.key);
      render();
      const el = pageEl.querySelector('[data-a="list"]');
      if (el) el.scrollIntoView({ block: "start", behavior: "smooth" });
    }
    else if (a === "statfn") { const st = S.stat; if (st && st.fn) { S.stat = null; drawStat(); st.fn(); } }
    else if (a === "fillsel") {
      const G = S.groups || [];
      const list = S.gfilter === "gaps" ? G.filter((g) => gaps(g).length) : S.gfilter === "nolink" ? G.filter((g) => !groupCand(g).links.length) : G;
      const sel = list.filter((g) => S.gsel.has(g.id));
      openSheet("fill", (sel.length ? sel : list.filter((g) => gaps(g).length && canLook(g))).map((g) => `g:${g.id}`));
    }
    else if (a === "veilclose" && S.sheet && S.sheet.touched) { if (!S.sheet.nudged) { S.sheet.nudged = true; showToast(uiText("Your picks are kept. Close with × or Cancel.", "Sélection conservée. Ferme avec × ou Annuler."), "info"); } }
    else if (a === "closesheet" || a === "veilclose") { closeSheet(); }
    else if (a === "runbg") startSheet("bg");
    else if (a === "runhere") startSheet("here");
    else if (a === "stop") stopRun();
    else if (a === "cbfind") findAllChapters();
    else if (a === "cbmove") moveChapterMarkers();
    else if (a === "cbstop") { if (CB.run) CB.run.stop = true; }
    else if (a === "cbsaveexact") saveGuesses([...CB.res].filter(([, r]) => r.state === "exact").map(([k]) => k));
    else if (a === "cbsaveall") saveGuesses([...CB.res].filter(([, r]) => (CB.filter === "estimated" ? r.state === "estimated" : r.state === "exact" || r.state === "estimated")).map(([k]) => k));
    else if (a === "dismissrun") { if (S.run) setPref("runSeen", S.run.id); S.run = null; render(); }
    else if (a === "showpicks") {
      S.pickKeys = new Set(((S.run && S.run.results) || []).filter((x) => /pick/.test(x.why || "")).map((x) => x.key));
      setTab("find"); S.filter = "pick"; S.shown = 40; render();
    }
  }
  // Toggles: the sheet's options, the defaults, and the two settings that
  // live in Stash's plugin config (so Stash's own plugin page shows them too).
  function leaveFocus() {
    if (!S.focusId) return;
    S.focusId = null; S.focus = null; S.gfilter = "all";
    if (location.search) history.replaceState(history.state, "", PAGE_PATH + (TAB_NAMES.includes(S.tab) ? `?tab=${S.tab}` : ""));
  }
  function toggle(k) {
    const [scope, name] = k.split(".");
    if (scope === "opt" && S.sheet) { S.sheet.opts[name] = !S.sheet.opts[name]; render(); return; }
    if (scope === "def") {
      S.defaults[name] = !S.defaults[name];
      const v = S.defaults[name];
      updateConfig((mine) => ({ ...mine, sceneDefaults: JSON.stringify({ ...storedJson(mine, "sceneDefaults", {}, isMap), [name]: v }) }))
        .catch((e) => { S.msg = `${uiText("Not saved:", "Non enregistré :")} ${e.message}`; render(); });
      render(); return;
    }
    // 1.9.4: the Groups name and C key switches (scope "set") and the key box's saveKey are the Settings tab's
    // cards now (SETTINGS)
  }
  async function lookGroup(g) {
    const key = `g:${g.id}`;
    S.look.set(key, { state: "busy" }); render();
    try { S.look.set(key, { state: "ok", ...(await lookUp(groupCand(g), true)) }); }
    catch (e) { S.look.set(key, { state: "err", err: e.message }); }
    render();
  }
  async function addUrl(g) {
    const url = S.paste.trim();
    if (!movieKeyOf(url)) { S.msg = uiText("That link is not a movie page Movies Toolkit can read.", "Ce lien ne correspond pas à une page de film compatible."); render(); return; }
    if ((g.urls || []).includes(url)) return;
    const batchId = `b${Date.now()}`;
    try {
      // the links read just before the write: the page's copy can be older
      // than a link added since in Stash or another tab (rule 5)
      const d = await gql(`query ($id: ID!) { findGroup(id: $id) { id urls } }`, { id: g.id });
      if (!d || !d.findGroup) throw new Error(uiText("the movie is gone from Stash", "film absent de Stash"));
      const urls = d.findGroup.urls || [];
      g.urls = urls;
      if (urls.includes(url)) { S.paste = ""; render(); return; }
      await updateLog((L) => L.concat({ id: batchId, at: Date.now(), kind: "link", label: `${uiText("Added a link to", "Lien ajouté à")} ${g.name}`,
        groups: [{ id: g.id, made: false, before: { urls }, after: { urls: urls.concat(url) } }], scenes: [] }));
      await gql(M.groupUpdate, { i: { id: g.id, urls: urls.concat(url) } });
      g.urls = urls.concat(url);
      refetchSoon();
      S.paste = "";
      await lookGroup(g);
    } catch (e) { S.msg = `${uiText("Not added:", "Ajout impossible :")} ${e.message}`; render(); }
  }
  function onInput(ev) {
    if(ev.target.matches?.("[data-movies-language]")) {
      if(ev.target.value===uiLanguage) return;
      uiLanguage=ev.target.value==="fr"?"fr":"en";
      try { localStorage.setItem("movies.ui.language",uiLanguage); } catch (_) {
        S.msg=uiText("Language changed for this page only.","Langue modifiée pour cette page uniquement.");
      }
      SETTINGS.forget(); SETTINGS=buildSettings();
      renderNow(); return;
    }
    if(ev.target.matches?.("[data-nav-place]")){setPref("toolkitPlace",ev.target.value);filmNav();return;}
    if(ev.target.closest?.(".mv-films")){filmInput(ev.target);return}
    const t = ev.target;
    if (t.dataset.a === "paste") { S.paste = t.value; return; }
    // 1.9.0: By folder's filter redraws only the list (the box keeps its focus)
    if (t.dataset.a === "fq") { S.fold.q = t.value; S.fold.fshown = 60; drawFolderList(); return; }
    if (t.dataset.num) {
      const [key, id] = t.dataset.num.split("|");
      const n = parseInt(t.value, 10);
      if (n > 0 && S.order.has(key)) S.order.get(key).set(id, n);
    }
  }

  let openingReviewLink = false;
  function mountPage(el) {
    injectStyles();
    pageEl = el;
    settingsShown = false;   // 1.9.4: back on the page, the Settings tab reads the settings again
    // back on the page while a run goes: the 3 s poll again, not after the 30 s wait
    if (pollSlow && runActive()) { clearTimeout(pollTimer); pollSlow = false; pollTimer = setTimeout(pollRun, 300); }
    el.addEventListener("click", onClick);
    // Middle-click (or Ctrl/Cmd/Shift-click) on anything that goes to a page
    // opens it in a new tab, as a link would; most of these are buttons and
    // rows, not <a href> (user report: middle-click did nothing). The
    // mousedown stops Chrome's autoscroll from starting first. A real link
    // is left to the browser.
    const goEl = (ev) => { const g = ev.target.closest && ev.target.closest("[data-go]"); return g && el.contains(g) && g.dataset.go && g.dataset.go !== "#" && !g.matches("a[href]") ? g : null; };
    el.addEventListener("mousedown", (ev) => {
      const co = ev.button === 1 && ev.target.closest && ev.target.closest("[data-cbopen]");
      if (co) handOver(co.dataset.cbopen);
      if (ev.button === 1 && goEl(ev)) ev.preventDefault();
    });
    el.addEventListener("auxclick", (ev) => {
      const g = ev.button === 1 && goEl(ev);
      if (g) { ev.preventDefault(); window.open(g.dataset.go, "_blank", "noopener"); }
    });
    el.addEventListener("input", onInput);
    // keep Stash's and QuickTools' keys out of the boxes; Esc closes the sheet
    // (in a text box it only leaves the box: the document listener, audit K2)
    el.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && S.sheet && !RT.isTextEntry(ev.target)) { S.sheet = null; render(); return; }
      if (ev.target.tagName === "INPUT") { ev.stopPropagation(); return; }
      // a focused match card picks on Enter or Space; the key goes no further
      // (1.9.0: and a folder of By folder opens)
      const card = ev.target.closest && ev.target.closest("[data-usepick],[data-fopen]");
      if (card && pickKey(ev)) { ev.preventDefault(); ev.stopPropagation(); if (!ev.repeat) card.click(); }
    });
    tabFromAddress();
    const q = new URLSearchParams(location.search).get("g");
    if (q) openFocus(q);
    if(!q&&S.tab==="full"){
      render();
      readSetup().then(st=>{S.setup=st;render();}).catch(()=>{});
      checkServer();
      const id=new URLSearchParams(location.search).get("split");
      if(id && /^[1-9][0-9]{0,15}$/.test(id) && !openingReviewLink){
        openingReviewLink=true;
        filmReview(id).catch(e=>showToast(e.message,"error")).finally(()=>{openingReviewLink=false});
      }
      return;
    }
    // back after a while: show what was read, and read again
    if (S.cands) { render(); if (Date.now() - S.readAt > 10 * 60000 && !runActive()) loadAll(); } else loadAll();
  }

  const hasPage = (function registerPage() {
    const api = window.PluginApi;
    if (!api || !api.register || typeof api.register.route !== "function" || !api.React) return false;
    const R = api.React;
    function MoviesPage() {
      const ref = R.useRef(null);
      R.useEffect(() => {
        const el = ref.current;
        mountPage(el);
        return () => { if (pageEl === el) pageEl = null; syncKeys(); };
      }, []);
      return R.createElement("div", { ref, className: "mv-page" });
    }
    // the browser tab names the page (the runtime's pageTitle, 2026-12-15)
    RT.pageTitle(PAGE_PATH, "Movies Toolkit");
    try { api.register.route(PAGE_PATH, MoviesPage); return true; }
    catch (e) { log(`${uiText("Page not registered:", "Page non enregistrée :")} ${e.message}`, "error"); return false; }
  })();
  function filmPlace(){
    const p=prefs();
    return ["menu","bar","off"].includes(p.toolkitPlace)?p.toolkitPlace:p.entry==="off"?"off":"bar";
  }
  function filmNav(){
    if(!hasPage)return;
    const mode=filmPlace(),menu=mode==="menu";
    const host=mode==="off"?null:document.querySelector(menu?".top-nav .navbar-collapse .navbar-nav":".top-nav .navbar-buttons");
    const old=document.querySelector(".mv-film-nav");
    if(old && old.parentElement===host && old.dataset.place===mode)return;
    old?.remove();
    if(!host)return;
    const node=document.createElement("div"),a=document.createElement("a");
    node.className="mv-film-nav"+(menu?" nav-link col-4 col-sm-3 col-md-2 col-lg-auto":"");
    node.dataset.place=mode;
    a.href=PAGE_PATH+"?tab=full";a.title="Movies Toolkit";a.setAttribute("aria-label","Movies Toolkit");
    a.className="minimal btn btn-primary "+(menu?"p-4 p-xl-2 d-flex d-xl-inline-block flex-column justify-content-between align-items-center":"nav-utility");
    a.innerHTML='<svg class="fa-icon nav-menu-icon d-block d-xl-inline mb-2 mb-xl-0" aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9h18v12H3zM3 9l-1-5 18-3 1 5zM7 3l4 4m3-5 4 4"/></svg>'+(menu?"<span>Movies Toolkit</span>":'<span class="d-none d-xl-inline ml-2">Movies Toolkit</span>');
    if(!menu)a.querySelector("svg").className.baseVal="fa-icon";
    a.onclick=e=>{
      if(e.button||e.ctrlKey||e.shiftKey||e.altKey||e.metaKey)return;
      e.preventDefault();
      const toggle=document.querySelector(".top-nav .navbar-toggler[aria-expanded=true]");
      if(toggle)toggle.click();
      navigate(a.getAttribute("href"));
      if(location.pathname===PAGE_PATH&&pageEl?.isConnected){leaveFocus();setTab("full");render();}
    };
    node.appendChild(a);
    const groups=menu&&host.querySelector('a[href="/groups"]')?.closest(".nav-link");
    if(groups?.parentElement===host)groups.after(node);else host.appendChild(node);
  }

  // ═══ In Stash's own pages ══════════════════════════════════════════════════

  // 1.8.0 (audit 2026-11-10, S1): the two switches were read at script start
  // on every Stash page. Now only when a page needs them (the menu's Groups
  // label is on most pages; the C key on a scene page), and the answer is kept
  // in sessionStorage for ten minutes (nameCacheOf), so page loads within that
  // time ask nothing. The kept answer is applied at once, before any read, so
  // the label does not flicker; a fresh read that differs corrects it.
  // Leaving Stash's settings pages drops it, so a switch changed there counts
  // on the next page.
  const NAME_KEY = "moviesNameSettings";
  let keepName = null, noChapterKey = false, nameRead = null, nameWait = 0;
  function keptNames() { try { return nameCacheOf(sessionStorage.getItem(NAME_KEY), Date.now()); } catch (_) { return null; } }
  function keepNames() { try { sessionStorage.setItem(NAME_KEY, JSON.stringify({ keep: !!keepName, nokey: !!noChapterKey, at: Date.now() })); } catch (_) {} }
  function nameSettings() {
    const c = keptNames();
    if (c && keepName === null) { keepName = c.keep; noChapterKey = c.nokey; }
    if ((c && c.fresh) || nameRead || Date.now() < nameWait) return;
    nameRead = readKeepName().finally(() => { nameRead = null; });
  }
  async function readKeepName() {
    const was = keepName;
    try {
      const mine = (await gql(`{ configuration { plugins(include: ["${PLUGIN_ID}"]) } }`))?.configuration?.plugins?.[PLUGIN_ID] || {};
      keepName = !!mine.keepGroupsName; noChapterKey = !!mine.disableChapterKey;
      keepNames();
      if (!keepName) labelsSoon(0);
      // the kept answer said Movies and the fresh one says Groups: put Groups back
      if (was === false && keepName) restoreLabels();
    } catch (e) {
      // not kept after a failure: asked again in a minute; meanwhile as before (Movies)
      if (keepName === null) { keepName = false; labelsSoon(0); }
      nameWait = Date.now() + 60000;
      log(`settings not read: ${e.message}`);
    }
  }
  let lastPath = "";
  RT.onRoute((loc) => {
    const p = (loc && loc.pathname) || "";
    if (/^\/settings/.test(lastPath) && !/^\/settings/.test(p)) { try { sessionStorage.removeItem(NAME_KEY); } catch (_) {} }
    lastPath = p;
  });
  nameSettings();

  // Groups -> Movies on the menu and on tabs: only text nodes that are the
  // whole word, so names and counts are never touched.
  const LABEL_SPOTS = '.top-nav a[href="/groups"], .top-nav a[href^="/groups?"], .navbar a[href="/groups"], .nav-tabs .nav-link, .navbar .dropdown-item[href="/groups"], label.form-label, .detail-item-title';
  function renameLabels() {
    // the menu, tabs ("Groups" on a scene in several, on performers and
    // studios) and form labels (a scene's Edit tab)
    const spots = document.querySelectorAll(LABEL_SPOTS);
    // only a page with something to rename asks for the switches
    if (!spots.length) return;
    nameSettings();
    // 1.10.0 (audit 2026-12-10, L1): with renaming off nothing is watched
    // (the observers saw every change on every page); a route change
    // (labelsSoon) still lands here, and switching it on watches again
    watchLabels(keepName !== true);
    if (keepName !== false) return;
    for (const el of spots) {
      if (el.closest(".top-nav") && !el.matches('a[href="/groups"],a[href^="/groups?"]')) continue;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) { const v = movieLabel(n.nodeValue); if (v != null) n.nodeValue = v; }
    }
    // "Name | Groups | Stash" in the browser tab
    const t = document.title.replace(/(^|\| )Groupes( \||$)/, "$1Films$2").replace(/(^|\| )Groups( \||$)/, "$1Movies$2");
    if (t !== document.title) document.title = t;
  }
  // 1.9.3 (plan 2026-12-05, 3.4): the labels were looked for every 800 ms on every page (the
  // menu's Groups link is on all of them; the tabs on scene, performer, studio and tag pages; the
  // form labels on a scene's Edit tab and in the edit dialogs; the browser tab's title on Groups
  // pages). Now they are renamed after a route change and when Stash draws elements anew
  // (a MutationObserver on <body> and on <head>, for the title), at most once per 120 ms;
  // changes inside the video player and this plugin's own page do not count (labelMuts).
  // A browser without MutationObserver keeps the 800 ms check.
  let labelsDue = 0;
  function labelsSoon(ms) {
    if (labelsDue) return;
    labelsDue = setTimeout(() => { labelsDue = 0; try { renameLabels(); } catch (e) { log(e.message); } }, ms == null ? 120 : ms);
  }
  function labelMuts(list) {
    for (const m of list || []) {
      const t = m && m.target;
      if (t && typeof t.closest === "function" && t.closest(".video-js, .mv-page, #mv-chap")) continue;
      for (const n of (m && m.addedNodes) || []) if (n && n.nodeType === 1) return true;
    }
    return false;
  }
  // `labelsWatched`: this browser can watch (else the 800 ms check renames);
  // the observers themselves are on only while renaming may be on (L1)
  let labelObs = [];
  function watchLabels(on) {
    if (!on) { for (const o of labelObs) { try { o.disconnect(); } catch (_) {} } labelObs = []; return true; }
    if (labelObs.length) return true;
    if (typeof MutationObserver !== "function" || !document.body) return false;
    try {
      const b = new MutationObserver((list) => { if (labelMuts(list)) labelsSoon(); });
      b.observe(document.body, { childList: true, subtree: true });
      labelObs.push(b);
      // "Name | Groups | Stash": Stash writes the title after the page is drawn
      if (document.head) { const h = new MutationObserver(() => labelsSoon()); h.observe(document.head, { childList: true, subtree: true, characterData: true }); labelObs.push(h); }
      return true;
    } catch (_) { return false; }
  }
  const labelsWatched = watchLabels(true);
  labelsSoon(300);
  // The other way, for a kept answer the fresh read corrected: the same
  // spots, only the whole words this plugin wrote.
  function restoreLabels() {
    for (const el of document.querySelectorAll(LABEL_SPOTS)) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const v = /^\s*Films\s*$/.test(n.nodeValue) ? n.nodeValue.replace("Films","Groupes") : /^\s*Film\s*$/.test(n.nodeValue) ? n.nodeValue.replace("Film","Groupe") : /^\s*Movies\s*$/.test(n.nodeValue) ? n.nodeValue.replace("Movies", "Groups") : /^\s*Movie\s*$/.test(n.nodeValue) ? n.nodeValue.replace("Movie", "Group") : null;
        if (v != null) n.nodeValue = v;
      }
    }
    const t = document.title.replace(/(^|\| )Films( \||$)/, "$1Groupes$2").replace(/(^|\| )Movies( \||$)/, "$1Groups$2");
    if (t !== document.title) document.title = t;
  }

  // The Groups list gets a way in; a group's page gets what is owned and
  // missing, its total time and a play-all.
  function ensureEntry() {
    if (!hasPage || !/^\/groups\/?$/.test(location.pathname)) return;
    const bar = document.querySelector(".filtered-list-toolbar");
    if (!bar) return;
    if(document.querySelector(".mv-film-nav")){bar.querySelector(".mv-entry")?.remove();return;}
    if(bar.querySelector(".mv-entry"))return;
    injectStyles();
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn-secondary mv-entry";
    b.innerHTML = `${ic("film")}<span>Movies Toolkit</span>`;
    b.title = uiText("Find and fill in your movies", "Identifier et compléter tes films");
    b.addEventListener("click", (ev) => { if (ev.ctrlKey || ev.metaKey || ev.shiftKey) window.open(PAGE_PATH, "_blank", "noopener"); else navigate(PAGE_PATH); });
    b.addEventListener("mousedown", (ev) => { if (ev.button === 1) ev.preventDefault(); });
    b.addEventListener("auxclick", (ev) => { if (ev.button === 1) { ev.preventDefault(); window.open(PAGE_PATH, "_blank", "noopener"); } });
    bar.appendChild(b);
  }

  // 1.10.0 (audit 2026-12-10, B1): where this plugin puts itself in Stash's
  // own pages, by Stash's class names, in one table: a Stash update that
  // renames one is fixed here. A spot whose names are all missing on its
  // page for SPOT_MISSES looks in a row is said once in the console, and the
  // plugin's own place is used: the chapter list floats, the flag button
  // floats, the movie strip goes above the page.
  const SPOTS = { sceneCol: [".scene-tabs"], sceneBar: [".scene-toolbar"], opMenu: ["#operation-menu"], groupBody: [".detail-body"] };
  const SPOT_MISSES = 8;
  const spotMiss = new Map(), spotSaid = new Set();
  function spot(key, root) {
    for (const sel of SPOTS[key]) {
      const el = (root || document).querySelector(sel);
      if (el) { spotMiss.delete(key); return el; }
    }
    return null;
  }
  // a look that found none of a spot's names where it is expected: true once given up on
  function spotGone(key) {
    const n = (spotMiss.get(key) || 0) + 1;
    spotMiss.set(key, n);
    if (n < SPOT_MISSES) return false;
    if (!spotSaid.has(key)) {
      spotSaid.add(key);
      console.warn(`[${PLUGIN_ID}] Stash's ${SPOTS[key].join(" or ")} was not found: Movies Toolkit uses a place of its own. A Stash update may have renamed it.`);
    }
    return true;
  }
  const pageTop = () => document.querySelector("main, .main") || document.body;

  // `wait`: a read that failed or found no movie is not asked again every
  // 800 ms (audit 2026-11-03); it waits, twice as long each time, 1 min at most
  const stripFor = { id: null, el: null, busy: false, wait: { id: null, until: 0, ms: 0 } };
  const stripFailed = (id) => {
    const w = stripFor.wait, ms = w.id === id ? Math.min(60000, (w.ms || 1500) * 2) : 3000;
    stripFor.wait = { id, until: Date.now() + ms, ms };
  };
  async function ensureStrip() {
    const m = location.pathname.match(/^\/groups\/(\d+)(\/|$)/);
    if (!m) return;
    const body = spot("groupBody") || (spotGone("groupBody") ? pageTop() : null);
    if (!body) return;
    if (stripFor.id === m[1] && stripFor.el && stripFor.el.isConnected) return;
    if (stripFor.busy) return;
    if (stripFor.wait.id === m[1] && Date.now() < stripFor.wait.until) return;
    // a movie's page opened straight from Stash (not after the Movies page)
    // had no stylesheet yet: the strip came out unstyled, its icons page-sized
    injectStyles();
    stripFor.busy = true;
    try {
      const d = await gql(`query ($id: ID!) { findGroup(id: $id) { ${GROUP_FIELDS} } }`, { id: m[1] });
      const g = d && d.findGroup;
      if (!g) { stripFailed(m[1]); return; }
      if (!onGroupPage(location.pathname, m[1])) return;
      g.id = String(g.id);
      const c = groupCand(g);
      const cached = await cacheGet(c.key) || null;
      const movie = cached && cached.movie;
      const rows = (g.scenes || []).map((s) => ({ s, idx: ((s.groups || []).find((x) => String(x.group.id) === g.id) || {}).scene_index }))
        .sort((a, b) => (a.idx ?? 999) - (b.idx ?? 999));
      const order = movie ? sceneOrder(c, movie) : new Map(rows.map((r, i) => [String(r.s.id), r.idx || i + 1]));
      const miss = missingScenes(c, movie, order);
      const total = rows.reduce((a, r) => a + durOf(r.s), 0);
      const all = movie && movie.scenes.length;
      const el = document.createElement("div");
      el.className = "mv-strip";
      const sources=splitSources(g);
      const canSplit=sources.length && (S.server?.splitter ?? (await serverOp("ping",{}).catch(()=>null))?.splitter);
      if(!onGroupPage(location.pathname,m[1]))return;
      el.innerHTML = `<div class="mv-sline"><b>${sources.length===1&&rows.length===1?uiText("1 long file","1 fichier long"):all && all >= rows.length ? `${fmtN(rows.length)} of ${fmtN(all)} scenes` : plural(rows.length, "scene")}</b>
        ${total ? `<span>${fmtLong(total)}${movie && movie.duration ? ` of ${fmtLong(movie.duration)}` : ""}</span>` : ""}
        <span class="mv-grow"></span>
        ${canSplit && sources.length===1 ? splitButton(g,sources[0]) : ""}
        ${rows.length ? `<button class="mv-btn mv-pri" data-a="playall">${ic("play")} ${uiText("Play movie", "Lire le film")}</button>` : ""}
        <a class="mv-btn" href="${PAGE_PATH}?g=${esc(g.id)}" data-a="manage">${ic("film")} ${uiText("Edit in Movies Toolkit", "Modifier dans Movies Toolkit")}</a></div>
        ${all ? `<div class="mv-bar">${movie.scenes.map((x, i) => `<i class="${[...order.values()].includes(i + 1) ? "on" : ""}" style="flex:${x.duration || 1}" title="Scene ${i + 1}${x.performers.length ? `: ${esc(x.performers.join(", "))}` : ""}"></i>`).join("")}</div>` : ""}
        ${miss.length ? `<div class="mv-muted">${uiText("Missing:", "Manque :")} ${miss.map((x) => `${uiText("Scene", "Scène")} ${x.n}${x.performers.length ? ` (${esc(x.performers.slice(0, 3).join(", "))})` : ""}`).join(", ")}</div>` : ""}`;
      if(canSplit && sources.length>1)el.insertAdjacentHTML("beforeend",splitPanel(g,true));
      el.addEventListener("click", (ev) => {
        const split=ev.target.closest("[data-split-file]");
        if(split){ev.preventDefault();openGroupSplit(split);return}
        const b = ev.target.closest("[data-a]");
        if (!b) return;
        if (b.dataset.a === "playall") startQueue(g);
        if (b.dataset.a === "manage") {
          ev.preventDefault();
          if (ev.ctrlKey || ev.metaKey || ev.shiftKey) window.open(b.getAttribute("href"), "_blank", "noopener"); else navigate(b.getAttribute("href"));
        }
      });
      const old = document.querySelector(".mv-strip");
      if (old) old.remove();
      body.insertBefore(el, body.firstChild);
      stripFor.id = m[1]; stripFor.el = el; stripFor.wait = { id: null, until: 0, ms: 0 };
    } catch (e) { stripFailed(m[1]); log(`${uiText("Group strip:", "Bandeau du groupe :")} ${e.message}`); }
    finally { stripFor.busy = false; }
  }

  // ── Play all in order ───────────────────────────────────────────────────
  // The queue lives in this tab only; leaving the movie's scenes ends it.
  const QKEY = "moviesQueue";
  function movieItems(g) {
    const seen = new Set();
    const items = [];
    for (const scene of g.scenes || []) {
      const id = String(scene.id);
      if (!/^\d+$/.test(id) || seen.has(id) || !scene.files?.length) continue;
      const link = (scene.groups || []).find(x => String(x.group.id) === String(g.id));
      if (!link) continue;
      seen.add(id);
      items.push({id, title: scene.title || scene.files[0].basename || uiText("Scene", "Scène")+" "+id,
        duration: durOf(scene) || 0, index: Number(link.scene_index) || 0});
    }
    const numbered = items.filter(x => x.index > 0);
    // Unnumbered originals and bonus files stay available on the group page.
    return (numbered.length ? numbered : items).sort((a,b) => a.index-b.index || Number(a.id)-Number(b.id));
  }
  function readQueue() {
    try {
      const q = JSON.parse(sessionStorage.getItem(QKEY));
      return q && Array.isArray(q.ids) && q.ids.length && q.ids.every(id=>typeof id==="string" && /^\d+$/.test(id)) ? q : null;
    } catch (_) { return null; }
  }
  const queueScene = () => (location.pathname.match(/^\/scenes\/(\d+)(?:\/|$)/)||[])[1];
  let playIntent=null, requestSerial=0;
  function notifyQueue() { window.dispatchEvent(new CustomEvent("movies:queue-change",{detail:readQueue()})); }
  function stopQueue(){
    ++requestSerial;
    playIntent=null;
    try {sessionStorage.removeItem(QKEY);} catch (_) {}
    document.getElementById("mv-queue")?.remove();
    notifyQueue();
  }
  const queueVideo=()=>document.querySelector("#VideoJsPlayer video, video.vjs-tech, .scene-player video");
  function queueSource(v){
    return v?.getAttribute("src") || v?.querySelector("source[src]")?.src || v?.currentSrc || "";
  }
  function playEntry(id) {
    const q=readQueue();
    if (!q?.ids.includes(id)) return;
    const prev=queueVideo(), same=queueScene()===id;
    playIntent={id,prev: same ? null : prev,src:queueSource(prev),at:Date.now()};
    if (!same) navigate("/scenes/"+id);
    queueTick();
    notifyQueue();
  }
  function startQueue(g) {
    const items=movieItems(g);
    if (!items.length) return;
    ++requestSerial;
    const q={name:g.name,gid:String(g.id),ids:items.map(x=>x.id),items};
    try {sessionStorage.setItem(QKEY,JSON.stringify(q));}
    catch (_) {window.alert(uiText("Allow session storage to play the movie.","Autorise le stockage de session pour lire le film."));return;}
    playEntry(q.ids[0]);
  }
  async function loadMovieQueue(gid){
    if (!/^\d+$/.test(gid)) return;
    const serial=++requestSerial, path=location.pathname;
    try {
      const result=await gql(`query ($id:ID!){findGroup(id:$id){id name scenes{id title files{basename duration} groups{group{id} scene_index}}}}`,{id:gid});
      if(serial!==requestSerial || location.pathname!==path)return;
      if (!result?.findGroup || !movieItems(result.findGroup).length) throw Error();
      startQueue(result.findGroup);
    } catch (_) {
      if(serial===requestSerial)window.alert(uiText("No playable scenes found.","Aucune scène lisible trouvée."));
    }
  }
  window.addEventListener("movies:queue-command",ev=>{
    const d=ev.detail||{};
    if(d.action==="stop")stopQueue();
    if(d.action==="play")playEntry(String(d.id));
    if(d.action==="start")loadMovieQueue(String(d.gid));
  });
  const hooked=new WeakSet();
  function queueTick(){
    const q=readQueue(), id=queueScene();
    let chip=document.getElementById("mv-queue");
    if(!q){chip?.remove();return;}
    const i=q.ids.indexOf(id);
    if(i<0){stopQueue();return;}
    if(!chip){
      injectStyles();
      chip=document.createElement("div");
      chip.id="mv-queue";
      chip.setAttribute("role","status");
      chip.addEventListener("click",ev=>{
        const b=ev.target.closest("[data-a]");
        if(!b)return;
        if(b.dataset.a==="stop")stopQueue();
        else playEntry(b.dataset.id);
      });
      document.body.appendChild(chip);
    }
    const panel=document.querySelector("[data-ember-movie-queue]");
    chip.style.setProperty("display",panel?.getClientRects().length?"none":"flex","important");
    const key=q.gid+":"+id+":"+q.ids.length;
    if(chip.dataset.at!==key){
      chip.dataset.at=key;
      chip.innerHTML=`${ic("film")}<span><b>${esc(q.name)}</b> · ${i+1} / ${q.ids.length}</span>
        ${i?`<button class="mv-btn" data-a="prev" data-id="${q.ids[i-1]}" aria-label="${uiText("Previous","Précédente")}">‹</button>`:""}
        ${q.ids[i+1]?`<button class="mv-btn" data-a="next" data-id="${q.ids[i+1]}">${ic("next")} ${uiText("Next","Suivante")}</button>`:""}
        <button class="mv-x" data-a="stop" aria-label="${uiText("Leave movie mode","Quitter le mode film")}">${ic("x")}</button>`;
    }
    const v=queueVideo();
    if(!v)return;
    if(!hooked.has(v)){
      hooked.add(v);
      v.addEventListener("ended",()=>{
        const cur=readQueue(), at=cur?.ids.indexOf(queueScene());
        if(!cur||at<0||!v.isConnected||v!==queueVideo()||playIntent||!v.ended)return;
        if(cur.ids[at+1])playEntry(cur.ids[at+1]);else stopQueue();
      });
      for(const event of ["loadstart","loadedmetadata","canplay"])
        v.addEventListener(event,()=>{if(playIntent)queueTick();});
    }
    if(playIntent && (playIntent.id!==id || Date.now()-playIntent.at>30000)) playIntent=null;
    const src=queueSource(v);
    if(playIntent && (src || v.readyState>=2) && (playIntent.prev!==v || (src && src!==playIntent.src))){
      // With preload=none the new player needs play() before canplay can fire.
      const intent=playIntent;
      playIntent=null;
      if(v.paused)v.play().catch(error=>{
        if(error.name==="AbortError" && !playIntent && queueScene()===intent.id &&
           readQueue()?.ids.includes(intent.id) && Date.now()-intent.at<10000)playIntent=intent;
      });
    }
  }

  // ── Chapters, beside the player (rebuilt in 0.3.2) ──────────────────────
  // User, after 0.3.1: existing chapters showed no pins, C was slow and
  // unreliable, the Undo sat over the timeline, Hide was for good. Now:
  // - the scene's chapters are read once per scene and kept here; C, Shift+C
  //   and every edit change that copy and the screen at once, and the writes
  //   to Stash queue behind it, in order (two quick presses no longer race);
  // - the pins are Movies' own, in the timeline, placed by the file's length
  //   from Stash's data. Stash places its dots by the player's length, which
  //   a stream Stash converts as it plays does not have yet, and they stayed
  //   hidden;
  // - History gets one entry per scene a few seconds after the last change
  //   (logChapter, flushChapterLog), not a rewrite of the whole plugin config per press;
  // - the list never disappears while it is wanted: Hide folds it to one
  //   line, C or a click opens it; feedback and Undo are in its header.
  const CH = { sceneId: null, list: null, file: 0, name: "", group: null, loading: false, shown: false, guess: [], guessFrom: "",
    last: null, flash: null, err: "", tagId: null, autoFor: null, batch: null, batchTimer: 0, field: [], legacy: [], rowN: 0, run: 0 };
  const playerVideo = () => document.querySelector("#VideoJsPlayer video, video.vjs-tech");
  const sceneIdHere = () => (location.pathname.match(/^\/scenes\/(\d+)/) || [])[1] || null;
  const folded = () => !!prefs().chapFolded;
  async function chapterTag(create) {
    if (CH.tagId) return CH.tagId;
    const d = await gql(`query ($n: String!) { findTags(tag_filter: {name: {value: $n, modifier: EQUALS}}) { tags { id } } }`, { n: CHAPTER_TAG });
    const t = d?.findTags?.tags?.[0];
    if (t) return (CH.tagId = String(t.id));
    if (!create) return null;
    const made = await gql(M.tagCreate, { i: { name: CHAPTER_TAG, ignore_auto_tag: true,
      description: uiText("Made by Movies Toolkit: marks where each scene starts in a full-movie file.", "Créé par Movies Toolkit pour repérer le début de chaque scène du film.") } });
    return (CH.tagId = String(made.tagCreate.id));
  }
  // A scene's chapters, its file's length and its movie: read once per scene.
  // 1.9.3 (plan 2026-12-05, 1.4): a read that ended after its scene was left returned before
  // `CH.loading = false`, and chaptersTick loads nothing while that is set: no scene's chapters
  // loaded again until a reload. The flag now goes in a finally, by the run that set it only
  // (`CH.run`), so an older read ending late never clears a newer one's.
  async function loadChapters(id) {
    const run = ++CH.run;
    CH.sceneId = id; CH.list = null; CH.loading = true; CH.guess = []; CH.guessFrom = ""; CH.last = null; CH.err = "";
    try { if (!(await readChapters(id))) return; } finally { if (CH.run === run) CH.loading = false; }
    drawChapters(); drawPins();
  }
  // false when the scene was left while it was read (nothing is drawn for it)
  async function readChapters(id) {
    try {
      const [tagId, d] = await Promise.all([chapterTag(false),
        // performers: another installed plugin's fetch hook fails on a
        // findScene answer without them (a userscript library)
        gql(`query ($id: ID!) { findScene(id: $id) { id title performers { id name alias_list stash_ids { endpoint stash_id } } files { duration basename } groups { group { id name urls duration scene_count } scene_index }
          custom_fields scene_markers { id title seconds end_seconds primary_tag { id } tags { id } } } }`, { id })]);
      const s = d && d.findScene;
      if (CH.sceneId !== id) return false;
      if (!s) throw new Error(uiText("scene not found", "scène introuvable"));
      CH.file = durOf(s);
      CH.name = s.title || (s.files[0] && s.files[0].basename) || "";
      // the movie this file is the whole of, if any: only then is there
      // a scene list to guess the starts from
      const g = (s.groups || []).map((x) => x.group).find((x) => wholeMovie(CH.file, x.duration, x.scene_count, !!sceneNameOf(s)));
      CH.group = g || null;
      // the field, and 1.0's [Chapter] markers still on this scene: shown
      // together; the first change writes them all to the field and deletes
      // the markers. 1.10.0 (audit 2026-12-10, D1): only 1.0's own, as the
      // Chapters tab's Move (legacyChapter): a marker the user tagged further
      // is theirs and stays. Its tags and end are read, so History keeps the
      // marker whole and Undo makes it again as it was.
      CH.field = parseChapters(s.custom_fields);
      CH.legacy = (s.scene_markers || []).filter((x) => tagId && legacyChapter(x, tagId))
        .map((x) => ({ id: String(x.id), title: x.title, seconds: x.seconds, end_seconds: x.end_seconds ?? null,
          primary_tag_id: String(x.primary_tag.id), tag_ids: (x.tags || []).map((t) => String(t.id)) }));
      CH.list = mergeChapters(CH.field, CH.legacy).map((x) => ({ id: `c${++CH.rowN}`, title: x.title, seconds: x.seconds }));
    } catch (e) { if (CH.sceneId !== id) return false; CH.err = `${uiText("Could not read the chapters:", "Lecture des chapitres impossible :")} ${e.message}`; CH.list = CH.list || []; }
    // suggestions sent from the Chapters tab ("Check while watching")
    try {
      const g = localStorage.getItem(`mvGuess:${id}`);
      if (g) { localStorage.removeItem(`mvGuess:${id}`); CH.guess = JSON.parse(g); CH.guessFrom = "ThePornDB"; CH.shown = true; setPref("chapFolded", false); }
    } catch (_) {}
    return true;
  }

  // ── Writes, one at a time, behind the screen ────────────────────────────
  // A change shows at once; the scene's whole list is then written to its
  // custom field, the latest list only (a burst of C presses is one write).
  let chapterQueue = Promise.resolve();
  // 1.9.3 (plan 2026-12-05, 1.4): a failed write was said only in the list, which may be folded,
  // while "Added ..." and its Undo stayed in the header. Now the suite's error toast says it and
  // the success line goes (nothing is kept as a success after a failure).
  function saveFailed(e) {
    CH.err = `${uiText("Not saved:", "Non enregistré :")} ${e.message}`;
    CH.last = null;
    try { showToast(CH.err, "error"); } catch (_) {}
    drawChapters();
  }
  function queueWrite(fn) {
    const p = chapterQueue.then(fn).catch((e) => { saveFailed(e); throw e; });
    chapterQueue = p.catch(() => {});
    return p;
  }
  let saveWanted = null;
  function saveChapters() {
    const scene = CH.sceneId;
    if (!scene || !CH.list) return;
    const fieldBefore = CH.field;
    logChapter(fieldBefore);
    saveWanted = { scene, list: CH.list.map((x) => ({ title: x.title, seconds: x.seconds })), batch: CH.batch };
    queueWrite(async () => {
      const w = saveWanted;
      if (!w) return;
      saveWanted = null;
      await gql(M.sceneUpdate, { i: chaptersUpdate(w.scene, w.list) });
      if (CH.sceneId === w.scene) CH.field = w.list;
      // 1.10.0 (audit 2026-12-10, D4): what the field holds now, so Undo
      // puts it back only while it still does
      if (w.batch && w.batch.scene === w.scene) w.batch.after = w.list;
      // 1.0's markers on this scene are in the field now: delete them
      const legacy = CH.sceneId === w.scene ? CH.legacy : [];
      if (legacy.length) await moveLegacy(w.scene, legacy, w.batch);
    });
  }
  // 1.10.0 (audit 2026-12-10, D1): 1.0's markers, now in the scene's field,
  // are deleted only once History has them whole (tags and end too): the
  // scene's entry goes in at once with them, not 5 s later, and a log that
  // cannot be written keeps every marker (said in the error toast). Each
  // record keeps the marker's id, so Undo makes again only those that are
  // gone (a delete that failed here leaves its marker, and its record).
  async function moveLegacy(scene, legacy, batch) {
    const tagId = await chapterTag(false);
    const removed = legacy.map((x) => ({ id: x.id, scene_id: scene, title: x.title, seconds: x.seconds, primary_tag_id: x.primary_tag_id || tagId,
      tag_ids: x.tag_ids || [], end_seconds: x.end_seconds ?? null }));
    const b = batch && batch.scene === scene && !batch.flushed ? batch : null;
    if (b && CH.batch === b) { clearTimeout(CH.batchTimer); CH.batch = null; }
    if (b) b.flushed = true;
    const entry = b ? chapterEntry(b, removed)
      : { id: `b${Date.now()}`, at: Date.now(), kind: "chapters", label: `${plural(removed.length, uiText("old chapter marker", "ancien marqueur de chapitre"))} ${uiText("moved into the chapters of", "transféré dans les chapitres de")} ${CH.name || `scene ${scene}`}`,
        groups: [], scenes: [], chapters: [], markers: { made: [], changed: [], removed } };
    try { await updateLog((L) => L.concat(entry)); }
    catch (e) {
      log(`${uiText("chapter log:", "historique des chapitres :")} ${e.message}`, "error");
      try { showToast(`${uiText("The old chapter markers were kept: History could not be written (", "Les anciens marqueurs ont été conservés. Échec d’écriture dans l’historique (")}${e.message}).`, "error"); } catch (_) {}
      return;
    }
    const left = [];
    for (const x of legacy) {
      try { await gql(M.markerDestroy, { id: x.id }); } catch (e) { left.push(x); log(`${uiText("chapter marker", "marqueur de chapitre")} ${x.id} ${uiText("not deleted:", "non supprimé :")} ${e.message}`, "error"); }
    }
    if (CH.sceneId === scene) CH.legacy = left;
  }
  // History: this scene's changes collect for a few seconds, then go in as
  // one entry whose undo writes back the field as it was before the first.
  function logChapter(fieldBefore) {
    if (!CH.batch || CH.batch.scene !== CH.sceneId) {
      flushChapterLog();
      CH.batch = { scene: CH.sceneId, name: CH.name, before: fieldBefore, n: 0, markers: { made: [], changed: [], removed: [] } };
    }
    CH.batch.n += 1;
    clearTimeout(CH.batchTimer);
    CH.batchTimer = setTimeout(flushChapterLog, 5000);
  }
  // `after` (1.10.0): the list the field was last written with; no entry for
  // a batch whose every write failed (the field is as it was)
  function chapterEntry(b, removed) {
    return { id: `b${Date.now()}`, at: Date.now(), kind: "chapters", label: `${plural(b.n, uiText("chapter change", "modification des chapitres"))} in ${b.name}`, groups: [], scenes: [],
      chapters: b.after ? [{ scene: b.scene, before: b.before, after: b.after }] : [], markers: { ...b.markers, removed: removed || b.markers.removed } };
  }
  function flushChapterLog() {
    clearTimeout(CH.batchTimer);
    const b = CH.batch;
    CH.batch = null;
    if (!b || !b.n || b.flushed) return Promise.resolve();
    b.flushed = true;
    // 1.10.0 (audit 2026-12-10, D1/D4): after the writes queued so far, so
    // `after` is what was written; a log that fails is said in the error
    // toast (it was only in the console), as Undo then has nothing to undo
    return chapterQueue.then(() => {
      if (!b.after && !b.markers.removed.length) return;
      return updateLog((L) => L.concat(chapterEntry(b))).catch((e) => {
        log(`${uiText("chapter log:", "historique des chapitres :")} ${e.message}`, "error");
        try { showToast(`${uiText("History could not be written, so the chapter changes in", "Historique indisponible. Les modifications des chapitres de")} ${b.name} ${uiText("cannot be undone there:", "ne pourront pas être annulées :")} ${e.message}`, "error"); } catch (_) {}
      });
    });
  }
  window.addEventListener("pagehide", () => { flushChapterLog(); });

  // ── The changes (the screen first, then the write) ─────────────────────
  function feedback(text, undo) {
    CH.last = { text, undo, at: Date.now() };
    drawChapters();
    // the chapter list is not on screen over a fullscreen player: say it there
    if (document.fullscreenElement) {
      showToast(text, /^(Already|No |Could not)/.test(text) ? "warn" : "done",
        undo ? { label: uiText("Undo", "Annuler"), fn: () => { if (CH.last && CH.last.undo === undo) CH.last = null; undo(); } } : null);
    }
    setTimeout(() => { if (CH.last && Date.now() - CH.last.at >= 7900) { CH.last = null; drawChapters(); } }, 8000);
  }
  function addChapter(seconds, title) {
    if (!CH.list) return;
    const at = Math.max(0, Math.round(seconds));
    const name = title || chapterTitleAt(CH.list, at);   // its place; later ones renumber after it
    if (!name) { CH.shown = true; feedback(`${uiText("Already a chapter at", "Un chapitre existe déjà à")} ${fmtTime(at)}.`); return; }
    const row = { id: `c${++CH.rowN}`, title: name, seconds: at };
    CH.list = CH.list.concat(row).sort((a, b) => a.seconds - b.seconds);
    CH.shown = true; CH.flash = row.id;
    if (folded()) setPref("chapFolded", false);
    feedback(`${uiText("Added", "Ajouté")} ${name} at ${fmtTime(at)}`, () => removeChapterRow(row));
    renumberAuto();
    drawChapters(); drawPins();
    saveChapters();
  }
  // Chapters still called "Scene n" by C keep their numbers in order when
  // one is added or removed before them; a name someone typed is left alone.
  function renumberAuto() {
    (CH.list || []).forEach((r, i) => { if (/^Scene \d+$/.test(r.title) && r.title !== `${uiText("Scene", "Scène")} ${i + 1}`) r.title = `${uiText("Scene", "Scène")} ${i + 1}`; });
  }
  function removeChapterRow(row) {
    if (!CH.list) return;
    CH.list = CH.list.filter((x) => x !== row);
    feedback(`${uiText("Removed", "Retiré")} ${row.title} at ${fmtTime(row.seconds)}`, () => addChapter(row.seconds, row.title));
    renumberAuto();
    drawChapters(); drawPins();
    saveChapters();
  }
  function changeChapter(row, patch) {
    Object.assign(row, patch);
    CH.list.sort((a, b) => a.seconds - b.seconds);
    drawChapters(); drawPins();
    saveChapters();
  }
  // Stash's own views of movies and scenes (the Groups list, a scene's
  // Groups tab) read again after Movies writes them; without it they showed
  // the old state until a reload (audit 2026-11-03). The toolkits' pattern:
  // the cached fields dropped, the active queries asked again.
  const STASH_VIEWS = ["findGroups", "findGroup", "findScenes", "findScene", "findStudios"];
  function refetchStash(fields) {
    try {
      const api = window.PluginApi, svc = api && api.utils && api.utils.StashService;
      const client = svc && typeof svc.getClient === "function" ? svc.getClient() : null;
      if (!client) return;
      for (const f of fields || []) client.cache.evict({ id: "ROOT_QUERY", fieldName: f });
      client.cache.gc();
      client.refetchQueries({ include: "active" });
    } catch (e) { log(`${uiText("Stash's views were not read again:", "Vues Stash non actualisées :")} ${e.message}`); }
  }
  let refetchTimer = 0;
  // writes come in runs (a run here, Undo): once, after the last
  const refetchSoon = () => { clearTimeout(refetchTimer); refetchTimer = setTimeout(() => refetchStash(STASH_VIEWS), 1500); };
  // Stash's own copy (its Markers tab, its own dots) catches up a little later
  let refreshTimer = 0;
  function refreshStashSoon() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => { try { window.PluginApi.utils.StashService.getClient().refetchQueries({ include: ["FindScene", "FindSceneMarkerTags"] }); } catch (_) {} }, 1500);
  }

  // The suite's one toast (THEME: Feedback) is the runtime's (RT.toast,
  // 2026-11-03): one stack for every plugin, bottom centre, mounted into the
  // fullscreen element when there is one. Its button acts through `btn.fn`.
  let toastNow = null;
  // `ms` only for a long result that used to stay in the card above the page
  function showToast(text, kind, btn, ms) {
    toastNow = RT.toast(text, toastSpec(kind).kind, { id: "toast", ms, action: btn ? { label: btn.label, fn: btn.fn } : null });
  }
  function hideToast() { if (toastNow) { toastNow.close(); toastNow = null; } }

  // ── The pins, in the player's timeline ──────────────────────────────────
  function drawPins() {
    const holder = document.querySelector("#VideoJsPlayer .vjs-progress-holder, .video-js .vjs-progress-holder");
    let layer = document.getElementById("mv-pins");
    if (!holder || !CH.list || CH.sceneId !== sceneIdHere()) { if (layer) layer.remove(); return; }
    injectStyles();
    const dur = CH.file || (playerVideo() && playerVideo().duration) || 0;
    if (!layer) {
      layer = document.createElement("div");
      layer.id = "mv-pins";
      // a click seeks there; a right-click offers to remove it
      layer.addEventListener("click", (ev) => {
        const p = ev.target.closest(".mv-pin");
        if (!p) return;
        ev.stopPropagation(); ev.preventDefault();
        const v = playerVideo();
        if (v) v.currentTime = Number(p.dataset.s);
      }, true);
      layer.addEventListener("contextmenu", (ev) => {
        const p = ev.target.closest(".mv-pin");
        if (!p) return;
        ev.preventDefault(); ev.stopPropagation();
        const row = (CH.list || []).find((x) => String(x.id) === p.dataset.id);
        if (row) pinMenu(row, ev.clientX, ev.clientY);
      }, true);
    }
    if (layer.parentElement !== holder) holder.appendChild(layer);
    const sig = `${dur}|${CH.list.map((r) => `${r.id}:${r.seconds}:${r.title}`).join(",")}|${CH.guess.map((g) => g.seconds).join(",")}`;
    if (layer.dataset.sig === sig) return;
    layer.dataset.sig = sig;
    layer.innerHTML = dur ? CH.list.map((r) => `<i class="mv-pin${r.saving ? " saving" : ""}" style="left:${pinPct(r.seconds, dur)}%" data-s="${r.seconds}" data-id="${esc(r.id)}"
      title="${esc(r.title)} · ${fmtTime(r.seconds)}"></i>`).join("") +
      CH.guess.map((g) => `<i class="mv-pin guess" style="left:${pinPct(g.seconds, dur)}%" data-s="${g.seconds}" title="Suggested: ${esc(g.title)} · ${fmtTime(g.seconds)}"></i>`).join("") : "";
  }
  function pinMenu(row, x, y) {
    injectStyles();
    document.getElementById("mv-dotmenu")?.remove();
    const m = document.createElement("div");
    m.id = "mv-dotmenu";
    // a popup: role="menu" keeps it solid under see-through panels (THEME)
    m.setAttribute("role", "menu");
    m.setAttribute("aria-label", `${uiText("Chapter", "Chapitre")} ${row.title}`);
    m.innerHTML = `<b>${esc(row.title)} · ${fmtTime(row.seconds)}</b>
      <button class="mv-btn" role="menuitem" data-a="rm">${ic("x")} ${uiText("Remove chapter", "Retirer le chapitre")}</button>
      <button class="mv-btn" role="menuitem" data-a="list">${ic("flag")} ${uiText("Show chapters", "Afficher les chapitres")}</button>`;
    m.style.left = `${Math.min(x, window.innerWidth - 220)}px`;
    m.style.top = `${Math.max(8, y - 110)}px`;
    m.addEventListener("click", (e2) => {
      const b = e2.target.closest("[data-a]");
      if (!b) return;
      m.remove(); syncKeys();
      if (b.dataset.a === "rm") removeChapterRow(row);
      if (b.dataset.a === "list") { CH.shown = true; setPref("chapFolded", false); drawChapters(); }
    });
    (document.fullscreenElement || document.body).appendChild(m);
    syncKeys();
    try { m.querySelector("button").focus(); } catch (_) {}
    setTimeout(() => document.addEventListener("pointerdown", function off(e3) {
      if (!m.contains(e3.target)) { m.remove(); syncKeys(); document.removeEventListener("pointerdown", off, true); }
    }, true), 0);
  }

  // ── The list, in the column beside the player ───────────────────────────
  // Between the scene's header and its tabs; a theme without that column
  // gets it at the top right. Shown once the scene has chapters, or once
  // asked for (C, the flag button, the Chapters tab).
  function placeChapters(el) {
    const col = spot("sceneCol");
    if (!col) spotGone("sceneCol");
    if (col) {
      const tabs = [...col.children].find((c) => c !== el && c.querySelector && c.querySelector(".nav-tabs")) || null;
      if (el.parentElement !== col || (tabs && el.nextElementSibling !== tabs)) col.insertBefore(el, tabs);
      el.className = "mv-docked";
      el.setAttribute("role", "region");
    } else {
      if (el.parentElement !== document.body) document.body.appendChild(el);
      el.className = "mv-float";
      // floating over the page it is a popup: a dialog's role keeps it solid
      // under see-through panels (audit R2)
      el.setAttribute("role", "dialog");
    }
    el.setAttribute("aria-label", uiText("Chapters", "Chapitres"));
  }
  function drawChapters() {
    let el = document.getElementById("mv-chap");
    const want = CH.sceneId && CH.sceneId === sceneIdHere() && (CH.shown || (CH.list && CH.list.length));
    if (!want) { if (el) el.remove(); return; }
    injectStyles();
    if (!el) {
      el = document.createElement("div");
      el.id = "mv-chap";
      el.addEventListener("click", onChapClick);
      el.addEventListener("change", onChapChange);
      el.addEventListener("keydown", (ev) => {
        if (ev.target.tagName !== "INPUT") return;
        ev.stopPropagation();
        // Enter leaves the box, so C adds chapters again (in a box it types)
        if (ev.key === "Enter") { ev.preventDefault(); ev.target.blur(); }
      });
    }
    placeChapters(el);
    const list = CH.list || [], fold = folded();
    const head = `<div class="mv-chh">${ic("flag")}<b>${uiText("Chapters", "Chapitres")}${list.length ? ` (${list.length})` : ""}</b>
      ${CH.last ? `<span class="mv-chlast">${esc(CH.last.text)}${CH.last.undo ? ` <button class="mv-link" data-c="undo">${uiText("Undo", "Annuler")}</button>` : ""}</span>` : ""}
      <span class="mv-grow"></span>
      ${fold ? "" : `<button class="mv-btn mv-sm" data-c="add" title="${uiText("Add a chapter where the player is (C)", "Ajouter un chapitre à la position de lecture (C)")}">${ic("plus")} ${uiText("Add here", "Ajouter ici")}</button>`}
      <button class="mv-btn mv-sm" data-c="fold" title="${fold ? uiText("Show the chapters", "Afficher les chapitres") : uiText("Fold to one line", "Réduire à une ligne")}">${fold ? uiText("Show", "Afficher") : uiText("Hide", "Masquer")}</button></div>`;
    if (fold) { el.innerHTML = head; el.dataset.fold = "1"; return; }
    el.dataset.fold = "";
    el.innerHTML = `${head}
      ${CH.err ? `<div class="mv-note mv-err">${esc(CH.err)}</div>` : ""}
      ${CH.loading ? `<div class="mv-muted">${uiText("Reading the chapters…", "Lecture des chapitres…")}</div>` : ""}
      <div class="mv-clist">${list.map((r) => `<div class="mv-crow3${r.id === CH.flash ? " mv-new" : ""}${r.saving ? " saving" : ""}" data-row="${esc(r.id)}">
        <button class="mv-tbtn" data-c="seek" title="${uiText("Play from here", "Lire à partir d’ici")}">${fmtTime(r.seconds)}</button>
        <input class="mv-ctitle2" data-title="1" value="${esc(r.title)}" aria-label="${uiText("Title", "Titre")}">
        <button class="mv-btn mv-sm" data-c="now" title="${uiText("Move it to where the player is", "Déplacer à la position de lecture")}">${uiText("Set to now", "Position actuelle")}</button>
        <button class="mv-x" data-c="del" aria-label="${uiText("Remove", "Retirer")}" title="${uiText("Remove", "Retirer")}">${ic("x")}</button></div>`).join("")}
      ${!list.length && !CH.loading ? `<div class="mv-muted">${uiText("No chapters yet. Press", "Aucun chapitre. Appuie sur")} <b>C</b> ${uiText("where a scene starts.", "au début de la scène.")}</div>` : ""}</div>
      ${CH.guess.length ? `<div class="mv-sh">${uiText("Suggested · not saved yet", "Suggestion · non enregistrée")}</div>
        ${CH.guess.map((g, i) => `<div class="mv-crow3 mv-ghost"><button class="mv-tbtn" data-c="gseek" data-i="${i}" title="${uiText("Play from here", "Lire à partir d’ici")}">${fmtTime(g.seconds)}</button>
          <span class="mv-gname">${esc(g.title)}</span>
          <button class="mv-btn mv-sm" data-c="gnow" data-i="${i}" title="${uiText("Move it to where the player is", "Déplacer à la position de lecture")}">${uiText("Set to now", "Position actuelle")}</button>
          <button class="mv-x" data-c="gdel" data-i="${i}" aria-label="${uiText("Drop it", "Retirer")}">${ic("x")}</button></div>`).join("")}
        <div class="mv-line"><button class="mv-btn mv-sm mv-pri" data-c="addguess">${ic("check")} ${uiText("Save", "Enregistrer")} ${plural(CH.guess.length, "chapter")}</button>
          <button class="mv-link" data-c="noguess">${uiText("Discard", "Abandonner")}</button></div>` : ""}
      <div class="mv-chf"><span class="mv-muted"><b>C</b> ${uiText("add ·", "ajouter ·")} <b>Shift+C</b> ${uiText("remove · right-click a pin", "retirer · clic droit sur un repère")}</span>
        <span class="mv-grow"></span>${CH.group && !list.length && !CH.guess.length ? `<button class="mv-link" data-c="guess">${uiText("Guess from the movie", "Estimer depuis le film")}</button>` : ""}</div>`;
  }
  const rowOf = (el) => { const r = el.closest("[data-row]"); return r && (CH.list || []).find((x) => String(x.id) === r.dataset.row); };
  function onChapClick(ev) {
    const b = ev.target.closest("[data-c]");
    if (!b) return;
    const a = b.dataset.c, v = playerVideo(), row = rowOf(b);
    if (a === "fold") { setPref("chapFolded", !folded()); drawChapters(); return; }
    if (a === "add") { if (v) addChapter(v.currentTime); return; }
    if (a === "undo") { const u = CH.last && CH.last.undo; CH.last = null; if (u) u(); else drawChapters(); return; }
    if (a === "seek" && row && v) { v.currentTime = row.seconds; v.play && v.play().catch(() => {}); return; }
    if (a === "now" && row && v) { changeChapter(row, { seconds: Math.round(v.currentTime) }); return; }
    if (a === "del" && row) { removeChapterRow(row); return; }
    if (a === "guess") { guessChapters(); return; }
    if (a === "noguess") { CH.guess = []; drawChapters(); drawPins(); return; }
    const gi = Number(b.dataset.i), g = CH.guess[gi];
    if (a === "gseek" && g && v) { v.currentTime = g.seconds; v.play && v.play().catch(() => {}); return; }
    if (a === "gnow" && g && v) { g.seconds = Math.round(v.currentTime); CH.guess.sort((x, y) => x.seconds - y.seconds); drawChapters(); drawPins(); return; }
    if (a === "gdel" && g) { CH.guess.splice(gi, 1); drawChapters(); drawPins(); return; }
    if (a === "addguess") { const gs = CH.guess; CH.guess = []; for (const x of gs) addChapter(x.seconds, x.title); }
  }
  function onChapChange(ev) {
    const t = ev.target, row = rowOf(t);
    if (!row || !t.dataset.title) return;
    const title = t.value.trim() || row.title;
    if (title !== row.title) changeChapter(row, { title });
  }
  // Starts from the movie's scene list (ThePornDB), on request only: it can
  // take a while, and it used to run each time the list opened.
  async function guessChapters() {
    if (!CH.group) return;
    CH.err = ""; CH.last = { text: uiText("Searching…", "Recherche en cours…"), at: Date.now() }; drawChapters();
    try {
      const c = { key: `g:${CH.group.id}`, title: CH.group.name, links: (CH.group.urls || []).map(movieKeyOf).filter(Boolean), names: [], scenes: [] };
      const src = await chapterSources(CH.group, c);
      const g = suggestChapters(src.ae, src.movie, CH.file);
      CH.guess = g.rows; CH.guessFrom = g.from;
      CH.last = CH.guess.length ? null : { text: uiText("No scene times found.", "Aucun horaire de scène trouvé."), at: Date.now() };
    } catch (e) { CH.last = null; CH.err = `${uiText("Could not guess:", "Estimation impossible :")} ${e.message}`; }
    drawChapters();
  }

  // C and Shift+C on a scene page, outside text boxes. Capture phase, so
  // nothing else sees the key first; the work is all on screen at once.
  // The same listener (one per file) gives an open /movies sheet its keys.
  function onDocKey(ev) {
    // another plugin's panel owns the keys (audit K3): nothing here acts
    if (!RT.keysFree()) return;
    if(desk.quick && !desk.batch && S.tab==="full" && pageEl?.querySelector(".v3-detail") && pageEl?.isConnected && !FI.busy &&
       !ev.defaultPrevented && !ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey &&
       !document.querySelector("dialog[open],[aria-modal=true]") && !RT.isTextEntry(ev.target)){
      const action=({j:"forward",k:"backward",Escape:"quick"})[ev.key];
      if(action){ev.preventDefault();ev.stopPropagation();deskAction(action);return}
      if(ev.key==="Enter"&&(!ev.target.closest?.("button,a,select")||ev.target.closest?.("[data-v3=quick]"))&&!ev.repeat){
        ev.preventDefault();ev.stopPropagation();
        if(!pageEl.querySelector(".v3-detail")?.offsetWidth)deskAction("pick",desk.id);
        else pageEl.querySelector(".v3-detail .mv-pri")?.click();
        return;
      }
    }
    // a chapter dot's menu open: Esc closes it (THEME: keyboard), here in
    // the one listener rather than one of its own
    const dm = document.getElementById("mv-dotmenu");
    if (dm && ev.key === "Escape" && !ev.defaultPrevented) { ev.preventDefault(); ev.stopPropagation(); dm.remove(); syncKeys(); return; }
    // an open sheet on our page first: it owns the keyboard (sheetKeyFate)
    if (S.sheet && location.pathname === PAGE_PATH && pageEl && pageEl.isConnected && !ev.defaultPrevented) {
      // Esc in a text box only leaves the box; the next one closes (audit K2)
      if (ev.key === "Escape" && RT.isTextEntry(ev.target)) { ev.target.blur(); ev.preventDefault(); ev.stopPropagation(); return; }
      const fate = sheetKeyFate(ev);
      if (fate === "ignore") return;
      ev.stopPropagation();
      if (fate === "pass") return;
      ev.preventDefault();
      if (fate === "close") { S.sheet = null; render(); }
      return;
    }
    // the page first (a scene page with a player), then the key rules
    const id = sceneIdHere(), v = id && playerVideo();
    if (id) nameSettings();
    if (!id || !v || noChapterKey || !chapterKey(ev)) return;
    ev.preventDefault(); ev.stopPropagation();
    if (CH.sceneId !== id || !CH.list) { CH.shown = true; loadChapters(id).then(() => { if (!ev.shiftKey) addChapter(v.currentTime); }); return; }
    if (ev.shiftKey) {
      const row = nearestChapter(CH.list, v.currentTime);
      CH.shown = true;
      if (row) removeChapterRow(row); else feedback(uiText("No chapter before this point.", "Aucun chapitre avant ce point."));
    } else addChapter(v.currentTime);
  }
  document.addEventListener("keydown", onDocKey, true);

  // Every 800 ms: a new scene loads its chapters; the list and the pins come
  // back if Stash redrew the column or the player.
  let flagFloat = null;   // 1.10.0 (B1): the chapter button, floating while no scene toolbar is found
  function chaptersTick() {
    const id = sceneIdHere();
    if (!id) {
      if (flagFloat) { flagFloat.remove(); flagFloat = null; }
      if (CH.sceneId) { flushChapterLog(); CH.sceneId = null; CH.list = null; CH.shown = false; drawChapters(); drawPins(); }
      return;
    }
    if (CH.sceneId !== id && !CH.loading) {
      flushChapterLog();
      CH.shown = false;
      if (new URLSearchParams(location.search).get("mvchapters")) CH.shown = true;
      loadChapters(id);
    }
    if (CH.sceneId === id) {
      const el = document.getElementById("mv-chap");
      if (el && el.isConnected) placeChapters(el); else drawChapters();
      drawPins();
    }
    // Just before Stash's operations menu, so the ... menu stays last on the
    // row (user, 1.0.0: the flag sat after it, appended to the toolbar).
    const bar = spot("sceneBar");
    if (bar && flagFloat) { flagFloat.remove(); flagFloat = null; }
    // 1.10.0 (B1): no toolbar where one is expected: the button floats
    if (!bar && (flagFloat || !spotGone("sceneBar"))) return;
    if (bar && bar.querySelector(".mv-chbtn")) return;
    const menu = bar && spot("opMenu", bar);
    const menuWrap = menu && menu.closest(".scene-toolbar-group > *");
    injectStyles();
    const b = document.createElement("button");
    b.type = "button";
    b.className = "minimal btn btn-secondary mv-chbtn";
    b.title = uiText("Chapters (C adds one)", "Chapitres (C pour ajouter)");
    b.innerHTML = ic("flag");
    b.addEventListener("click", () => {
      if (CH.shown && !folded()) { CH.shown = false; setPref("chapFolded", true); } else { CH.shown = true; setPref("chapFolded", false); }
      drawChapters();
    });
    if (!bar) { b.className += " mv-flagfloat"; document.body.appendChild(b); flagFloat = b; }
    else if (menuWrap) { const w = document.createElement("span"); w.appendChild(b); menuWrap.parentNode.insertBefore(w, menuWrap); }
    else bar.appendChild(b);
  }

  // The movie strip (audit 2026-11-03, Idea 2): Stash 0.32's GroupPage is
  // patchable, so the strip is put in after each render of a group's page,
  // where .detail-body is drawn, instead of looked for every 800 ms. Without
  // PluginApi onPage is false and the poll stays; on a Stash older than 0.32
  // the patch takes but never runs, so the poll also stays until the hook has
  // run once (both are the same idempotent ensureStrip).
  let stripSeen = false;
  const stripHooked = RT.onPage("GroupPage", () => { stripSeen = true; ensureStrip(); }) !== false;
  // 1.9.3 (plan 2026-12-05, 3.4): the 800 ms check returns at once on pages this plugin has no
  // part in (partHere: its own page, Groups pages, a scene's page, or something of its own still
  // held: a scene's chapters, the queue chip, an open menu). The route signal gives the keys back.
  function tick() {
    filmNav();
    if (!labelsWatched) renameLabels();
    if (!partHere(location.pathname, { page: !!pageEl, sid: CH.sceneId, chip: !!document.getElementById("mv-queue"), menu: !!document.getElementById("mv-dotmenu") })) return;
    ensureEntry(); if (!stripHooked || !stripSeen) ensureStrip(); queueTick(); chaptersTick(); if (pageEl) focusFromUrl(); syncKeys();
  }
  setInterval(() => { try { tick(); } catch (e) { log(e.message); } }, 800);
  RT.onRoute(() => { syncKeys(); labelsSoon(0); });
  if(hasPage)setTimeout(filmNav,0);

  // ── The suite's to-do hub: Insights' Actions tab calls these ─────────────
  // Every plugin script loads on every Stash page, so the hub finds this
  // without the /movies page open. `summary` reads what Find reads (the
  // movies in your scenes, this browser's look-ups, the scan's results
  // file) and never looks anything up itself. `scan` and `run` start the
  // jobs Find's buttons start, with the same options and rules, and are
  // refused while a job of ours runs (read fresh from the config).
  async function hubLoad(refresh) {
    if (!S.cands || refresh) await loadAll();
    if (S.err) throw new Error(`${uiText("Movies Toolkit could not read your library:", "Lecture de la bibliothèque impossible :")} ${S.err}`);
    if (!S.cands) throw new Error(uiText("Movies Toolkit could not read your scenes.", "Lecture des scènes impossible."));
  }
  async function hubFresh() { await pollRun(); return hubBusy(S.run); }
  async function hubServer() {
    await checkServer();
    if (!S.server || !S.server.ok)
      throw new Error(`${uiText("Movies Toolkit's server part is not answering", "Le serveur de Movies Toolkit ne répond pas")}${S.server && S.server.err ? `: ${S.server.err}` : ""}. It needs Python 3 on the Stash server.`);
  }
  function hubCounts() {
    const n = { ready: 0, pick: 0, todo: 0, byname: 0 };
    for (const c of S.cands.filter(visible)) {
      const k = pileOf(statusOf(c));
      if (k in n) n[k] += 1;
      if (k === "ready" && c.byName) n.byname += 1;
    }
    n.gaps = (S.groups || []).filter((g) => gaps(g).length).length;
    return n;
  }
  const suite = (window.StashSuite = window.StashSuite || {});
  (suite.toolkits = suite.toolkits || {})[PLUGIN_ID] = {
    v: 1, name: "Movies Toolkit", page: PAGE_PATH, version: PLUGIN_VERSION,
    async summary(o) {
      await hubLoad(!!(o && o.refresh));
      let at = 0;
      for (const r of S.look.values()) if (r && r.state === "ok" && r.at > at) at = r.at;
      if (S.run && S.run.kind === "scan" && S.run.finishedAt > at) at = S.run.finishedAt;
      return { scannedAt: at || null, scanning: runActive() && S.run.kind === "scan", job: hubJob(S.run), items: hubItems(hubCounts(), PAGE_PATH) };
    },
    // a job this tab started (or found running on load) is polled every 3 s already
    async status() { return hubJob(S.run); },
    // Find's primary Scan: the movies not scanned yet (on the Scan step
    // that is every movie Find lists)
    async scan() {
      await hubLoad(false);
      await hubServer();
      if (!serverScan()) throw new Error(`${uiText("The scan needs the server part", "L’analyse nécessite le serveur")} ${SCAN_MIN}. Settings > ${uiText("Plugins: update Movies Toolkit, then Reload plugins.", "Plugins : mets à jour Movies Toolkit, puis recharge les plugins.")}`);
      const busy = await hubFresh();
      if (busy) throw new Error(busy);
      const list = pileList("todo");
      if (!list.length) return uiText("Nothing to scan: every movie in your scenes is scanned or made.", "Tous les films détectés sont déjà analysés ou créés.");
      await startScan(list);
      if (!runActive()) throw new Error(S.msg || uiText("The scan did not start.", "L’analyse n’a pas démarré."));
      return `${uiText("Scanning", "Analyse")} ${plural(list.length, "movie")} ${uiText("as a Stash task. It only reads: nothing is made.", "comme tâche Stash en lecture seule.")}`;
    },
    async run(key) {
      if (key !== "ready") throw new Error(uiText("Movies Toolkit has no quick action for that.", "Aucune action rapide pour cette demande."));
      await hubLoad(false);
      await hubServer();
      const old = oldServer();
      if (old) throw new Error(old);
      const busy = await hubFresh();
      if (busy) throw new Error(busy);
      // exactly what Find's ready sheet starts with every row ticked:
      // openSheet's sheet, then its Run in the background
      const keys = pileList("ready").map((c) => c.key);
      if (!keys.length) return uiText("Nothing to make: no movie is ready.", "Aucun film prêt à créer.");
      S.sheet = { kind: "make", keys, opts: { ...S.defaults }, ready: true, off: new Set() };
      await startSheet("bg");
      if (!runActive()) { S.sheet = null; render(); throw new Error(S.msg || uiText("The run did not start.", "Le traitement n’a pas démarré.")); }
      return `${uiText("Making", "Création")} ${plural(keys.length, "movie")} ${uiText("as a Stash task. History can undo it.", "comme tâche Stash. Annulation possible dans Historique.")}`;
    },
  };

  // ═══ Theme tokens (suiteTheme) ═════════════════════════════════════════════
  // The suite's colours, taken from whatever theme Stash shows (docs/THEME.md
  // "Theme tokens", MAINTENANCE §4.25). With the Flexoki theme plugin on, the
  // tokens are Flexoki's exact values, so nothing changes for its users.
  // Without it they are worked out from the page: its background, a card,
  // the text, muted text and the primary button, so panels sit in Stash's
  // own dark look, a light theme or custom CSS. Colours that mean something
  // (green done, red delete, yellow warning, blue O's and links, the codec
  // and resolution tints) keep their Flexoki hue and are made lighter or
  // darker until they read there: 3:1 for shapes, 4.5:1 for text.
  // Copied identically into every plugin (scripts/check_shared.py); its
  // state is all in the closure.
  //   T = suiteTheme({ id, scope, extra })  scope: the plugin's root selectors
  //   T.start()   writes `scope { --sx-*: ... }` once and again when the theme changes
  //   T.t         the tokens now, as "#RRGGBB" (k and the shadows are not colours)
  //   T.mode      "flexoki", "dark" or "light"
  //   T.on(fn)    fn(T) after a change, for a canvas or a colour set from JS
  //   extra(T)    more CSS the plugin works out from the tokens, rewritten with them
  //   T.parse / hex / lum / contrast / mix / fit / derive / tokensCss: the pure parts
  function suiteTheme(o) {
    o = o || {};
    // Flexoki dark as the plugins have always used it (docs/THEME.md); the
    // plugins' muted text is #878580, not the theme plugin's #9F9D96 (grey)
    const FLEX = {
      bg: "#100F0F", bg2: "#1C1B1A", ui: "#282726", ui2: "#343331", ui3: "#403E3C", raise: "#2D2C2A", edge: "#48463F",
      line: "#0D0C0C", line2: "#0B0A0A", deep: "#000000", slab: "#232120",
      tx3: "#575653", tx2b: "#6F6E69", tx2: "#878580", tx1b: "#B7B5AC", tx: "#CECDC3", hi: "#E6E4D9", grey: "#9F9D96",
      paper: "#FFFCF0", on: "#100F0F", acc: "#DA702C", "acc-tx": "#100F0F",
    };
    // each hue: [base 400, pressed 600, text 300, tint 200, deep 700]
    const HUES = {
      re: ["#D14D41", "#AF3029", "#E8705F", "#F89A8A", "#942822"], or: ["#DA702C", "#BC5215", "#EC8B49", "#F9AE77", "#9D4310"],
      ye: ["#D0A215", "#AD8301", "#DFB431", "#ECCB60", "#8E6B01"], gr: ["#879A39", "#66800B", "#A9BA5A", "#BEC97E", "#536907"],
      cy: ["#3AA99F", "#24837B", "#5ABDAC", "#87D3C3", "#1C6C66"], bl: ["#4385BE", "#205EA6", "#66A0C8", "#92BFDB", "#1A4F8C"],
      pu: ["#8B7EC8", "#5E409D", "#A699D0", "#C4B9E0", "#4F3685"], ma: ["#CE5D97", "#A02F6F", "#E47DA8", "#F4A4C2", "#87285E"],
    };
    Object.keys(HUES).forEach((h) => { const v = HUES[h]; FLEX[h] = v[0]; FLEX[h + "-d"] = v[1]; FLEX[h + "-tx"] = v[2]; FLEX[h + "-l"] = v[3]; });
    // Stash's own dark look, for when nothing can be read
    const STASH = { bg: "#202B33", surface: "#30404D", text: "#F5F8FA", muted: "#BFCCD6", primary: "#137CBD" };
    const SHADOW = (k) => {
      const a = (x) => "rgba(0,0,0," + +(x * k).toFixed(3) + ")";
      return { sh: "0 1px 0 " + a(0.7) + ", 0 12px 24px -10px " + a(0.65), float: "0 1px 0 " + a(0.7) + ", 0 20px 50px -12px " + a(0.75),
               well: "inset 0 2px 5px " + a(0.5) };
    };

    // "#abc", "#aabbcc(dd)", rgb()/rgba() in either syntax, color(srgb ...),
    // "transparent": [r, g, b, a] with r g b 0..255, or null
    function parse(s) {
      if (Array.isArray(s)) return s;
      s = String(s || "").trim().toLowerCase();
      if (s === "transparent") return [0, 0, 0, 0];
      let m = /^#([0-9a-f]{3,8})$/.exec(s);
      if (m) {
        let h = m[1];
        if (h.length === 3 || h.length === 4) h = h.split("").map((c) => c + c).join("");
        if (h.length !== 6 && h.length !== 8) return null;
        const n = (i) => parseInt(h.slice(i, i + 2), 16);
        return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
      }
      m = /^rgba?\(([^)]*)\)$/.exec(s);
      if (m) {
        const p = m[1].split(/[\s,/]+/).filter(Boolean);
        if (p.length < 3) return null;
        const ch = (v) => (/%$/.test(v) ? parseFloat(v) * 2.55 : parseFloat(v));
        const al = p[3] === undefined ? 1 : /%$/.test(p[3]) ? parseFloat(p[3]) / 100 : parseFloat(p[3]);
        const out = [ch(p[0]), ch(p[1]), ch(p[2]), al];
        return out.some((x) => isNaN(x)) ? null : out;
      }
      m = /^color\(srgb\s+([^)]*)\)$/.exec(s);
      if (m) {
        const p = m[1].split(/[\s/]+/).filter(Boolean).map(parseFloat);
        return p.length >= 3 && !p.some(isNaN) ? [p[0] * 255, p[1] * 255, p[2] * 255, p[3] === undefined ? 1 : p[3]] : null;
      }
      return null;
    }
    const clamp = (x) => Math.max(0, Math.min(255, Math.round(x)));
    const hex = (c) => { c = parse(c); return c ? "#" + c.slice(0, 3).map((x) => clamp(x).toString(16).padStart(2, "0")).join("").toUpperCase() : null; };
    // c with alpha laid over an opaque base
    const over = (c, base) => { c = parse(c); base = parse(base); const a = c[3]; return [0, 1, 2].map((i) => c[i] * a + base[i] * (1 - a)).concat(1); };
    // a weight w of b mixed into a (w 0 is a), as color-mix in srgb
    const mix = (a, b, w) => { a = parse(a); b = parse(b); return hex([0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * w)); };
    function lum(c) {
      c = parse(c);
      const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    }
    const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    // c moved toward white (on a dark page) or black (on a light one) in 4%
    // steps until it reaches `ratio` against every colour in `against`
    function fit(c, against, ratio, dark) {
      const to = dark ? "#FFFFFF" : "#000000", worst = (x) => Math.min.apply(null, against.map((b) => contrast(x, b)));
      let out = hex(c);
      for (let i = 1; i <= 25 && worst(out) < ratio; i++) out = mix(c, to, i * 0.04);
      return out;
    }

    // tokens from samples of the page ({ bg, surface, text, muted, border,
    // primary }, any CSS colour; missing ones fall back to Stash's dark look)
    function derive(s) {
      s = s || {};
      const pick = (v, d) => { const c = parse(v); return c && c[3] > 0 ? c : parse(d); };
      const bg = hex(over(pick(s.bg, STASH.bg), "#000000"));
      let tx = hex(over(pick(s.text, STASH.text), bg));
      const dark = lum(bg) < lum(tx) || (lum(bg) < 0.18 && contrast(bg, tx) < 3);
      if (contrast(tx, bg) < 4.5) tx = dark ? "#F5F8FA" : "#1C2127";
      let ui = hex(over(pick(s.surface, parse(s.bg) ? bg : STASH.surface), bg));
      // a card no different from the page (or wildly different) still needs a raised step
      if (contrast(ui, bg) < 1.04 || contrast(ui, bg) > 3 || (dark ? lum(ui) < lum(bg) : false)) ui = mix(bg, tx, dark ? 0.07 : 0.035);
      if (!dark && contrast(ui, bg) < 1.04) ui = bg;
      const t = { bg, ui, tx };
      t.bg2 = dark ? mix(bg, ui, 0.5) : mix(ui, tx, 0.04);
      t.ui2 = mix(ui, tx, dark ? 0.075 : 0.06);
      t.ui3 = mix(ui, tx, dark ? 0.145 : 0.13);
      const bd = parse(s.border);
      if (bd && bd[3] > 0) { const b = hex(over(bd, ui)), r = contrast(b, ui); if (r > 1.1 && r < 3) t.ui3 = b; }
      t.raise = dark ? mix(ui, tx, 0.03) : mix(ui, "#FFFFFF", 0.5);
      t.edge = dark ? mix(ui, tx, 0.19) : mix(ui, "#FFFFFF", 0.7);
      t.line = dark ? mix(bg, "#000000", 0.19) : mix(ui, tx, 0.2);
      t.line2 = dark ? mix(bg, "#000000", 0.31) : mix(ui, tx, 0.22);
      t.deep = dark ? "#000000" : mix(ui, tx, 0.25);
      t.slab = dark ? mix(bg, tx, 0.07) : mix(bg, tx, 0.1);
      t.hi = mix(tx, dark ? "#FFFFFF" : "#000000", 0.45);
      t.tx1b = mix(tx, ui, 0.14);
      const mu = parse(s.muted);
      let tx2 = mix(tx, ui, 0.43);
      if (mu && mu[3] > 0) { const m = hex(over(mu, ui)); if (contrast(m, ui) < contrast(tx, ui) * 0.92) tx2 = m; }
      t.tx2 = fit(tx2, [ui, bg], 4.5, dark);
      t.tx2b = mix(tx, ui, 0.57);
      t.tx3 = mix(tx, ui, 0.66);
      t.grey = fit(mix(tx, ui, 0.3), [ui, bg], 4.5, dark);
      t.paper = FLEX.paper;
      // text on a filled meaning colour: dark ink on Flexoki's 400s, white on the darker light-theme ones
      t.on = dark ? mix(bg, "#000000", 0.4) : "#FFFFFF";
      Object.keys(HUES).forEach((h) => {
        const v = HUES[h];
        t[h] = fit(dark ? v[0] : v[1], [ui, bg], 3, dark);
        t[h + "-d"] = dark ? v[1] : mix(t[h], "#000000", 0.2);
        t[h + "-tx"] = fit(dark ? v[2] : v[1], [ui, bg], 4.5, dark);
        t[h + "-l"] = fit(dark ? v[3] : v[4], [ui, bg], 4.5, dark);
      });
      const pr = parse(s.primary);
      t.acc = pr && pr[3] > 0 ? fit(hex(over(pr, ui)), [ui], 3, dark) : t.or;
      t["acc-tx"] = contrast(t.acc, "#FFFFFF") >= contrast(t.acc, t.on) ? "#FFFFFF" : t.on;
      return t;
    }

    // the CSS for a token set: scope { --sx-name: value; ... }
    function tokensCss(t, mode, scope) {
      const k = mode === "light" ? 0.3 : 1, sh = SHADOW(k);
      const lines = Object.keys(t).map((n) => "--sx-" + n + ": " + t[n] + ";");
      lines.push("--sx-k: " + k + ";", "--sx-sh: " + sh.sh + ";", "--sx-float: " + sh.float + ";", "--sx-well: " + sh.well + ";",
                 "--sx-scheme: " + (mode === "light" ? "light" : "dark") + ";");
      return (scope || ":root") + " {\n  " + lines.join("\n  ") + "\n}";
    }

    // See-through panels (2026-10-25, a forum request: a theme with a slideshow
    // of background pictures, covered by the plugins' solid panels). One
    // switch for the whole suite, read from the page: <html data-sx-glass>
    // (Suite Data's setting "See-through panels" sets it) or, without it, the
    // CSS property --sx-glass on <html> (a theme or Stash's Custom CSS:
    // `:root { --sx-glass: 1; }`). Off, absent or 0: nothing changes. On: the
    // surfaces (bg, bg2, slab, ui, raise) are the same colours at that
    // opacity, so the page shows through every panel without a plugin doing
    // anything; text is lifted until it reads 4.5:1 on a panel laid over a
    // mid-grey picture, with a soft shadow for brighter ones; anything with a
    // floating role (dialog, tooltip, menu, listbox, status, alert) or a
    // navigation role (a bar that sticks over the content as it scrolls) keeps
    // solid surfaces, so a popup never shows the page through it.
    //   value: on / 1 / true (GLASS_A), an opacity (0.6 or 60%), off / 0
    const GLASS_A = 0.65, GLASS_KEYS = ["bg", "bg2", "slab", "ui", "raise"];
    const GLASS_TEXT = ["tx", "tx1b", "tx2", "grey", "hi"].concat(Object.keys(HUES).map((h) => h + "-tx"));
    const GLASS_SOLID = '[role="dialog"], [role="alertdialog"], [role="tooltip"], [role="menu"], [role="listbox"], [role="status"], [role="alert"], [role="navigation"]';
    function glassAlpha(v) {
      const s = String(v == null ? "" : v).trim().toLowerCase().replace(/^["']|["']$/g, "");
      if (!s || /^(0|off|no|none|false)$/.test(s)) return 0;
      if (/^(1|on|yes|true)$/.test(s)) return GLASS_A;
      let n = parseFloat(s);
      if (!isFinite(n) || n <= 0) return 0;
      if (/%$/.test(s) || n > 1) n /= 100;
      return Math.round(Math.min(0.95, Math.max(0.35, n)) * 100) / 100;
    }
    // the tokens see-through at opacity a: surfaces as rgba, text fitted against them over mid-grey
    function glassTokens(t, mode, a) {
      const g = Object.assign({}, t), dark = mode !== "light";
      const behind = (k) => hex(over(parse(t[k]).slice(0, 3).concat(a), "#808080"));
      const against = [behind("bg"), behind("ui")];
      GLASS_TEXT.forEach((k) => { if (t[k]) g[k] = fit(t[k], against, 4.5, dark); });
      GLASS_KEYS.forEach((k) => { const c = parse(t[k]); if (c) g[k] = "rgba(" + c.slice(0, 3).map(clamp).join(", ") + ", " + a + ")"; });
      return g;
    }
    function glassCss(t, mode, scope, a) {
      const sc = scope || ":root", is = ":is(" + sc + ")", fl = ":is(" + GLASS_SOLID + ")";
      const shadow = mode === "light" ? "0 0 2px rgba(255,255,255,0.7)" : "0 1px 2px rgba(0,0,0,0.55)";
      const see = tokensCss(glassTokens(t, mode, a), mode, sc).replace(/\n\}$/, "\n  --sx-glass: " + a + ";\n  text-shadow: " + shadow + ";\n}");
      const solid = tokensCss(t, mode, is + fl + ", " + is + " " + fl + ", " + fl + " " + is).replace(/\n\}$/, "\n  text-shadow: none;\n}");
      return see + "\n" + solid;
    }
    // the switch as the page has it now (0 when off)
    function glassOf() {
      try {
        const h = document.documentElement, at = h.getAttribute ? h.getAttribute("data-sx-glass") : null;
        return glassAlpha(at != null && at !== "" ? at : getComputedStyle(h).getPropertyValue("--sx-glass"));
      } catch (_) { return 0; }
    }

    const T = { t: Object.assign({}, FLEX), mode: "flexoki", glass: 0, FLEX, HUES, STASH, parse, hex, over, mix, lum, contrast, fit, derive, tokensCss, glassAlpha, glassTokens, glassCss, GLASS_A };
    const subs = [];
    let el = null, timer = 0, started = false, css = "";
    T.on = (fn) => { subs.push(fn); return T; };

    // Flexoki's stylesheet defines --fx-bg on <html>; its accent setting is --fx-acc
    function flexokiOn() {
      try { return !!getComputedStyle(document.documentElement).getPropertyValue("--fx-bg").trim(); } catch (_) { return false; }
    }
    // what the page looks like: probes with Stash's (Bootstrap's) classes, so
    // a theme that styles them is read even where no card is on screen
    function sample() {
      const out = {};
      const cs = (e) => getComputedStyle(e);
      const b = document.body, h = document.documentElement;
      const hb = parse(cs(h).backgroundColor), bb = b ? parse(cs(b).backgroundColor) : null;
      let page = hb && hb[3] > 0 ? over(hb, STASH.bg) : null;
      if (bb && bb[3] > 0) page = over(bb, page || STASH.bg);
      if (page) out.bg = page;
      if (b) out.text = cs(b).color;
      if (!b) return out;
      const box = document.createElement("div");
      box.setAttribute("aria-hidden", "true");
      box.style.cssText = "position:absolute;left:-9999px;top:0;width:10px;height:10px;visibility:hidden;pointer-events:none";
      box.innerHTML = '<div class="card"><span class="text-muted">x</span><button type="button" class="btn btn-primary">x</button></div>';
      b.appendChild(box);
      try {
        const card = box.firstChild, c = cs(card);
        out.surface = c.backgroundColor;
        if (parseFloat(c.borderTopWidth) > 0) out.border = c.borderTopColor;
        out.muted = cs(card.firstChild).color;
        out.primary = cs(card.lastChild).backgroundColor;
        if (c.color) out.text = c.color;
      } finally { box.remove(); }
      return out;
    }
    function compute() {
      if (flexokiOn()) {
        const t = Object.assign({}, FLEX);
        // the accent follows the theme plugin's setting (plugins keep their own colours)
        try {
          const a = parse(getComputedStyle(document.documentElement).getPropertyValue("--fx-acc").trim());
          if (a) t.acc = hex(a);
        } catch (_) {}
        return { t, mode: "flexoki" };
      }
      const t = derive(sample());
      return { t, mode: lum(t.bg) < lum(t.tx) ? "dark" : "light" };
    }
    function apply() {
      timer = 0;
      let r;
      try { r = compute(); } catch (e) { return; }
      const g = glassOf();
      const next = (g ? glassCss(r.t, r.mode, o.scope, g) : tokensCss(r.t, r.mode, o.scope)) + (o.extra ? "\n" + o.extra({ t: r.t, mode: r.mode, mix, fit, contrast }) : "");
      T.t = r.t; T.mode = r.mode; T.glass = g;
      if (next === css && el && el.isConnected) return;
      css = next;
      if (!el || !el.isConnected) {
        el = document.getElementById((o.id || "suite") + "-sx") || document.createElement("style");
        el.id = (o.id || "suite") + "-sx";
        document.head.appendChild(el);
      }
      el.textContent = css;
      subs.forEach((fn) => { try { fn(T); } catch (_) {} });
    }
    const soon = () => { if (!timer) timer = setTimeout(apply, 120); };
    T.refresh = apply;
    T.start = () => {
      if (started) return T;
      started = true;
      apply();
      try {
        // a theme arrives as a stylesheet (Stash adds plugin CSS as <link>s,
        // so also wait for each one to load), a class or style on <html> or
        // <body>, or the system's light/dark switch
        const watchLink = (n) => { if (n && n.tagName === "LINK") n.addEventListener("load", soon, { once: true }); };
        const mo = new MutationObserver((list) => {
          for (const m of list) {
            if (m.target === el || (el && el.contains(m.target))) continue;
            if (m.addedNodes) m.addedNodes.forEach(watchLink);
            soon();
          }
        });
        mo.observe(document.head, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "media", "href", "rel"] });
        mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme", "data-bs-theme", "data-fx-accent", "data-sx-glass"] });
        if (document.body) mo.observe(document.body, { attributes: true, attributeFilter: ["class", "style", "data-theme", "data-bs-theme"] });
        document.querySelectorAll('link[rel~="stylesheet"]').forEach((n) => { if (!n.sheet) watchLink(n); });
        const mq = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)");
        if (mq && mq.addEventListener) mq.addEventListener("change", soon);
      } catch (_) {}
      return T;
    };
    return T;
  }

  // ── suiteSettings: the Settings tab's settings cards (shared) ─────────────
  // The same function, character for character, in every toolkit page that
  // has a Settings tab (scripts/check_shared.py compares the copies; the
  // master is scripts/suite_settings.js). 2026-12-05, the user: "show the
  // settings tab into each toolkit the way it is now set up as a tab in
  // performer's toolkit ... all should look the same and be the last tab in
  // each toolkit. with a Cog icon". It draws the settings a plugin declares
  // in its .yml (the very values of Stash's Settings > Plugins) as Performers
  // Toolkit's Settings tab draws its own: cards of rows, a switch, a choice or
  // a box each, saved as soon as they change.
  // o: { id, name, groups: [{ title, icon, c, items: [{ k, label, hint,
  //   type: "switch" (default) | "text" | "number" | "choice", inv (the switch
  //   shows the opposite of the stored true, for "hide..." settings), ph,
  //   opts: [[value, label]] (the first is the default), min, max, secret
  //   (a text that is never put back on the page, an API key: the box stays
  //   empty with "Saved" in it; what is typed replaces it, an empty box keeps
  //   it) }] }],
  //   read: () => Promise<map>, update: (fn) => Promise<map>  (the plugin's
  //   own, read-change-write, every other key kept), toast: (text, kind),
  //   changed: (key, value, map) optional }
  // Returns { mount(el), html(), forget(), cog }: html() is put where the cards
  // go, mount(el) on the element that holds it after every draw of the page.
  function suiteSettings(o) {
    const SS_VER = 1;
    const ICONS = {
      cog: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7M3.6 3.6l1.2 1.2M11.2 11.2l1.2 1.2M3.6 12.4l1.2-1.2M11.2 4.8l1.2-1.2"/>',
      eye: '<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.8"/>',
      key: '<circle cx="5" cy="10.5" r="2.6"/><path d="M7 8.6l6-6M11 4.6l1.6 1.6M9.4 6.2l1.2 1.2"/>',
      folder: '<path d="M1.8 4.2c0-.7.5-1.2 1.2-1.2h3l1.4 1.6h5.6c.7 0 1.2.5 1.2 1.2v6c0 .7-.5 1.2-1.2 1.2H3c-.7 0-1.2-.5-1.2-1.2z"/>',
      keys: '<rect x="1.5" y="4" width="13" height="8" rx="1.5"/><path d="M4 6.5h.01M6.5 6.5h.01M9 6.5h.01M11.5 6.5h.01M5 9.5h6"/>',
      page: '<rect x="2.5" y="1.8" width="11" height="12.4" rx="1.5"/><path d="M5 5h6M5 7.8h6M5 10.6h3.5"/>',
      clock: '<circle cx="8" cy="8" r="6.2"/><path d="M8 4.6V8l2.3 1.5"/>',
      look: '<circle cx="8" cy="8" r="6.2"/><path d="M8 1.8v12.4"/><path d="M8 4.5a3.5 3.5 0 0 1 0 7" fill="currentColor"/>'
    };
    const S = { map: null, err: "", busy: false, el: null };
    const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const svg = (n) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ICONS.cog}</svg>`;
    const kind = (it) => it.type || "switch";
    const item = (k) => { for (const g of o.groups) for (const it of g.items) if (it.k === k) return it; return null; };
    // what a stored map means for one row
    function value(it, m) {
      const v = (m || {})[it.k], t = kind(it);
      if (t === "text") return it.secret ? "" : v == null ? "" : String(v);
      if (t === "number") return v == null || v === "" || !isFinite(+v) ? "" : String(+v);
      if (t === "choice") { const s = v == null ? "" : String(v); return it.opts.some((x) => x[0] === s) ? s : it.opts[0][0]; }
      const on = v === true || v === "true";
      return it.inv ? !on : on;
    }
    // what is stored for a value shown (undefined: the key is removed, Stash's "blank")
    function stored(it, val) {
      const t = kind(it);
      if (t === "text") { const s = String(val == null ? "" : val).trim(); return s ? s : undefined; }
      if (t === "number") {
        const s = String(val == null ? "" : val).trim();
        if (!s) return undefined;
        let n = Number(s);
        if (!isFinite(n)) throw new Error(`"${s}" is not a number`);
        if (it.min != null) n = Math.max(it.min, n);
        if (it.max != null) n = Math.min(it.max, n);
        return n;
      }
      if (t === "choice") return val === it.opts[0][0] && it.opts[0][0] === "" ? undefined : String(val);
      return it.inv ? !val : !!val;
    }
    function row(it, m) {
      const t = kind(it), val = value(it, m), lid = `sxs-${esc(o.id)}-${esc(it.k)}`;
      const has = it.secret && m && m[it.k] != null && String(m[it.k]).trim() !== "";
      const lab = `<span class="sxs-l"><b id="${lid}">${esc(it.label)}</b>${it.hint ? `<span>${esc(it.hint)}</span>` : ""}</span>`;
      let c;
      if (t === "text" || t === "number")
        c = `<input class="sxs-in" type="${t === "number" ? "number" : it.secret ? "password" : "text"}"${t === "number" && it.min != null ? ` min="${it.min}"` : ""}${t === "number" && it.max != null ? ` max="${it.max}"` : ""} data-sxs-t="${esc(it.k)}" value="${esc(val)}" placeholder="${esc(has ? uiText("Saved: enter a replacement","Enregistrée · saisir une nouvelle clé") : it.ph || "")}" aria-labelledby="${lid}" spellcheck="false" autocomplete="off"${S.busy ? " disabled" : ""}>`;
      else if (t === "choice")
        c = `<span class="sxs-seg" role="group" aria-labelledby="${lid}">${it.opts.map(([v, l]) => `<button type="button" class="${val === v ? "on" : ""}" aria-pressed="${val === v}" data-sxs-c="${esc(it.k)}" data-v="${esc(v)}"${S.busy ? " disabled" : ""}>${esc(l)}</button>`).join("")}</span>`;
      else
        c = `<button type="button" class="sxs-sw${val ? " on" : ""}" role="switch" aria-checked="${!!val}" aria-labelledby="${lid}" data-sxs-s="${esc(it.k)}"${S.busy ? " disabled" : ""}><i></i></button>`;
      return `<div class="sxs-row${t === "text" || it.wide ? " sxs-wide" : ""}">${lab}${c}</div>`;
    }
    function html() {
      if (!o.groups.length) return "";
      if (S.err && !S.map) return `<div class="sxs-grid"><section class="sxs-g" style="--acc:var(--sx-re)"><div class="sxs-h"><span class="sxs-ico">${svg("cog")}</span><b role="heading" aria-level="2">${uiText("Settings","Réglages")}</b></div>
        <div class="sxs-row"><span class="sxs-l"><b>${uiText("Not read:","Lecture impossible :")} ${esc(S.err)}</b><span>${uiText("Settings are protected until they can be read.","Les réglages restent protégés tant que la lecture est impossible.")}</span></span><button type="button" class="sxs-btn" data-sxs-a="read">${uiText("Read again","Relire")}</button></div></section></div>`;
      if (!S.map) return `<div class="sxs-grid"><section class="sxs-g"><div class="sxs-h"><span class="sxs-ico">${svg("cog")}</span><b role="heading" aria-level="2">${uiText("Settings","Réglages")}</b></div><div class="sxs-row"><span class="sxs-l"><span>${uiText("Reading settings…","Lecture des réglages…")}</span></span></div></section></div>`;
      return `<div class="sxs-grid">${o.groups.map((g) => `<section class="sxs-g" style="--acc:var(--sx-${esc(g.c || "gr")})" aria-label="${esc(g.title)}">
        <div class="sxs-h"><span class="sxs-ico">${svg(g.icon)}</span><b role="heading" aria-level="2">${esc(g.title)}</b></div>
        <div class="sxs-rows">${g.items.map((it) => row(it, S.map)).join("")}</div></section>`).join("")}</div>
        <p class="sxs-note">${uiText("Changes are saved automatically. Also available in Stash Settings → Plugins →","Sauvegarde automatique. Aussi disponible dans les paramètres Stash → Plugins →")} ${esc(o.name)}.</p>`;
    }
    function css() {
      if (typeof document === "undefined" || !document.head) return;
      let st = document.getElementById("sxs-css");
      if (st && st.getAttribute("data-v") === String(SS_VER)) return;
      if (!st) { st = document.createElement("style"); st.id = "sxs-css"; document.head.appendChild(st); }
      st.setAttribute("data-v", String(SS_VER));
      st.textContent = [
        ".sxs-grid { column-width: 360px; column-gap: 10px; margin-bottom: 8px; }",
        ".sxs-g { display: block; break-inside: avoid; margin: 0 0 10px; padding: 12px 14px 6px; color: var(--sx-tx); --acc: var(--sx-gr);",
        "  background: linear-gradient(180deg, var(--sx-raise) 0, var(--sx-ui) 64px); border: 1px solid var(--sx-line); border-top-color: var(--sx-edge); border-radius: 12px;",
        "  box-shadow: 0 1px 0 rgba(0,0,0,calc(.7*var(--sx-k, 1))), 0 12px 24px -10px rgba(0,0,0,calc(.65*var(--sx-k, 1))); }",
        ".sxs-h { display: flex; align-items: center; gap: 10px; margin: 0 0 4px; }",
        ".sxs-h b { font-size: 14px; color: var(--sx-hi); }",
        ".sxs-ico { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 8px; color: var(--acc); background: color-mix(in srgb, var(--acc) 16%, var(--sx-ui)); }",
        ".sxs-rows { display: flex; flex-direction: column; min-width: 0; }",
        ".sxs-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 14px; padding: 10px 0; border-top: 1px solid var(--sx-ui); }",
        ".sxs-rows > .sxs-row:first-child { border-top: 0; }",
        ".sxs-row.sxs-wide > .sxs-l { flex: 1 1 100%; }",
        ".sxs-l { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 160px; }",
        ".sxs-l b { font-weight: 500; color: var(--sx-tx1b, var(--sx-tx)); font-size: 13px; }",
        ".sxs-l span { color: var(--sx-tx2); font-size: 12px; }",
        ".sxs-in { flex: 1 1 100%; min-width: 0; box-sizing: border-box; background: var(--sx-bg2); color: var(--sx-hi); border: 1px solid var(--sx-deep); border-bottom-color: var(--sx-ui2); border-radius: 8px;",
        "  padding: 5px 9px; font: inherit; font-size: 13px; box-shadow: inset 0 2px 5px rgba(0,0,0,calc(.5*var(--sx-k, 1))); }",
        ".sxs-in[type=number] { flex: 0 0 120px; }",
        ".sxs-in:focus-visible { outline: 2px solid var(--sx-bl); outline-offset: 1px; }",
        ".sxs-seg { display: inline-flex; flex-wrap: wrap; max-width: 100%; padding: 3px; gap: 2px; background: var(--sx-bg2); border: 1px solid var(--sx-deep); border-bottom-color: var(--sx-ui2); border-radius: 10px; }",
        ".sxs-seg button { background: none; border: 1px solid transparent; color: var(--sx-tx1b, var(--sx-tx)); font: inherit; font-size: 13px; padding: 4px 10px; border-radius: 8px; cursor: pointer; white-space: nowrap; }",
        ".sxs-seg button:hover { color: var(--sx-hi); }",
        ".sxs-seg button.on { color: var(--sx-hi); background: color-mix(in srgb, var(--sx-bl) 22%, var(--sx-ui2)); border-color: color-mix(in srgb, var(--sx-bl) 50%, transparent); }",
        ".sxs-sw { flex: none; width: 40px; height: 24px; padding: 0; border: 0; border-radius: 12px; background: var(--sx-ui3); position: relative; cursor: pointer; }",
        ".sxs-sw i { position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: var(--sx-tx2); transition: left .15s ease, background .15s ease; }",
        ".sxs-sw.on { background: var(--acc); }",
        ".sxs-sw.on i { left: 19px; background: var(--sx-paper); }",
        ".sxs-sw:disabled, .sxs-seg button:disabled { cursor: default; opacity: .6; }",
        ".sxs-sw:focus-visible, .sxs-seg button:focus-visible, .sxs-btn:focus-visible { outline: 2px solid var(--sx-bl); outline-offset: 2px; }",
        ".sxs-btn { flex: none; font: inherit; font-size: 13px; color: var(--sx-tx); background: var(--sx-ui2); border: 1px solid var(--sx-line); border-top-color: var(--sx-edge); border-radius: 8px; padding: 5px 12px; cursor: pointer; }",
        ".sxs-note { margin: 0 0 12px; color: var(--sx-tx2); font-size: 12px; }",
        "@media (prefers-reduced-motion: reduce) { .sxs-sw i { transition: none; } }"
      ].join("\n");
    }
    // redraws only the cards; the control that had the focus gets it back
    function draw() {
      const el = S.el;
      if (!el || !el.isConnected) return;
      const a = typeof document !== "undefined" ? document.activeElement : null;
      const at = a && el.contains(a) && a.dataset ? ["sxsS", "sxsC", "sxsT"].map((k) => [k, a.dataset[k]]).find((x) => x[1] != null) : null;
      const v = at && at[0] === "sxsC" ? a.dataset.v : null;
      el.innerHTML = html();
      if (at) {
        const b = Array.from(el.querySelectorAll("button, input")).find((x) => x.dataset[at[0]] === at[1] && (v == null || x.dataset.v === v));
        if (b && b.focus) b.focus({ preventScroll: true });
      }
    }
    async function load() {
      if (S.busy) return;
      S.busy = true; S.err = ""; draw();
      try { const m = await o.read(); S.map = m && typeof m === "object" ? { ...m } : {}; }
      catch (e) { S.err = (e && e.message) || String(e); }
      S.busy = false; draw();
    }
    async function save(it, val) {
      if (S.busy || !S.map) return;
      let v;
      try { v = stored(it, val); } catch (e) { o.toast(`Not saved: ${e.message}`, "error"); draw(); return; }
      S.busy = true; draw();
      try {
        const m = await o.update((cur) => { const n = { ...(cur || {}) }; if (v === undefined) delete n[it.k]; else n[it.k] = v; return n; });
        if (m && typeof m === "object") S.map = { ...m };
        else { S.map = { ...S.map }; if (v === undefined) delete S.map[it.k]; else S.map[it.k] = v; }
        o.toast(uiText("Saved","Enregistré"), "done");
        if (o.changed) { try { o.changed(it.k, v, S.map); } catch (_) {} }
      } catch (e) { o.toast(`Not saved: ${(e && e.message) || e}`, "error"); }
      S.busy = false; draw();
    }
    function onClick(ev) {
    const playMovie=ev.target.closest?.("[data-movie-play]");
    if(playMovie){ev.preventDefault();loadMovieQueue(playMovie.dataset.moviePlay);return;}
      const t = ev.target && ev.target.closest ? ev.target.closest("[data-sxs-s], [data-sxs-c], [data-sxs-a]") : null;
      if (!t || !S.el || !S.el.contains(t) || t.disabled) return;
      ev.preventDefault();
      if (t.dataset.sxsA === "read") { S.map = null; load(); return; }
      const it = item(t.dataset.sxsS || t.dataset.sxsC);
      if (!it) return;
      if (t.dataset.sxsS != null) save(it, !value(it, S.map));
      else if (t.dataset.v !== value(it, S.map)) save(it, t.dataset.v);
    }
    function onChange(ev) {
      const t = ev.target;
      if (!t || !t.dataset || t.dataset.sxsT == null) return;
      const it = item(t.dataset.sxsT);
      if (!it) return;
      if (it.secret) { if (String(t.value).trim()) save(it, t.value); return; }      // an empty box keeps the key
      if (String(t.value).trim() !== value(it, S.map)) save(it, t.value);
    }
    function onKey(ev) {
      const t = ev.target;
      if (ev.key === "Enter" && t && t.dataset && t.dataset.sxsT != null && t.blur) { ev.preventDefault(); t.blur(); }
    }
    // after every draw of the page: the cards go into el (a fresh element each time)
    function mount(el) {
      if (!el) return;
      css();
      if (S.el !== el) {
        S.el = el;
        el.addEventListener("click", onClick);
        el.addEventListener("change", onChange);
        el.addEventListener("keydown", onKey);
      }
      draw();
      if (!S.map && !S.busy && !S.err) load();
    }
    // read them again on the next mount (the tab opened again, or Read again)
    function forget() { if (!S.busy) { S.map = null; S.err = ""; } }
    return { mount, html, forget, cog: ICONS.cog, _t: { value, stored, item, S } };
  }

  // Every element the toolkit draws sits under one of these: its page, a
  // group page's strip, the chapter panel (docked or floating on body), the
  // chapter pins on the player's seek bar, the queue chip, the toast, the
  // pin menu and the two buttons it adds to Stash's toolbars. An element
  // outside them would get no colour at all.
  // 1.9.1 (design audit 2026-11-25): muted text on a raised card (its gradient's
  // light top) read 3.8-4.0:1 at tx2. Inside raised surfaces it is --mv-tx2r
  // instead: Flexoki's grey #9F9D96, or tx2 lifted to 4.5:1 against the raise,
  // the card and ui2 in another theme (Performers Toolkit 0.32.2's rule). With
  // see-through panels on, the suite has lifted tx2 for the picture behind: kept.
  const THEME = suiteTheme({ id: "movies", scope: ".mv, #mv-chap, .mv-strip, #mv-queue, #sx-toasts, #mv-dotmenu, #mv-pins, .mv-entry, .mv-chbtn", extra: (X) =>
    ".mv, #mv-chap, #mv-queue, #mv-dotmenu { --mv-tx2r: " + (mvGlassOn() ? "var(--sx-tx2)" : X.mode === "flexoki" ? "#9F9D96"
      : X.fit(X.t.tx2, [X.t.raise, X.t.ui, X.t.ui2], 4.5, X.contrast(X.t.bg, "#FFFFFF") > X.contrast(X.t.bg, "#000000"))) + "; }" });
  // see-through panels on (MAINTENANCE 4.25c: <html data-sx-glass> or --sx-glass on <html>)
  function mvGlassOn() {
    try { const h = document.documentElement, a = h.getAttribute("data-sx-glass"), v = a != null && a !== "" ? a : getComputedStyle(h).getPropertyValue("--sx-glass"); return parseFloat(v) > 0; } catch (_) { return false; }
  }

  function injectStyles() {
    if (document.getElementById("movies-styles")) return;
    THEME.start();
    const s = document.createElement("style");
    s.id = "movies-styles";
    s.textContent = `
.mv, #mv-chap, .mv-strip, #mv-queue, #mv-dotmenu { --bg: var(--sx-bg); --bg2: var(--sx-bg2); --ui: var(--sx-ui); --ui2: var(--sx-ui2); --ui3: var(--sx-ui3); --tx3: var(--sx-tx3); --tx2: var(--sx-tx2);
  --tx1b: var(--sx-tx1b); --tx: var(--sx-tx); --hi: var(--sx-hi); --re: var(--sx-re); --or: var(--sx-or); --ye: var(--sx-ye); --gr: var(--sx-gr); --cy: var(--sx-cy); --bl: var(--sx-bl);
  --pu: var(--sx-pu); --ma: var(--sx-ma); --acc: var(--bl); }
.mv { max-width: 1180px; margin: 24px auto 48px; padding: 18px; color: var(--tx); font-size: 14px; text-align: left;
  background: var(--bg); border-radius: 16px; border: 1px solid var(--sx-deep); border-top-color: var(--sx-slab); box-shadow: 0 20px 50px -20px rgba(0,0,0,calc(.7*var(--sx-k))); }

.mv .v3 {--accent:var(--ember,var(--bl));container-type:inline-size}
.v3 .v3-bar {display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:12px 0}
.v3 [role=status]{font-size:13px;color:var(--tx2)}
.mv .v3 input[type=number]{width:78px}
.v3-panes{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,3fr);gap:16px;align-items:start}
.v3-list{overflow:auto;max-height:60vh;scrollbar-width:thin}
.mv .v3-list button{width:100%;display:grid;grid-template-columns:72px minmax(0,1fr) auto;align-items:center;gap:12px;padding:12px;text-align:left;background:var(--bg2);color:var(--tx);border:1px solid transparent;border-radius:9px;margin-bottom:5px;font:inherit}
.mv .v3-list button:hover{background:var(--ui)}
.mv .v3-list [aria-current=true]{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 9%,var(--bg2))}
.v3-list b,.v3-list small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.v3 small,.v3-detail p{color:var(--tx2);margin:6px 0;line-height:1.5}
.v3-list em{font:inherit;font-size:12px;color:var(--tx2)}
.v3-list [aria-current=true] em,.v3-detail .lit{color:var(--accent)}
.v3 img{width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:6px;background:var(--ui)}
.v3-detail{border-radius:12px;border:1px solid var(--ui3);padding:8px 24px 22px;background:var(--bg2);overflow-wrap:anywhere}
.v3-hero{display:grid;grid-template-columns:40% 1fr;gap:20px;align-items:center;margin:22px 0}
.v3-hero strong{font-size:clamp(20px,2.1vw,30px);line-height:1.2;color:var(--hi)}
.v3-detail h3{font-size:18px;margin:22px 0 6px}
.v3-detail ol{list-style:none;display:flex;gap:5px;margin:24px 0;padding:0}
.v3-detail li{flex:1;border-top:3px solid var(--ui3);padding-top:8px;color:var(--tx2);font-size:12px}
.v3-detail li.lit{border-color:currentColor}
.mv .v3-detail .mv-pri{padding:12px 18px}
.mv .v3-back{display:none}
.mv .v3 button:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.mv .v3 input:not([type=checkbox]){border-color:var(--ui3);background:var(--ui)}
.mv .v3 .mv-link{color:var(--ember,var(--bl))}
.mv .v3 .mv-link:hover{text-decoration:underline}
.v3-detail .v3-bar{margin-bottom:0}
@media(max-width:600px){
.mv:has(.v3) .mv-head>a{display:none}
.mv:has(.v3) .mv-head{gap:6px}
.mv:has(.v3) .mv-title{font-size:16px}
.mv:has(.v3) .mv-language{max-width:100px}
.mv:has(.v3) .mv-head [data-tab=sources]{font-size:0}
.mv:has(.v3) .mv-head [data-tab=sources] svg{width:18px;height:18px}
.mv .v3 .v3-bar{gap:6px}
.mv .v3 .v3-bar button{font-size:12px;min-height:34px}
.mv .v3 .v3-bar input[type=search]{flex:1;width:110px}
.mv .v3 .v3-bar [data-fi=view]{padding:6px}
}
@container(max-width:780px){
.v3-panes{display:block}
.v3-panes.detail .v3-left,.v3-panes:not(.detail) .v3-detail{display:none}
.mv .v3-back{display:block}
.v3-detail{padding:4px 12px 14px}
.v3-hero{gap:12px;grid-template-columns:32% 1fr}
.v3-detail ol{display:grid}
.v3-detail li{font-size:0}
.v3-detail li[aria-current]{grid-column:span 3;font-size:12px}
.v3-detail ol{grid-template-columns:repeat(7,1fr)}
.mv .v3-list button{grid-template-columns:52px minmax(0,1fr) auto;padding:8px;gap:7px}
.mv .v3-detail .mv-pri{width:100%}
.v3:has(.detail) fieldset>.v3-bar{display:none}
.v3:has(.detail) fieldset>[role=status]:empty{display:none}
}
.mv-films fieldset{border:0;min-width:0;padding:0}
.mv-films .mv-line{gap:9px;flex-wrap:wrap;margin:10px 0}
.mv-films input:not([type=checkbox]){background:var(--card);color:inherit;border:1px solid currentColor;border-radius:6px;padding:7px;max-width:100%}
.mv-films input[type=number]{width:92px}
.mv-film-row{display:grid;grid-template-columns:22px minmax(0,1fr) auto auto;align-items:center;gap:12px;border-top:1px solid #8996a444;padding:9px 0;overflow-wrap:anywhere}
.mv-film-row input{width:17px;height:17px}
.mv-film-row .mv-line{margin:0}
@media(max-width:720px){.mv-film-row{grid-template-columns:22px minmax(0,1fr) auto}.mv-film-row .mv-line{grid-column:2/-1}}
.mv[data-tab="movies"] { --acc: var(--or); } .mv[data-tab="chapters"] { --acc: var(--gr); } .mv[data-tab="history"] { --acc: var(--pu); }
.mv *, #mv-chap *, .mv-strip *, #mv-queue *, #mv-dotmenu * { box-sizing: border-box; }
.mv button, #mv-chap button, .mv-strip button, #mv-queue button, #mv-dotmenu button { font: inherit; }
.mv-ic { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; flex: none; }
.mv-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
.mv-title { font-size: 22px; font-weight: 700; color: var(--hi); display: flex; align-items: center; gap: 8px; }
.mv-title .mv-ic { width: 20px; height: 20px; color: var(--acc); }
.mv-tabs { display: flex; gap: 4px; flex-wrap: wrap; margin-left: auto; padding: 4px; border-radius: 10px; background: var(--bg2);
  border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2); box-shadow: inset 0 2px 4px rgba(0,0,0,calc(.5*var(--sx-k))); }
.mv-tab { display: inline-flex; align-items: center; gap: 7px; background: none; border: 1px solid transparent; color: var(--tx1b);
  border-radius: 8px; padding: 6px 13px; cursor: pointer; }
.mv-tab .mv-ic { color: var(--tc); opacity: .75; }
.mv-hero { display: flex; flex-direction: column; gap: 2px; margin: 4px 0 10px; }
.mv-hero b { color: var(--hi); font-size: 16px; }
.mv-st { font-size: 12px; color: var(--c); border: 1px solid color-mix(in srgb, var(--c) 45%, transparent); border-radius: 6px; padding: 0 6px; margin-left: 6px; white-space: nowrap; }
.mv-more2 { color: var(--tx2); font-size: 12px; white-space: nowrap; }
.mv-crow:hover .mv-more2 { color: var(--hi); }
.mv-setup .mv-intro { margin: 2px 0 8px; }
.mv-srcs { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 8px; }
.mv-src1 { background: var(--bg2); border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2); border-radius: 8px; padding: 8px 10px; }
.mv-src1 .mv-ch { margin-bottom: 2px; }
.mv-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--ye); flex: none; }
.mv-src1.ok .mv-dot { background: var(--gr); }
.mv-src { margin: 0 0 10px; }
.mv-settings .mv-opts { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0; }
.mv-opts.mv-col { flex-direction: column; align-items: flex-start; display: flex; gap: 6px; }
.mv-tog:disabled { opacity: .5; cursor: default; }
.mv-btn.mv-on { color: var(--hi); border-top-color: var(--tx3); background: var(--ui3); }
.mv-run { border-top-color: var(--cy); }
.mv-runend { border-top-color: var(--gr); }
.mv-run .mv-ch .mv-ic { color: var(--gr); }
.mv-track { height: 7px; margin: 8px 0 4px; background: var(--bg2); border-radius: 6px; overflow: hidden; box-shadow: inset 0 1px 2px rgba(0,0,0,calc(.6*var(--sx-k))); }
.mv-track i { display: block; height: 100%; background: var(--cy); box-shadow: inset 0 1px 0 rgba(255,255,255,.2); transition: width .4s; }
.mv-det { margin-top: 6px; color: var(--tx1b); font-size: 13px; }
.mv-det summary { cursor: pointer; color: var(--tx); }
.mv-veil { position: fixed; inset: 0; background: rgba(0,0,0,calc(.55*var(--sx-k))); z-index: 1045; }
.mv-sheet { position: fixed; z-index: 1046; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(560px, calc(100vw - 24px)); max-height: calc(100vh - 40px); overflow-y: auto;
  padding: 16px; background: linear-gradient(180deg, var(--sx-raise) 0, var(--sx-ui) 64px); border: 1px solid var(--sx-line); border-top-color: var(--sx-edge); border-radius: 12px;
  box-shadow: 0 20px 50px -12px rgba(0,0,0,calc(.75*var(--sx-k))); color: var(--tx); font-size: 14px; }
.mv-sheet .mv-ch b { font-size: 18px; color: var(--hi); }
.mv-sbtns { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 14px; }
.mv-runways { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 14px; }
@media (max-width: 575.98px) { .mv-runways { grid-template-columns: 1fr; } }
.mv-way { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; text-align: left; cursor: pointer; padding: 10px 12px; border-radius: 10px;
  background: linear-gradient(180deg, var(--ui2), var(--ui)); color: var(--tx); border: 1px solid var(--sx-line2); border-top-color: var(--ui3); font: inherit; }
.mv-way b { color: var(--hi); display: flex; align-items: center; gap: 6px; }
.mv-way > .mv-ic { display: none; }
.mv-way span { color: var(--tx2); font-size: 12px; line-height: 1.4; }
.mv-way:hover { border-top-color: var(--tx3); }
.mv-way.mv-pri { background: color-mix(in srgb, var(--bl) 22%, var(--ui)); border-color: color-mix(in srgb, var(--bl) 55%, transparent); }
.mv-way.mv-pri b { color: var(--sx-bl-tx); }
.mv-pickhead { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 2px 0 6px; color: var(--sx-ye-tx); }
.mv-pickhead b { color: var(--hi); }
.mv-cfoot { margin-top: 10px; }
.mv-ch { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }
.mv-ch b { color: var(--hi); }
.mv-sc-meta {margin:6px 0;padding:10px 12px;border-left:2px solid #618295;overflow-wrap:anywhere}
.mv-sc-meta details {margin:6px 0;cursor:pointer}
.mv-reason {display:block;margin-top:4px}
.mv-cast-clues {font-size:.85em;overflow-wrap:anywhere;border-left:2px solid currentColor;padding-left:6px;margin:6px 0}
.mv-cast-clues summary {cursor:pointer}
.mv-weak {margin:10px 0}
.mv-weak summary {cursor:pointer}
.mv-choices .mv-probable {border-left:3px solid #65d8ac}
.mv-likely {color:#65d8ac}
.mv-caution {color:#ffd184}
.mv-choices { display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:10px;margin:10px 0 }
.mv-choices .mv-choice { display:grid;grid-template-columns:70px minmax(0,1fr);padding:12px;cursor:default;overflow-wrap:anywhere }
.mv-choices .mv-choice .mv-line {grid-column:1/-1;align-self:end}
.mv-choices .mv-cov {width:70px;height:98px}
.mv-compare {padding:12px;background:var(--bg2);border-radius:9px;margin:12px 0;container-type:inline-size}
.mv-field {display:grid;grid-template-columns:95px repeat(var(--cols),minmax(0,1fr));gap:6px;align-items:stretch;margin:6px 0}
.mv-field b {align-self:center}
.mv-proof {margin-top:8px;container-type:inline-size}
.mv-proofrow {padding:12px 0;border-top:1px solid var(--ui3)}
.mv-proofpair {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:6px 0}
.mv-proofpair>div {background:var(--ui);border-radius:8px;padding:10px;overflow-wrap:anywhere}
.mv-proofpair img {float:left;width:112px;max-width:40%;aspect-ratio:16/10;object-fit:contain;margin:0 10px 6px 0}
.mv-proofpair small {color:var(--tx2)}
@container (max-width:580px){.mv-proofpair{grid-template-columns:1fr}}
.mv-language {border:1px solid var(--ui3);background:var(--ui);color:var(--tx);border-radius:6px;padding:5px 8px;font:inherit;max-width:100%}
.mv-match {padding:12px;background:var(--bg2);border-radius:8px;margin:10px 0;overflow-wrap:anywhere}
.mv-matchrow {border-top:1px solid var(--ui3);padding:10px 0}
.mv-matchrow strong {font-size:13px;color:var(--tx2)}
.mv-match .mv-line {flex-wrap:wrap}
.mv-recap {margin:8px 0;overflow-wrap:anywhere}
.mv-recap summary {cursor:pointer;color:var(--hi)}
.mv-recap li {margin:4px 0}
.mv-field button {padding:8px;border:1px solid var(--ui3);background:var(--ui);color:var(--tx);border-radius:7px;text-align:left;cursor:pointer;overflow-wrap:anywhere;max-height:190px;overflow:auto}
.mv-field button[aria-pressed=true]{border-color:#45cab9;background:rgba(42,173,154,.14)}
.mv-field button:focus-visible,.mv-field button:hover{outline:2px solid var(--bl)}
.mv-field small {display:block;color:var(--tx2);margin-bottom:4px}
.mv-field img {display:block;max-width:100%;max-height:135px;object-fit:contain}
@container (max-width:590px){.mv-field {grid-template-columns:repeat(var(--cols),minmax(0,1fr))}.mv-field b{grid-column:1/-1}}
@container (max-width:375px){.mv-field {grid-template-columns:1fr}.mv-field span{display:none}}
.mv-choice { display: flex; align-items: center; gap: 10px; padding: 4px 6px; border-radius: 8px; background: var(--bg2); border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2); }
.mv-cov.mv-sm { width: 30px; height: 42px; }
#mv-dotmenu { position: fixed; z-index: 1060; min-width: 190px; padding: 8px; color: var(--tx); font-size: 13px; background: linear-gradient(180deg, var(--sx-raise) 0, var(--sx-ui) 64px);
  border: 1px solid var(--sx-line); border-top-color: var(--sx-edge); border-radius: 12px; box-shadow: 0 20px 50px -12px rgba(0,0,0,calc(.75*var(--sx-k))); }
#mv-dotmenu b { color: var(--hi); display: block; margin-bottom: 6px; }
#mv-dotmenu .mv-btn { width: 100%; justify-content: flex-start; margin-top: 4px; }
.mv-read { color: var(--tx2); font-size: 12px; display: inline-flex; align-items: center; gap: 8px; }
a.mv-btn, a.mv-sname { text-decoration: none; }
.mv-tab:hover { color: var(--hi); }
.mv-tab.on { color: var(--hi); background: var(--ui2); background: color-mix(in srgb, var(--tc) 24%, var(--ui));
  border-color: color-mix(in srgb, var(--tc) 55%, transparent); box-shadow: inset 0 1px 0 rgba(255,255,255,.08), 0 2px 6px rgba(0,0,0,calc(.4*var(--sx-k))); }
.mv-tab.on .mv-ic { opacity: 1; }
.mv-card, #mv-chap, #mv-queue { background: linear-gradient(180deg, var(--sx-raise) 0, var(--sx-ui) 64px); border: 1px solid var(--sx-line); border-top-color: var(--sx-edge); border-radius: 12px;
  box-shadow: 0 1px 0 rgba(0,0,0,calc(.7*var(--sx-k))), 0 12px 24px -10px rgba(0,0,0,calc(.65*var(--sx-k))); }
.mv-card { padding: 10px 12px; margin-bottom: 8px; }
.mv-intro { color: var(--tx1b); font-size: 13px; margin: 0 0 12px; line-height: 1.5; }
.mv-note { color: var(--tx2); font-size: 12px; margin: 6px 0; }
.mv-warnt { color: var(--sx-ye-tx); }
.mv-muted { color: var(--tx2); font-size: 12px; }
.mv-grow { flex: 1; }
.mv-card.mv-empty { display: flex; flex-direction: column; gap: 3px; align-items: center; text-align: center; padding: 22px 16px; color: var(--tx2); font-size: 13px; }
.mv-empty b { color: var(--hi); font-size: 16px; font-weight: 600; }
.mv-load { padding: 48px 0; text-align: center; color: var(--tx2); }
.mv-lbar { width: 260px; max-width: 80%; height: 6px; margin: 14px auto 0; background: var(--bg2); border-radius: 6px; overflow: hidden; box-shadow: inset 0 1px 2px rgba(0,0,0,calc(.6*var(--sx-k))); }
.mv-lbar i { display: block; width: 40%; height: 100%; background: var(--acc); border-radius: 6px; animation: mvSlide 1.1s ease-in-out infinite; }
@keyframes mvSlide { 0% { transform: translateX(-100%); } 100% { transform: translateX(250%); } }
.mv-err { color: var(--sx-re-tx); }
.mv-card.mv-err { border-color: var(--re); }
.mv-msg { border-top-color: var(--gr); }
.mv-busy { border-top-color: var(--cy); color: var(--sx-cy-tx); }
.mv-warnc { border-top-color: var(--ye); }
.mv-warnc .mv-ch b { color: var(--sx-ye-tx); }
/* the chapters field is the plugin's data, not something to read on the
   scene page (Stash lists custom fields there): its row hidden, and the
   whole section when it is the only field (!important beats Stash's own display on its detail rows) */
.detail-item.custom-field-chapters { display: none !important; }
.custom-fields:not(:has(.detail-item:not(.custom-field-chapters))) { display: none !important; }
.mv-line { color: var(--tx1b); font-size: 13px; margin: 0 0 10px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.mv-btn { display: inline-flex; align-items: center; gap: 6px; background: linear-gradient(180deg, var(--ui2), var(--ui)); color: var(--tx);
  border: 1px solid var(--sx-line2); border-top-color: var(--ui3); border-radius: 8px; padding: 5px 12px; cursor: pointer; box-shadow: 0 1px 2px rgba(0,0,0,calc(.5*var(--sx-k)));
  white-space: nowrap; font-size: 13px; }
.mv-btn:hover { color: var(--hi); border-top-color: var(--tx3); }
.mv-btn:disabled { opacity: .55; cursor: default; }
/* 1.9.1 (design audit): dark text on a filled button read 3.1-4.3:1 where the gradient darkened toward
   black; the button is the accent itself, THEME's primary recipe (4.8:1 or more with Flexoki; red 4.4:1) */
.mv-btn.mv-pri { background: var(--acc); color: var(--sx-on); font-weight: 600; }
.mv-btn.mv-danger { background: var(--re); color: var(--sx-on); font-weight: 600; }
.mv-btn.mv-sm { padding: 3px 8px; font-size: 12px; }
.mv-more { display: flex; margin: 8px auto; }
.mv-link { background: none; border: 0; color: var(--sx-bl-tx); cursor: pointer; padding: 0 4px; font-size: 12px; }
.mv-link:hover { color: var(--sx-bl-tx); text-decoration: underline; }
.mv-x { background: none; border: 0; color: var(--tx2); cursor: pointer; padding: 2px; display: inline-flex; }
.mv-x:hover { color: var(--hi); }
.mv-tbar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; }
.mv-chip { background: var(--bg2); color: var(--tx1b); border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2); border-radius: 8px; padding: 4px 10px; cursor: pointer; font-size: 13px; }
.mv-chip.on { color: var(--hi); background: var(--ui2); background: color-mix(in srgb, var(--acc) 22%, var(--sx-ui2)); border-color: color-mix(in srgb, var(--acc) 50%, transparent); }
.mv-pill { font-size: 12px; color: var(--tx1b); background: var(--bg2); border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2); border-radius: 6px; padding: 0 6px; margin-left: 4px; white-space: nowrap; }
.mv-pill.mv-off { color: var(--tx3); text-decoration: line-through; }
.mv-pill.mv-warn { color: var(--sx-ye-tx); }
.mv-pill.mv-good { color: var(--sx-gr-tx); }
.mv-pill.mv-acc { color: var(--acc); }
.mv-tog { display: inline-flex; align-items: center; gap: 7px; background: var(--bg2); color: var(--tx1b); border: 1px solid var(--sx-deep);
  border-bottom-color: var(--ui2); border-radius: 8px; padding: 5px 10px; cursor: pointer; font-size: 13px; }
.mv-tog i { width: 26px; height: 15px; border-radius: 8px; background: var(--ui3); position: relative; flex: none; }
.mv-tog i::after { content: ""; position: absolute; top: 2px; left: 2px; width: 11px; height: 11px; border-radius: 50%; background: var(--tx2); transition: left .15s; }
.mv-tog.on { color: var(--hi); }
.mv-tog.on i { background: var(--acc); }
.mv-tog.on i::after { left: 13px; background: var(--sx-paper); }
.mv-cand.off .mv-crow { opacity: .5; }
.mv-crow, .mv-crow2 { display: flex; align-items: center; gap: 10px; cursor: pointer; }
.mv-crow2 { cursor: default; }
.mv-film-actions, .mv-split-start .mv-line { flex-wrap:wrap; }
.mv-film-actions .mv-cmain { flex:1 1 150px; }
.mv-split-start .mv-line { margin:6px 0; }
.mv-split-start { border-left:3px solid var(--hi); }
.mv-box { width: 20px; height: 20px; flex: none; border-radius: 6px; background: var(--bg2); border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2);
  display: inline-flex; align-items: center; justify-content: center; color: var(--acc); cursor: pointer; padding: 0; }
.mv-box .mv-ic { width: 13px; height: 13px; stroke-width: 2.2; }
.mv-cov { width: 40px; height: 56px; flex: none; border-radius: 6px; background: var(--bg2); display: flex; align-items: center; justify-content: center; color: var(--tx3); overflow: hidden; }
.mv-cov img { width: 100%; height: 100%; object-fit: cover; }
.mv-cmain { flex: 1; min-width: 0; }
.mv-ctitle { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.mv-ctitle b, .mv-cmain > b { color: var(--hi); font-weight: 600; }
.mv-csub { color: var(--tx2); font-size: 12px; margin-top: 2px; display: flex; align-items: center; flex-wrap: wrap; gap: 2px; }
.mv-tx { width: 22px; height: 22px; flex: none; background: none; border: 0; color: var(--tx2); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
.mv-tx .mv-ic { transition: transform .12s; }
.mv-tx.open .mv-ic { transform: rotate(90deg); color: var(--acc); }
.mv-cbody { margin: 10px 0 2px 30px; padding-top: 8px; border-top: 1px solid var(--ui2); }
.mv-facts { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 3px 12px; font-size: 13px; margin-bottom: 6px; }
.mv-facts > span:nth-child(odd) { color: var(--tx2); }
.mv-sh { color: var(--tx2); font-size: 12px; text-transform: uppercase; letter-spacing: .06em; margin: 10px 0 4px; }
.mv-srow { display: flex; align-items: center; gap: 8px; padding: 3px 0; border-top: 1px solid rgba(255,255,255,.04); font-size: 13px; }
.mv-srow.mv-miss { color: var(--tx2); }
.mv-num { width: 36px; text-align: center; background: var(--bg2); color: var(--hi); border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2); border-radius: 6px; padding: 2px 4px; font: inherit; font-size: 12px; }
span.mv-num { color: var(--tx2); border-color: transparent; background: none; }
.mv-sname { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--tx); cursor: pointer; }
a.mv-sname:hover { color: var(--sx-bl-tx); }
.mv-tc { color: var(--tx2); font-size: 12px; font-variant-numeric: tabular-nums; }
.mv-input { flex: 1; min-width: 200px; background: var(--bg2); color: var(--hi); border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2); border-radius: 8px; padding: 4px 8px; font: inherit; font-size: 13px; }
.mv-apply { position: sticky; bottom: 12px; bottom: calc(12px + var(--mv-navb, 0px)); display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 12px; margin-top: 10px; flex-wrap: wrap;
  background: linear-gradient(180deg, var(--sx-raise) 0, var(--sx-ui) 64px); border: 1px solid var(--sx-line); border-top-color: var(--sx-edge); box-shadow: 0 20px 50px -12px rgba(0,0,0,calc(.75*var(--sx-k))); }
.mv-hrow { display: flex; align-items: center; gap: 12px; }
.mv-done { opacity: .6; }
.mv-entry { display: inline-flex; align-items: center; gap: 6px; margin-left: 6px; }
.mv-entry .mv-ic, .mv-chbtn .mv-ic { width: 15px; height: 15px; }
/* inline in Stash's own movie page (THEME: no dark slab over Stash's page):
   no surface of its own, the accent from Flexoki's when it is there */
.mv-strip { --acc: var(--fx-acc, var(--bl)); margin: 0 0 12px; padding: 6px 0 10px; background: none; border: 0; border-bottom: 1px solid rgba(255,255,255,.08);
  color: inherit; font-size: 13px; }
.mv-sline { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.mv-sline b { color: inherit; font-weight: 700; }
.mv-strip .mv-muted { color: inherit; opacity: .7; }
.mv-bar { display: flex; gap: 3px; margin: 8px 0 4px; }
.mv-bar i { height: 7px; border-radius: 6px; background: rgba(255,255,255,.14); }
.mv-bar i.on { background: var(--acc); box-shadow: inset 0 1px 0 rgba(255,255,255,.2); }
#mv-queue { position: fixed; left: 16px; bottom: 16px; z-index: 1040; display: flex; align-items: center; gap: 10px; padding: 8px 12px; color: var(--tx); font-size: 13px; }
#mv-queue b { color: var(--hi); }
#mv-queue > .mv-ic { color: var(--bl); }
#mv-chap { display: flex; flex-direction: column; padding: 10px 12px; color: var(--tx); font-size: 13px; --acc: var(--gr); }
#mv-chap.mv-docked { position: relative; margin: 6px 0 12px; max-height: 46vh; }
.mv-chbtn.mv-flagfloat { position: fixed; right: 16px; bottom: 16px; z-index: 1040; }
#mv-chap.mv-float { position: fixed; right: 16px; top: 64px; z-index: 1040; width: min(460px, calc(100vw - 32px)); max-height: 60vh;
  box-shadow: 0 20px 50px -12px rgba(0,0,0,calc(.75*var(--sx-k))); }
#mv-pins { position: absolute; inset: 0; pointer-events: none; z-index: 2; }
.mv-pin { position: absolute; top: -5px; bottom: -5px; width: 3px; margin-left: -1px; border-radius: 6px; background: var(--sx-gr);
  box-shadow: 0 0 0 1px rgba(0,0,0,calc(.6*var(--sx-k))); pointer-events: auto; cursor: pointer; }
.mv-pin::before { content: ""; position: absolute; top: -4px; left: -2px; width: 7px; height: 7px; border-radius: 50%; background: inherit; box-shadow: 0 0 0 1px rgba(0,0,0,calc(.6*var(--sx-k))); }
.mv-pin:hover { background: var(--sx-gr-tx); }
.mv-pin.saving { opacity: .55; }
.mv-pin.guess { background: var(--sx-ye); opacity: .85; }
.mv-crow3.mv-ghost { opacity: .9; }
.mv-gname { flex: 1; min-width: 0; color: var(--sx-ye-tx); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mv-chcard .mv-cbar { margin: 8px 0 4px; }
#mv-chap[data-fold="1"] { padding-top: 7px; padding-bottom: 7px; }
#mv-chap[data-fold="1"] .mv-chh { margin: 0; }
.mv-chlast { color: var(--tx1b); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.mv-tbtn { background: var(--bg2); color: var(--hi); border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2); border-radius: 6px; padding: 2px 7px; cursor: pointer;
  font: inherit; font-size: 13px; font-variant-numeric: tabular-nums; min-width: 62px; }
.mv-tbtn:hover { border-color: var(--gr); }
.mv-crow3.saving { opacity: .7; }
.mv-crow3.mv-new { background: color-mix(in srgb, var(--gr) 22%, transparent); border-radius: 6px; transition: background .6s; }
.mv-chh { display: flex; align-items: center; gap: 8px; }
.mv-chh b { color: var(--hi); }
.mv-chh > .mv-ic { color: var(--gr); }
.mv-chh .mv-muted { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.mv-cbar { position: relative; height: 10px; margin: 8px 0; background: var(--bg2); border-radius: 6px; box-shadow: inset 0 1px 2px rgba(0,0,0,calc(.6*var(--sx-k))); }
.mv-cbar i { position: absolute; top: -2px; bottom: -2px; width: 2px; background: var(--or); }
.mv-clist { overflow-y: auto; scrollbar-color: var(--sx-ui3) transparent; }
.mv-crow3 { display: flex; align-items: center; gap: 5px; padding: 3px 0; }
.mv-time { width: 76px; }
.mv-time, .mv-ctitle2 { background: var(--bg2); color: var(--hi); border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2); border-radius: 6px; padding: 2px 6px; font: inherit; font-size: 13px; }
.mv-ctitle2 { flex: 1; min-width: 0; }
.mv-chf { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
/* phones (Bootstrap's sm): the slab edge to edge with 12px sides; the tabs
   one row that scrolls sideways (audit 2026-11-10: the suite's one phone tab bar) */
@media (max-width: 575.98px) { .mv { margin: 0 0 24px; padding: 14px 12px; border-radius: 0; border-left: 0; border-right: 0; } .mv-cbody { margin-left: 0; }
  .mv-tabs { margin-left: 0; width: 100%; display: flex; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; } .mv-tabs::-webkit-scrollbar { display: none; }
  .mv-tab { flex: 0 0 auto; padding: 7px 10px; }

  .mv-more2 { display: none; } .mv-cov { width: 34px; height: 48px; } .mv-read { width: 100%; } .mv-sbtns .mv-muted { width: 100%; order: 3; } }
/* 1.3.0: Find's step card (Galleries Toolkit's flow, Scenes Toolkit 0.5.0) */
.mv .mv-head{gap:12px;margin-bottom:16px}
.mv .mv-tabs{margin:0;width:100%;background:none;box-shadow:none;border:0;border-bottom:1px solid var(--ui3);border-radius:0;padding:0;gap:4px;overflow-x:auto;flex-wrap:nowrap}
.mv .mv-tab{padding:10px 13px;border:0;border-radius:0;flex:none;border-bottom:3px solid transparent}
.mv .mv-tab.on{border-color:var(--bl);color:var(--hi);background:var(--ui);box-shadow:none}
.mv .mv-card{box-shadow:none;border:1px solid var(--ui2);border-radius:10px}
.mv .mv-grp{margin:0;border-radius:0;border-width:0 0 1px}
.mv .mv-switch{margin:0 0 14px;flex-wrap:wrap}
.mv .mv-switch .mv-setup{flex-basis:100%}
.mv .mv-scan{padding-bottom:12px;border-bottom:1px solid var(--ui3)}
.mv .mv-start{padding:32px 12px;text-align:center}
.mv .mv-start p{max-width:510px;margin:10px auto 16px;color:var(--tx1b)}
.mv .mv-films fieldset{margin:0}
.mv .mv-films [hidden]{display:none!important}
.mv .mv-batch{background:var(--bg2);border-radius:8px;padding:10px}
.mv .mv-batch input{flex:1}
.mv .mv-film-row .mv-line{justify-content:flex-end}
.mv .mv-evidence{display:inline-block;margin-top:3px;color:var(--tx1b);background:var(--bg2);border-radius:5px;padding:2px 6px}
.mv .mv-evidence:is([data-stage=prepared],[data-stage=done]){color:var(--gr)}
.mv .mv-evidence:is([data-stage=review],[data-stage=running]){color:var(--cy)}
.mv [data-a=audit-query]{width:100%;margin-top:10px}
.mv .mv-films input::placeholder{color:var(--tx2)}
.mv .mv-scan .mv-grow{font-size:15px}
.mv .mv-scan .mv-muted{font-size:13px}
.mv .mv-film-row .mv-line{min-width:315px}
@media(max-width:850px){.mv .mv-film-row .mv-line{min-width:0}}
.mv select[data-nav-place],.mv select[data-mi]{background:var(--ui);color:var(--hi);padding:7px;border-radius:6px;border:1px solid var(--ui3)}
.mv .mv-films label{margin:0}
.mv .mv-switch button,.mv .mv-film-row button{white-space:normal}
.mv .mv-film-row>div{min-width:0}
@media(max-width:850px){.mv .mv-film-row{grid-template-columns:20px minmax(0,1fr) auto}.mv .mv-film-row .mv-line{grid-column:2/-1;justify-content:flex-start}.mv .mv-read{width:auto}.mv .mv-films .mv-line{gap:6px}.mv .mv-tab{padding:8px}}
.mv-flow { padding: 14px 16px; margin: 4px 0 12px; border-top-color: color-mix(in srgb, var(--bl) 55%, var(--sx-edge)); }
.mv-steps { display: flex; gap: 6px; margin-bottom: 10px; flex-wrap: wrap; }
.mv-step { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--tx2); padding: 2px 10px 2px 3px; border-radius: 8px; background: var(--bg2);
  border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2); }
.mv-step b { width: 18px; height: 18px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; background: var(--ui2); color: var(--tx1b, var(--sx-tx1b)); font-size: 12px; }
.mv-step.on { color: var(--hi); background: var(--sx-ui2); background: color-mix(in srgb, var(--bl) 22%, var(--sx-ui2)); border-color: color-mix(in srgb, var(--bl) 50%, transparent); }
.mv-step.on b { background: var(--bl); color: var(--sx-on); }
.mv-step.past { color: var(--sx-tx1b); } .mv-step.past b { background: color-mix(in srgb, var(--gr) 40%, var(--ui2)); color: var(--hi); }
button.mv-step { font: inherit; font-size: 12px; cursor: pointer; } button.mv-step:not(.on):not(:disabled):hover { color: var(--hi); } button.mv-step:disabled { cursor: default; opacity: .55; } button.mv-step:focus-visible { outline: 2px solid var(--bl); outline-offset: 2px; }
.mv-flowt { color: var(--hi); font-size: 18px; font-weight: 700; margin: 2px 0 8px; display: flex; align-items: center; gap: 8px; }
.mv-flow .mv-intro b { color: var(--hi); }
.mv-flow .mv-run { margin: 6px 0 10px; box-shadow: none; }
.mv-frows { display: flex; flex-direction: column; gap: 6px; margin: 4px 0 6px; }
.mv-frow { display: flex; align-items: center; gap: 14px; padding: 10px 12px; border-radius: 10px; background: var(--bg2); border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2); }
.mv-frow .mv-cmain { display: flex; flex-direction: column; gap: 2px; }
.mv-frow b { font-size: 16px; color: var(--hi); } .mv-frow b.mv-c-gr { color: var(--sx-gr-tx); } .mv-frow b.mv-c-ye { color: var(--sx-ye-tx); }
.mv-frow.mv-fold { cursor: pointer; } .mv-frow.mv-fold:hover, .mv-frow.mv-fold:focus-visible { background: var(--bg3, var(--bg2)); outline: 1px solid var(--ui2); }
.mv-frow.mv-fold:focus-visible { outline: 2px solid var(--sx-bl); outline-offset: 2px; }
.mv-frow.mv-fold .mv-cmain { min-width: 0; } .mv-frow.mv-fold .mv-muted { overflow-wrap: anywhere; }
.mv-frow.mv-fsub { padding: 6px 12px; } .mv-frow.mv-fsub b { font-size: 13px; font-weight: 600; color: var(--tx); }
.mv-frow .mv-btn, .mv-frow .mv-link { flex: none; }
.mv-bgline { display: flex; align-items: flex-start; gap: 6px; margin: 10px 0 0; padding-top: 8px; border-top: 1px solid var(--ui2); }
.mv-bgline b { color: var(--sx-tx1b); font-weight: 600; }
.mv-bgline .mv-ic { width: 13px; height: 13px; flex: none; margin-top: 2px; }
.mv-listh { margin-top: 18px; }
.mv-btn.mv-big { padding: 8px 14px; font-size: 14px; }
.mv-rcs { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0 2px; }
.mv-rc { font-size: 12px; color: var(--sx-tx1b); background: var(--bg2); border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2); border-radius: 6px; padding: 2px 8px; }
.mv-rc b { color: inherit; font-variant-numeric: tabular-nums; }
.mv-c-gr { color: var(--sx-gr-tx); } .mv-c-re { color: var(--sx-re-tx); } .mv-c-ye { color: var(--sx-ye-tx); } .mv-c-bl { color: var(--sx-bl-tx); }
.mv-spin { width: 13px; height: 13px; flex: none; display: inline-block; border-radius: 50%; border: 2px solid color-mix(in srgb, var(--cy) 30%, transparent);
  border-top-color: var(--cy); animation: mv-spin .8s linear infinite; vertical-align: -2px; }
@keyframes mv-spin { to { transform: rotate(360deg); } }
/* the ready sheet's list */
.mv-sheet.mv-wide { width: min(780px, calc(100vw - 24px)); }
.mv-fbl { display: flex; flex-direction: column; gap: 3px; max-height: 46vh; overflow-y: auto; margin: 8px 0 6px; scrollbar-color: var(--sx-ui3) transparent; }
.mv-fbr { display: flex; align-items: center; gap: 8px; padding: 5px 7px; border-radius: 8px; background: var(--bg2); }
.mv-fbr.off { opacity: .5; }
.mv-fname { color: var(--hi); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
/* a match to pick is one target, the whole card */
.mv-choice { cursor: pointer; }
.mv-choice:hover { border-color: var(--ui3); background: var(--ui); }
.mv-choice:focus-visible { outline: 2px solid var(--bl); outline-offset: 2px; }
.mv-choice .mv-use { pointer-events: none; }
/* the list's status slot: feedback inside the sticky bar, never over a button */
.mv-stat { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--sx-tx1b); overflow: hidden; }
.mv-stat > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
/* 1.11.1 (mechanical pass 2026-12-15): tinted with its kind and a dot before the words (was a 3px stripe down the left; THEME: no side stripes) */
.mv-stat.mv-s-done, .mv-stat.mv-s-info, .mv-stat.mv-s-error, .mv-stat.mv-s-warn { padding: 3px 10px; border-radius: 8px; background: var(--bg2);
  background: color-mix(in srgb, var(--sk, var(--sx-bl)) 12%, var(--bg2)); border: 1px solid color-mix(in srgb, var(--sk, var(--sx-bl)) 40%, transparent);
  animation: mvStat 8s ease forwards; }
.mv-stat.mv-s-done { --sk: var(--sx-gr); } .mv-stat.mv-s-error { --sk: var(--sx-re); color: var(--sx-re-tx); } .mv-stat.mv-s-warn { --sk: var(--sx-ye); }
.mv-stat .mv-link { flex: none; font-size: 13px; padding: 0; }
.mv-stat:is(.mv-s-done, .mv-s-info, .mv-s-error, .mv-s-warn)::before { content: ""; flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--sk, var(--sx-bl)); }
@keyframes mvStat { 0%, 85% { opacity: 1; } 100% { opacity: .55; } }
@media (max-width: 575.98px) {
  .mv-frow { flex-direction: column; align-items: stretch; gap: 8px; } .mv-frow .mv-btn { justify-content: center; }
  .mv-apply .mv-stat { order: -1; flex: 1 1 100%; } .mv-apply .mv-stat:empty { display: none; } }
/* 1.9.1 (design audit 2026-11-25) */
/* muted text on raised surfaces at 4.5:1 (--mv-tx2r, THEME's extra); the suite's tx2 itself unchanged */
/* (the three roots below declare --mv-tx2r themselves, as var(--sx-tx2) under see-through panels: only --tx2 there, or the two would loop) */
:is(.mv-card, .mv-sheet, .mv-apply) { --tx2: var(--mv-tx2r); --sx-tx2: var(--mv-tx2r); }
:is(#mv-chap, #mv-queue, #mv-dotmenu) { --tx2: var(--mv-tx2r); }
/* a placeholder is the only hint some boxes have: tx2, not the browser's grey (3.9:1 on the well) */
.mv-input::placeholder, .mv-time::placeholder, .mv-ctitle2::placeholder, .mv-num::placeholder { color: var(--tx2); opacity: 1; }
/* one visible focus ring on everything of ours (the browser's was a thin 1px line) */
/* :where keeps it light (0,1,0), so a control's own ring wins */
:where(.mv, #mv-chap, #mv-queue, #mv-dotmenu, .mv-strip) :where(button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])):focus-visible {
  outline: 2px solid var(--sx-bl); outline-offset: 2px; }
/* 24px hit areas without changing the look: an invisible ring around small controls */
.mv-x, .mv-box, .mv-tx, .mv-link, .mv-tbtn { position: relative; }
.mv-x::before, .mv-box::before, .mv-tx::before, .mv-link::before { content: ""; position: absolute; inset: -3px; }
.mv-tbtn::before, button.mv-step::before { content: ""; position: absolute; inset: -2px 0; }
button.mv-step { position: relative; }
.mv-det summary, a.mv-sname { padding: 2px 0; margin: -2px 0; }
input.mv-num { min-height: 24px; }
/* phones: the tab row fades on the side that has more; a run's end card keeps its icon, title and close on one row
   (they wrapped onto three, the close button alone on a line) */
@media (max-width: 575.98px) {
  .mv-runend > .mv-ch:not(:has(> .mv-muted)) { flex-wrap: nowrap; align-items: flex-start; } .mv-runend > .mv-ch > b { min-width: 0; }
  .mv-tabs[data-fade="r"] { -webkit-mask-image: linear-gradient(90deg, black calc(100% - 28px), transparent); mask-image: linear-gradient(90deg, black calc(100% - 28px), transparent); }
  .mv-tabs[data-fade="l"] { -webkit-mask-image: linear-gradient(90deg, transparent, black 28px); mask-image: linear-gradient(90deg, transparent, black 28px); }
  .mv-tabs[data-fade="lr"] { -webkit-mask-image: linear-gradient(90deg, transparent, black 28px, black calc(100% - 28px), transparent);
    mask-image: linear-gradient(90deg, transparent, black 28px, black calc(100% - 28px), transparent); } }
`;
    document.head.appendChild(s);
  }
})();
