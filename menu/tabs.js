/* The look of the site menu: a button at the top left of the page that opens a list of sites. It holds no list of sites: the list is a note (cookie)
   that is saved after sign-in, and without it nothing is drawn.
   The note reads  id:Name:icon:other addresses:colour|id:Name:icon...
     other addresses  optional, comma separated, for pages that share a button
     colour           optional, if the top of the page isn't its background colour */
(() => {
  const ICONS = {
    film: '<rect width="28" height="28" rx="7" fill="#f5a9b8"/><rect x="4.8" y="7" width="18.4" height="14" rx="4" fill="#14161d"/><path d="M11.8 10.7v6.6l5.7-3.3z" fill="#5bcefa"/>',
    chart: '<rect width="28" height="28" rx="7" fill="#0a0c11"/><path d="M5 20.5l5.5-5 4 3L21 9.5" fill="none" stroke="#5bcefa" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="21.5" cy="8.7" r="3" fill="#f5a9b8"/>',
    camera: '<rect width="28" height="28" rx="7" fill="#f1edea"/><g fill="none" stroke="#0a090b" stroke-width="1.9" stroke-linejoin="round"><circle cx="14" cy="14" r="9"/><path d="M11.4 9.5h10.3M16.6 9.5l5.2 9M19.2 14l-5.2 9M16.6 18.5H6.3M11.4 18.5l-5.2-9M8.8 14L14 5"/></g>',
    chain: '<rect width="28" height="28" rx="7" fill="#ac66cc"/><g fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"><path d="M12.2 15.8a4.2 4.2 0 0 0 6 0l3-3a4.2 4.2 0 0 0-6-6l-1.2 1.2"/><path d="M15.8 12.2a4.2 4.2 0 0 0-6 0l-3 3a4.2 4.2 0 0 0 6 6l1.2-1.2"/></g>',
    weights: '<rect width="28" height="28" rx="7" fill="#c2553a"/><g fill="#fff"><rect x="8" y="12.6" width="12" height="2.8"/><rect x="6.6" y="7.5" width="4" height="13" rx="1.6"/><rect x="17.4" y="7.5" width="4" height="13" rx="1.6"/><rect x="3.6" y="10" width="2.6" height="8" rx="1.3"/><rect x="21.8" y="10" width="2.6" height="8" rx="1.3"/></g>',
    sparkle: '<rect width="28" height="28" rx="7" fill="#f5a9b8"/><path d="M12.5 5.5c.9 5.2 2.8 7.1 8 8-5.2.9-7.1 2.8-8 8-.9-5.2-2.8-7.1-8-8 5.2-.9 7.1-2.8 8-8z" fill="#a8124b"/><path d="M21 17c.4 2.2 1.2 3 3.4 3.4-2.2.4-3 1.2-3.4 3.4-.4-2.2-1.2-3-3.4-3.4 2.2-.4 3-1.2 3.4-3.4z" fill="#a8124b"/>',
    route: '<rect width="28" height="28" rx="7" fill="#fff"/><path d="M7 22.5h9.5a3.8 3.8 0 0 0 0-7.6H11" fill="none" stroke="#2fa9dc" stroke-width="3" stroke-linecap="round"/><path d="M11 4a5 5 0 0 1 5 5c0 3.2-5 7.2-5 7.2S6 12.2 6 9a5 5 0 0 1 5-5z" fill="#b3175a"/><circle cx="11" cy="9" r="1.9" fill="#fff"/>',
    clapper: '<rect width="28" height="28" rx="7" fill="#5bcefa"/><rect x="5" y="12.6" width="18" height="10" rx="2" fill="#14161d"/><path d="M4.6 8.9L21.8 5l.9 3.9-17.2 3.9z" fill="#14161d"/><path d="M8.6 8l2.6 3.2M13.4 6.9l2.6 3.2M18.2 5.8l2.6 3.2" stroke="#fff" stroke-width="1.8"/><path d="M12 15.2v4.8l4.2-2.4z" fill="#f5a9b8"/>',
    badge: '<rect width="28" height="28" rx="7" fill="#ff9468"/><path d="M9 3.5l5 6 5-6" fill="none" stroke="#131215" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><rect x="6.5" y="9.5" width="15" height="14" rx="2.6" fill="#131215"/><circle cx="14" cy="14.4" r="2.4" fill="#f1edea"/><path d="M9.8 20.6a4.2 3.4 0 0 1 8.4 0z" fill="#f1edea"/>',
    podium: '<rect width="28" height="28" rx="7" fill="#7a2ee0"/><path d="M10.5 11h7v12h-7z" fill="#f2c14e"/><path d="M4.5 15.5h6V23h-6zM17.5 17.5h6V23h-6z" fill="#fff"/><path d="M14 3.6l1 2.1 2.3.3-1.7 1.6.4 2.3-2-1.1-2 1.1.4-2.3-1.7-1.6 2.3-.3z" fill="#f2c14e"/>',
    download: '<defs><linearGradient id="s" x2="0" y2="1"><stop offset=".1" stop-color="#5bcefa"/><stop offset=".5" stop-color="#fff"/><stop offset=".9" stop-color="#f5a9b8"/></linearGradient></defs><rect width="28" height="28" rx="7" fill="#6a3f83"/><circle cx="14" cy="14" r="9.5" fill="url(#s)"/><path d="M14 8v9M9.8 13.6L14 17.8l4.2-4.2" fill="none" stroke="#2b1a55" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  };

  const COOKIE = "tabs";
  const read = () => {
    const m = document.cookie.match(new RegExp("(?:^|; )" + COOKIE + "=([^;]*)"));
    try { return m ? decodeURIComponent(m[1]) : ""; } catch { return ""; }
  };
  const parse = (text) => text.split("|").map((part) => {
    const [id, name = "", icon, also = "", top = ""] = part.split(":");
    return { id, name: name.replace(/[&<>"]/g, ""), icon: ICONS[icon] || "", also: also.split(","), top: /^[0-9a-f]{6}$/i.test(top) ? "#" + top : "" };
  }).filter((s) => /^[a-z0-9-]+$/.test(s.id));

  const CSS = `
:host{position:absolute;left:0;top:0;z-index:9;--strip:#312a5e;--label:#e4e0f7;
  font:600 17px/1.2 "Site Tabs",system-ui,sans-serif;-webkit-text-size-adjust:100%}
:host([hidden]){display:none!important}
button{font:inherit;color:inherit;border:0;margin:0;cursor:pointer;-webkit-tap-highlight-color:transparent}
.open{position:absolute;left:0;top:0;width:52px;height:24px;padding:env(safe-area-inset-top) 0 0 env(safe-area-inset-left);box-sizing:content-box;
  display:flex;align-items:center;justify-content:center;gap:5px;background:var(--strip);border-radius:0 0 12px 0;box-shadow:0 0 0 1.5px #fff5;transition:background .16s}
.open::before{content:"";position:absolute;inset:0 -8px -18px 0}
.open i{width:8px;height:8px;border-radius:2.5px;background:#5bcefa}
.open i:nth-child(2){background:#fff}
.open i:nth-child(3){background:#f5a9b8}
dialog{position:fixed;inset:0 auto 0 0;width:min(300px,82vw);height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;
  background:var(--strip);color:var(--label);overflow:hidden}
dialog[open]{display:flex;flex-direction:column;animation:in .22s cubic-bezier(.2,.8,.3,1)}
dialog::backdrop{background:#0b081a99;animation:dim .22s}
@keyframes in{from{transform:translateX(-100%)}}
@keyframes dim{from{opacity:0}}
header{flex:none;display:flex;align-items:center;justify-content:space-between;
  padding:calc(12px + env(safe-area-inset-top)) 12px 8px calc(22px + env(safe-area-inset-left));color:#fff;font-size:20px}
.close{width:44px;height:44px;padding:0;display:grid;place-items:center;background:none;border-radius:12px;color:var(--label)}
.close svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round}
nav{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;
  padding:12px 0 calc(20px + env(safe-area-inset-bottom)) calc(12px + env(safe-area-inset-left))}
a{position:relative;display:flex;align-items:center;gap:14px;min-height:56px;padding:0 14px 0 10px;box-sizing:border-box;
  border-radius:14px 0 0 14px;color:var(--label);text-decoration:none;-webkit-tap-highlight-color:transparent}
a svg{width:36px;height:36px;flex:none;transition:transform .18s cubic-bezier(.3,1.6,.5,1)}
a:active svg{transform:scale(.9)}
:focus-visible{outline:3px solid #fff;outline-offset:-3px}
a[aria-current]{background:var(--page);color:var(--ink)}
a[aria-current]:focus-visible{outline-color:var(--ink)}
a[aria-current]::before,a[aria-current]::after{content:"";position:absolute;right:0;width:12px;height:12px;pointer-events:none}
a[aria-current]::before{bottom:100%;background:radial-gradient(circle at 0 0,#0000 11.5px,var(--page) 12px)}
a[aria-current]::after{top:100%;background:radial-gradient(circle at 0 100%,#0000 11.5px,var(--page) 12px)}
.update{flex:none;margin:0 0 0 calc(12px + env(safe-area-inset-left));padding:6px 14px calc(6px + env(safe-area-inset-bottom)) 10px;
  min-height:calc(56px + env(safe-area-inset-bottom));box-sizing:border-box;display:flex;align-items:center;gap:14px;
  background:none;border-radius:14px 0 0 14px;color:var(--label);text-align:left}
.update[hidden]{display:none}
nav:has(+.update:not([hidden])){padding-bottom:12px}
.update svg{width:36px;height:36px;flex:none;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
.update[aria-busy=true]{cursor:default}
.update[aria-busy=true] svg{animation:turn 1s linear infinite}
@keyframes turn{to{transform:rotate(1turn)}}
.said{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);margin:0}
@media(hover:hover){.open:hover,.close:hover,.update:hover,a:not([aria-current]):hover{background:#4b4285;color:#fff}}
@media print{:host{display:none}}
@media(prefers-reduced-motion:reduce){*,dialog[open],dialog::backdrop,.update[aria-busy=true] svg{transition:none;animation:none}}`;

  /* The shoot planner keeps a copy of this file and allows no inline styles or plain HTML strings, so both go in the strict way.
     Everything in the HTML is written here, apart from names and addresses, which parse() has cleaned. */
  const policy = window.trustedTypes ? trustedTypes.createPolicy("site-menu", { createHTML: (text) => text }) : { createHTML: (text) => text };
  let sheet = null;
  try { sheet = new CSSStyleSheet(); sheet.replaceSync(CSS); } catch { sheet = null; }

  const script = document.currentScript;
  const font = new FontFace("Site Tabs", `url(${new URL("mona-sans.woff2", script.src)})`, { weight: "200 900" });
  document.fonts.add(font);
  font.load().catch(() => {});

  const isDark = (rgb) => {
    const [r, g, b] = rgb.match(/[\d.]+/g).map(Number);
    return r * 0.299 + g * 0.587 + b * 0.114 < 150;
  };

  /* The "Check for updates" row at the bottom of the menu. The check itself is in update.js, loaded when it's needed.
     A site turns the row on by setting window.SITE_UPDATE. If anything here fails, only the row is lost. */
  const LABEL = "Check for updates", FAILED = "Couldn't check. Try again when you're online.";
  const loadUpdate = () => window.SiteUpdate ? Promise.resolve() : new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = new URL("update.js", script.src);
    s.onload = ok;
    s.onerror = () => { s.remove(); fail(new Error("update.js didn't load")); };
    document.head.append(s);
  });

  function addUpdateRow(menu) {
    const row = document.createElement("button"), said = document.createElement("p");
    row.type = "button";
    row.className = "update";
    row.innerHTML = policy.createHTML('<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M21.5 14a7.5 7.5 0 1 1-2.2-5.3L21.5 11M21.5 6v5h-5"/></svg><span></span>');
    said.className = "said";
    said.setAttribute("role", "status");
    const text = row.querySelector("span");
    text.textContent = LABEL;
    let timer = 0, busy = false;
    const say = (words) => { clearTimeout(timer); text.textContent = said.textContent = words; };
    const rest = (ms) => { timer = setTimeout(() => { text.textContent = LABEL; said.textContent = ""; }, ms); };
    const setBusy = (on) => { busy = on; row.setAttribute("aria-busy", on); };
    const run = async (tell, after) => {
      try { await loadUpdate(); return await window.SiteUpdate.check(tell, after); }
      catch (e) { console.error(e); tell(FAILED); return "failed"; }
    };
    row.onclick = async () => {
      if (busy) return;
      setBusy(true);
      say("Checking…");
      const state = await run(say);
      // "Updating…" stays until the page goes, unless something stops it going.
      if (state === "updating") await new Promise((done) => setTimeout(done, 10000));
      setBusy(false);
      rest(4000);
    };
    menu.append(row, said);
    const showRow = () => { row.hidden = !window.SITE_UPDATE; };
    showRow();

    /* After an update's reload: quiet if it worked, and opens the menu to say so if the page is still the old one. */
    const resume = async () => {
      const site = window.SITE_UPDATE;
      // A sign-in page leaves this to the real page that replaces it.
      if (!site || busy || !row.isConnected || (site.page && !window.SHELL_VERSION)) return;
      let left = null;
      try { left = sessionStorage.getItem("site-update"); } catch {}
      if (!left) return;
      let words = "";
      setBusy(true);
      const state = await run((w) => { words = w; }, true);
      setBusy(false);
      if (state !== "late" || !row.isConnected) return;
      showRow();
      if (!menu.open) menu.showModal();
      row.focus({ preventScroll: true });
      say(words);
      rest(4000);
    };
    return { showRow, resume };
  }

  class SiteTabs extends HTMLElement {
    static observedAttributes = ["site", "page"];

    connectedCallback() {
      if (!this.shadowRoot) this.attachShadow({ mode: "open" });
      this.draw();
      this.recolour = () => this.paint();
      // Going back to a page should not find the menu still open.
      this.shut = () => { const menu = this.shadowRoot.querySelector("dialog"); if (menu.open) menu.close(); };
      addEventListener("pagehide", this.shut);
      this.scheme = matchMedia("(prefers-color-scheme: dark)");
      this.scheme.addEventListener("change", this.recolour);
      this.watch = new MutationObserver(this.recolour);
      const look = { attributes: true, attributeFilter: ["class", "data-theme", "style"] };
      this.watch.observe(document.documentElement, { ...look, childList: true });
      if (document.body) this.watch.observe(document.body, look);
      else addEventListener("DOMContentLoaded", () => {
        if (this.isConnected) this.watch.observe(document.body, look);
        this.paint();
      }, { once: true });
    }

    disconnectedCallback() {
      this.scheme.removeEventListener("change", this.recolour);
      this.watch.disconnect();
      removeEventListener("pagehide", this.shut);
    }

    attributeChangedCallback() { if (this.shadowRoot) this.draw(); }

    draw() {
      const here = this.getAttribute("site");
      const sites = parse(read());
      this.hidden = !sites.length;
      // The same list again: leave an open menu, and what it is saying, alone.
      const drawn = here + "|" + read();
      if (this.drawn === drawn) return this.paint();
      this.drawn = drawn;
      this.current = sites.find((s) => s.id === here || s.also.includes(here));
      const strict = sheet && "adoptedStyleSheets" in this.shadowRoot;
      if (strict) this.shadowRoot.adoptedStyleSheets = [sheet];
      this.shadowRoot.innerHTML = policy.createHTML((strict ? "" : `<style>${CSS}</style>`) +
        '<button class="open" type="button" aria-label="Open the site menu" aria-haspopup="dialog"><i></i><i></i><i></i></button>' +
        '<dialog aria-label="My sites"><header>My sites<button class="close" type="button" aria-label="Close the site menu">' +
        '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16"/></svg></button></header><nav aria-label="My sites">' +
        sites.map((s) =>
          `<a href="https://${s.id}.alyxyeen.com/"${s === this.current ? ' aria-current="page"' : ""}>` +
          `<svg viewBox="0 0 28 28" aria-hidden="true">${s.icon}</svg>${s.name}</a>`).join("") + "</nav></dialog>");
      this.paint();
      const menu = this.shadowRoot.querySelector("dialog");
      let update = null;
      try { update = addUpdateRow(menu); } catch (e) { console.error(e); menu.querySelectorAll(".update,.said").forEach((part) => part.remove()); }
      if (update && sites.length) {
        const resume = () => update.resume().catch((e) => console.error(e));
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", resume, { once: true }); else resume();
      }
      this.shadowRoot.querySelector(".open").onclick = () => {
        this.paint();
        if (update) update.showRow();
        menu.showModal();
        const on = menu.querySelector("[aria-current]") || menu.querySelector("a");
        if (on) { on.focus({ preventScroll: true }); on.scrollIntoView({ block: "nearest" }); }
      };
      this.shadowRoot.querySelector(".close").onclick = () => menu.close();
      // A tap on the page beside the menu lands on the dialog itself.
      menu.onclick = (e) => { if (e.target === menu && e.clientX > menu.offsetWidth) menu.close(); };
    }

    /* The current site takes the page's own colour, so the two join up. */
    paint() {
      const clear = (c) => c === "rgba(0, 0, 0, 0)";
      let page = this.getAttribute("page") || (this.current && this.current.top);
      if (!page) {
        page = getComputedStyle(document.body || document.documentElement).backgroundColor;
        if (clear(page)) page = getComputedStyle(document.documentElement).backgroundColor;
        if (clear(page)) page = "#fff";
      }
      this.style.setProperty("--page", page);
      this.style.color = page;
      this.style.setProperty("--ink", isDark(getComputedStyle(this).color) ? "#fff" : "#17131f");
      this.style.color = "";
    }
  }
  // A sign-in page that turns into the real page can load this file twice.
  if (!customElements.get("site-tabs")) customElements.define("site-tabs", SiteTabs);

  /* save(list) keeps the list for as long as a sign-in lasts and draws the button.
     clear() removes it. The list gives no access to anything. */
  const store = (value, age) => {
    document.cookie = `${COOKIE}=${value}; domain=alyxyeen.com; path=/; max-age=${age}; secure; samesite=lax`;
    document.querySelectorAll("site-tabs").forEach((bar) => bar.draw());
  };
  window.SiteTabs = {
    save: (list) => store(encodeURIComponent(list), 604800),
    clear: () => store("", 0),
  };

  /* Placed ahead of <body> at once, so a page's own layout doesn't move it. */
  if (!script.hasAttribute("data-manual") && read() && !document.querySelector("site-tabs")) {
    const bar = document.createElement("site-tabs");
    bar.setAttribute("site", script.dataset.site || location.hostname.split(".")[0]);
    if (document.body) document.body.before(bar); else document.documentElement.append(bar);
  }
})();
