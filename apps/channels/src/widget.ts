import { createHash } from "node:crypto";
import { type WidgetSettings, widgetSettings } from "@wakeel/contracts";

export { type WidgetSettings, widgetSettings };

/**
 * The website chat widget (ADR-114 §7, ADR-123 §2): one self-contained script, no third-party calls,
 * no HTML from the network. Visitor, agent and bot text is only ever set with `textContent`, and
 * every message is `dir="auto"` so Arabic, English and mixed text lay out correctly. Links in text
 * become anchors built node by node; pictures load only from `https` addresses, without a referrer.
 *
 * It reads two message shapes: the Inbox's (`seq`, `author: customer | member | agent`, `text`) and a
 * Chatwoot desk's (`id`, `author: visitor | staff | bot`, `text`, `cards`, `choices`, `images`).
 * A host site may set `window.WakeelkChat = { identity }`: a token its own server signed (ADR-123
 * §3), sent once per page with the session request. The browser never vouches for anyone itself.
 */

export function widgetScript(channelId: string, settings: WidgetSettings): string {
  // JSON in a script: `<` is escaped so a setting can never close the script element.
  const config = JSON.stringify({ id: channelId, ...settings }).replace(/</g, "\\u003c");
  return `(${WIDGET_RUNTIME})(${config});`;
}

/**
 * The widget itself, as the source of one function of its settings. The script a site embeds calls it
 * once; the Studio's preview page (ADR-124 §3) calls it again on every edit with `cfg.preview` set,
 * which opens no session, sends nothing, reads the page address and title from `preview` instead of
 * the frame, and reports which popups would show there.
 */
export const WIDGET_RUNTIME = String.raw`(cfg) => {
  const preview = cfg.preview || null;
  if (!preview) {
    if (window.__wakeelkChat && window.__wakeelkChat[cfg.id]) return;
    (window.__wakeelkChat = window.__wakeelkChat || {})[cfg.id] = true;
  }
  const script = document.currentScript;
  const base = new URL(script ? script.src : location.href).origin;
  const api = base + "/chat/v1/" + cfg.id;
  // ADR-125: embedded, the chat fills an element of the page (data-target on the script, or the
  // shared chat page) and stays open: no launcher, no popups, nothing to close.
  const targetId = (script && script.dataset && script.dataset.target) || cfg.embedTarget || "";
  const mount = targetId ? document.getElementById(targetId) : null;
  const embedded = Boolean(mount);
  const rtl = cfg.lang === "ar";
  const T = rtl
    ? { send: "إرسال", placeholder: "اكتب رسالتك", open: "افتح المحادثة", close: "إغلاق المحادثة", error: "تعذر الإرسال. حاول مرة أخرى.", typing: "يكتب…", staff: "فريق الدعم", file: "ملف", preview: "هذه معاينة، ولا تُرسل الرسائل منها.", restart: "محادثة جديدة" }
    : { send: "Send", placeholder: "Type your message", open: "Open chat", close: "Close chat", error: "Could not send. Try again.", typing: "Typing…", staff: "Support team", file: "File", preview: "This is a preview. Messages are not sent.", restart: "New conversation" };
  const store = "wakeel-chat-" + cfg.id;
  let session = null;
  try { session = JSON.parse(localStorage.getItem(store) || "null"); } catch (e) { session = null; }
  const save = () => { try { localStorage.setItem(store, JSON.stringify(session)); } catch (e) { /* private mode */ } };
  let last = 0, openNow = false, timer = 0, fastUntil = 0, waiting = 0, identityTried = false;
  const shown = new Set();
  // The visitor's own words are shown at once; their echo from the server is then skipped once.
  const echoes = [];
  // ADR-125: two brand colours. The text on each is whichever of ink or white reads better on it,
  // and "C_TEXT" is the main colour deepened toward ink, for words and lines on white.
  const C = cfg.color, A = cfg.accent || cfg.color;
  const lum = (hex) => {
    const ch = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  const INK = "#101517";
  const on = (hex) => ((lum(hex) + 0.05) / (lum(INK) + 0.05) > 1.05 / (lum(hex) + 0.05) ? INK : "#fff");
  const ON_C = on(C), ON_A = on(A);
  const C_TEXT = "color-mix(in srgb," + C + " 62%,var(--wk-ink))";
  const css = [
    ".wk-host{position:fixed;bottom:20px;" + cfg.position + ":20px;z-index:2147483000;font:15px/1.55 system-ui,-apple-system,'Segoe UI',Tahoma,sans-serif;color:var(--wk-ink);-webkit-font-smoothing:antialiased}",
    ".wk-host *{box-sizing:border-box}",
    ".wk-host.embed{position:relative;bottom:auto;" + cfg.position + ":auto;height:100%;width:100%}",
    ".wk-host.embed .wk-panel{width:100%;max-width:none;height:100%;max-height:none;margin:0}",
    ".wk-host.embed .wk-x:last-child,.wk-host.embed .wk-launch,.wk-host.embed .wk-pop{display:none!important}",
    // ADR-125: the panel's own light or dark palette, from Wakeelk's neutrals.
    ".wk-host{--wk-bg:#fff;--wk-ink:" + INK + ";--wk-soft:#f2f3f4;--wk-muted:#5b6166;--wk-faint:#7d8389;--wk-line:#e6e7e9;--wk-head:#fafafa;--wk-hover:rgba(16,21,23,.05);--wk-hover-strong:rgba(16,21,23,.1);--wk-edge:rgba(16,21,23,.07)}",
    ".wk-host.dark{--wk-bg:#17191c;--wk-ink:#eef0f2;--wk-soft:#24272b;--wk-muted:#a3a8ae;--wk-faint:#8a9096;--wk-line:#2e3236;--wk-head:#1c1f22;--wk-hover:rgba(255,255,255,.07);--wk-hover-strong:rgba(255,255,255,.13);--wk-edge:rgba(255,255,255,.08)}",
    ".wk-panel{display:none;width:384px;max-width:calc(100vw - 32px);height:610px;max-height:calc(100vh - 112px);background:var(--wk-bg);border:1px solid var(--wk-edge);border-radius:24px;flex-direction:column;overflow:hidden;margin-bottom:16px;box-shadow:0 2px 6px rgba(16,21,23,.05),0 24px 60px -16px rgba(16,21,23,.25);transform-origin:bottom " + cfg.position + "}",
    // ADR-125, revised 2026-12-19: flat and calm. One line of header on the panel colour, no washes.
    ".wk-head{position:relative;display:flex;align-items:center;gap:10px;padding:12px 12px 12px 16px;padding-inline:16px 10px;color:var(--wk-ink);background:var(--wk-bg);border-bottom:1px solid var(--wk-line)}",
    ".wk-hello{display:flex;flex-direction:column;align-items:center;text-align:center;gap:6px;padding:18px 12px 12px}.wk-hello .wk-av,.wk-hello img{width:64px;height:64px;font-size:28px;box-shadow:none}.wk-hello b{font-size:17px;font-weight:650;margin-top:6px}.wk-hello span{font-size:13px;color:var(--wk-muted)}",
    ".wk-head img,.wk-av{width:32px;height:32px;border-radius:50%;object-fit:cover;flex:none;background:" + C + ";color:" + ON_C + ";display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px}",
    ".wk-who-box{position:relative;flex:none;display:flex}",
    ".wk-dot{position:absolute;bottom:-1px;inset-inline-end:-1px;width:10px;height:10px;border-radius:50%;background:#22c55e;box-shadow:0 0 0 2px var(--wk-bg)}",
    ".wk-head b{display:block;font-size:15px;font-weight:650;line-height:1.3}.wk-head span.wk-sub{display:none}",
    ".wk-tools{margin-inline-start:auto;display:flex;gap:2px}",
    ".wk-x{background:transparent;border:0;color:var(--wk-ink);cursor:pointer;width:34px;height:34px;border-radius:50%;display:flex;align-items:center;justify-content:center;flex:none;transition:background .15s}",
    ".wk-x:hover{background:var(--wk-hover-strong)}",
    ".wk-x:focus-visible,.wk-send:focus-visible,.wk-launch:focus-visible,.wk-pill:focus-visible{outline:2px solid " + C_TEXT + ";outline-offset:2px}",
    ".wk-list{flex:1;overflow:auto;padding:18px 16px 12px;display:flex;flex-direction:column;gap:8px;background:var(--wk-bg)}",
    ".wk-list>*{flex:none}",
    ".wk-b{max-width:82%;padding:10px 14px;border-radius:20px;border-end-start-radius:6px;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--wk-soft);color:var(--wk-ink);align-self:flex-start}",
    ".wk-b.me{align-self:flex-end;border-radius:20px;border-end-end-radius:6px;background:" + C + ";color:" + ON_C + "}",
    ".wk-b a{color:inherit;text-decoration:underline;text-underline-offset:2px}",
    ".wk-who{font-size:12px;color:var(--wk-muted);align-self:flex-start;margin:6px 6px -4px}",
    ".wk-cards{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;align-self:stretch;padding:2px 2px 6px;scrollbar-width:thin}",
    ".wk-card{flex:0 0 240px;scroll-snap-align:start;background:var(--wk-bg);border:1px solid var(--wk-line);border-radius:18px;overflow:hidden;display:flex;flex-direction:column}",
    ".wk-cards.one .wk-card{flex-basis:84%}",
    ".wk-card img{width:100%;aspect-ratio:16/9;object-fit:cover;display:block;background:var(--wk-soft)}",
    ".wk-card .wk-ct{padding:12px 14px 8px}.wk-card .wk-ct b{display:block;font-size:14px;font-weight:650}.wk-card .wk-ct span{display:block;font-size:13px;color:var(--wk-muted);margin-top:2px}",
    ".wk-card a,.wk-card button{display:block;padding:11px 14px;font:inherit;font-size:14px;font-weight:600;color:" + C_TEXT + ";text-decoration:none;border:0;border-top:1px solid var(--wk-line);background:transparent;text-align:start;cursor:pointer;width:100%}",
    ".wk-card a:hover,.wk-card button:hover{background:color-mix(in srgb," + C + " 8%,var(--wk-bg))}",
    ".wk-pills{display:flex;flex-wrap:wrap;gap:6px;align-self:flex-start;max-width:94%}",
    ".wk-pill{padding:8px 14px;border-radius:999px;border:1px solid var(--wk-line);color:var(--wk-ink);background:var(--wk-bg);font:inherit;font-size:14px;font-weight:500;cursor:pointer;transition:background .15s,border-color .15s,color .15s}",
    ".wk-pill:hover{border-color:" + C + ";background:color-mix(in srgb," + C + " 12%,var(--wk-bg));color:" + C_TEXT + "}",
    ".wk-img{max-width:82%;border-radius:18px;align-self:flex-start}",
    ".wk-typing{align-self:flex-start;display:flex;gap:4px;padding:14px 16px;border-radius:20px;border-end-start-radius:6px;background:var(--wk-soft)}",
    ".wk-typing i{width:7px;height:7px;border-radius:50%;background:var(--wk-faint);display:block}",
    ".wk-form{display:flex;align-items:center;margin:0;padding:12px 14px 14px;background:var(--wk-bg)}",
    ".wk-field{flex:1;display:flex;align-items:center;gap:6px;min-width:0;padding:5px;padding-inline-start:18px;border:1px solid transparent;border-radius:999px;background:var(--wk-soft);transition:border-color .15s,background .15s,box-shadow .15s}",
    ".wk-field:focus-within{background:var(--wk-bg);border-color:" + C + ";box-shadow:0 0 0 4px color-mix(in srgb," + C + " 18%,transparent)}",
    ".wk-in{flex:1;padding:8px 0;border:0;outline:0;font:inherit;min-width:0;background:transparent;color:var(--wk-ink)}",
    ".wk-in::placeholder{color:var(--wk-faint)}",
    ".wk-send{width:38px;height:38px;flex:none;border:0;border-radius:50%;background:" + A + ";color:" + ON_A + ";cursor:pointer;display:flex;align-items:center;justify-content:center;transition:transform .2s cubic-bezier(.3,1.4,.5,1),opacity .15s}",
    ".wk-send:hover{transform:scale(1.07)}.wk-send:disabled{opacity:.35;cursor:default;transform:none}",
    "[dir=rtl] .wk-send svg{transform:scaleX(-1)}",
    // The launcher: the main colour with one soft light pooled in its upper corner, like a drop.
    ".wk-launch{position:relative;width:60px;height:60px;border:0;border-radius:50%;background:" + C + ";color:" + ON_C + ";cursor:pointer;padding:0;overflow:hidden;box-shadow:0 4px 14px rgba(16,21,23,.18);display:flex;align-items:center;justify-content:center;margin-" + cfg.position + ":0;margin-" + (cfg.position === "left" ? "right" : "left") + ":auto;transition:transform .2s ease}",
    ".wk-launch:hover{transform:scale(1.05)}",
    ".wk-launch img{width:100%;height:100%;object-fit:cover}",
    ".wk-pop{display:none;position:relative;width:310px;max-width:calc(100vw - 32px);background:var(--wk-bg);border:1px solid var(--wk-edge);border-radius:20px;padding:14px 16px;margin-bottom:14px;box-shadow:0 2px 6px rgba(16,21,23,.05),0 16px 40px -12px rgba(16,21,23,.22);cursor:pointer}",
    ".wk-pop.on{display:flex;gap:12px;align-items:flex-start}",
    ".wk-pop img,.wk-pop .wk-av{width:36px;height:36px;font-size:15px;box-shadow:none}",
    ".wk-pop .wk-pt{white-space:pre-wrap;font-size:14px;line-height:1.6;padding-inline-end:18px}",
    ".wk-pop .wk-pa{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}",
    ".wk-pop .wk-pa button,.wk-pop .wk-pa a{padding:7px 13px;border-radius:999px;font:inherit;font-size:13px;font-weight:600;cursor:pointer;text-decoration:none;border:1px solid var(--wk-line);background:var(--wk-bg);color:var(--wk-ink)}",
    ".wk-pop .wk-pa button:hover,.wk-pop .wk-pa a:hover{border-color:" + C + "}",
    ".wk-pop .wk-pa .go{background:" + A + ";border-color:" + A + ";color:" + ON_A + "}",
    ".wk-pop .wk-px{position:absolute;top:8px;inset-inline-end:8px;width:24px;height:24px;border:0;border-radius:50%;background:transparent;color:var(--wk-muted);cursor:pointer;font-size:16px;line-height:1}",
    ".wk-pop .wk-px:hover{background:var(--wk-soft)}",
    "@media (prefers-reduced-motion:no-preference){.wk-panel.on{animation:wkOpen .32s cubic-bezier(.2,1.1,.3,1) both}.wk-pop.on{animation:wkIn .3s cubic-bezier(.2,1.1,.3,1) both}.wk-typing i{animation:wkDot 1.2s infinite ease-in-out}.wk-typing i:nth-child(2){animation-delay:.15s}.wk-typing i:nth-child(3){animation-delay:.3s}}",
    "@keyframes wkIn{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:none}}",
    "@keyframes wkOpen{from{opacity:0;transform:translateY(12px) scale(.94);border-radius:32px}to{opacity:1;transform:none;border-radius:24px}}",
    "@keyframes wkDot{0%,80%,100%{opacity:.35;transform:translateY(0)}40%{opacity:1;transform:translateY(-3px)}}",
  ].join("");
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
  const style = el("style"); style.textContent = css; document.head.append(style);
  const host = el("div", "wk-host" + (cfg.theme === "dark" ? " dark" : "") + (embedded ? " embed" : "")); host.dir = rtl ? "rtl" : "ltr";
  const panel = el("div", "wk-panel"); panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", cfg.title);
  // A picture that fails to load is removed, so a broken image icon never shows.
  const picture = (url, cls, onFail) => {
    const i = el("img", cls); i.alt = ""; i.loading = "lazy"; i.referrerPolicy = "no-referrer";
    i.addEventListener("error", () => { if (onFail) onFail(i); else i.remove(); });
    i.src = url; return i;
  };
  const initial = () => el("span", "wk-av", Array.from(cfg.title.trim())[0] || "");
  const avatar = () => (cfg.avatarUrl ? picture(cfg.avatarUrl, "", (i) => i.replaceWith(initial())) : initial());
  // Line icons drawn as SVG nodes (no HTML is parsed): 24-unit paths, stroked in the current colour.
  const icon = (d, size) => {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg"); svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("width", String(size)); svg.setAttribute("height", String(size));
    svg.setAttribute("aria-hidden", "true"); svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor"); svg.setAttribute("stroke-width", "2.2"); svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round");
    const p = document.createElementNS(ns, "path"); p.setAttribute("d", d); svg.append(p); return svg;
  };
  const ICON_SEND = "M5 12h13M13 6l6 6-6 6";
  const ICON_DOWN = "M6 9l6 6 6-6";
  const ICON_NEW = "M3 12a9 9 0 1 0 3-6.7M3 4v5h5";
  const head = el("div", "wk-head");
  const face = el("div", "wk-who-box"); face.append(avatar(), el("span", "wk-dot"));
  const names = el("div"); names.append(el("b", "", cfg.title)); if (cfg.subtitle) names.append(el("span", "wk-sub", cfg.subtitle));
  const tools = el("div", "wk-tools");
  const newBtn = el("button", "wk-x"); newBtn.type = "button"; newBtn.setAttribute("aria-label", T.restart); newBtn.title = T.restart; newBtn.append(icon(ICON_NEW, 17));
  const closeBtn = el("button", "wk-x"); closeBtn.type = "button"; closeBtn.setAttribute("aria-label", T.close); closeBtn.append(icon(ICON_DOWN, 18));
  tools.append(newBtn, closeBtn);
  head.append(face, names, tools);
  // The first view: the picture large, the name and the subtitle, above the greeting.
  const hello = () => {
    const h = el("div", "wk-hello"); h.append(avatar(), el("b", "", cfg.title));
    if (cfg.subtitle) h.append(el("span", "", cfg.subtitle));
    return h;
  };
  const list = el("div", "wk-list"); list.setAttribute("aria-live", "polite");
  const form = el("form", "wk-form");
  const input = el("input", "wk-in"); input.type = "text"; input.maxLength = 4000; input.placeholder = T.placeholder; input.dir = "auto";
  input.setAttribute("aria-label", T.placeholder);
  const send = el("button", "wk-send"); send.type = "submit"; send.setAttribute("aria-label", T.send); send.title = T.send; send.append(icon(ICON_SEND, 18));
  send.disabled = true;
  input.addEventListener("input", () => { send.disabled = !input.value.trim(); });
  const field = el("div", "wk-field"); field.append(input, send);
  form.append(field); panel.append(head, list, form);
  const launcher = el("button", "wk-launch"); launcher.type = "button"; launcher.setAttribute("aria-label", T.open);
  const chatIcon = () => {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg"); svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("width", "28"); svg.setAttribute("height", "28");
    const p = document.createElementNS(ns, "path"); p.setAttribute("fill", "currentColor");
    p.setAttribute("d", "M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z");
    svg.append(p); return svg;
  };
  launcher.append(cfg.avatarUrl ? picture(cfg.avatarUrl, "", (i) => i.replaceWith(chatIcon())) : chatIcon());
  const pop = el("div", "wk-pop"); pop.setAttribute("role", "status");
  host.append(pop, panel, launcher); (mount || document.body).append(host);
  const scroll = () => { list.scrollTop = list.scrollHeight; };
  // Text with its https links as anchors, built node by node: no HTML is ever parsed.
  const linkify = (node, text) => {
    const re = /https?:\/\/[^\s<>"]+[^\s<>".,،؛:!?)\]]/g;
    let at = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > at) node.append(document.createTextNode(text.slice(at, m.index)));
      const a = el("a", "", m[0]); a.href = m[0]; a.target = "_blank"; a.rel = "noopener noreferrer"; a.dir = "ltr";
      node.append(a); at = m.index + m[0].length;
    }
    if (at < text.length) node.append(document.createTextNode(text.slice(at)));
  };
  const bubble = (text, mine) => { const b = el("div", "wk-b" + (mine ? " me" : "")); b.dir = "auto"; linkify(b, text); list.append(b); scroll(); return b; };
  const hostLike = (s) => /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(s);
  const typing = el("div", "wk-typing"); typing.setAttribute("role", "status"); typing.setAttribute("aria-label", T.typing);
  typing.append(el("i"), el("i"), el("i"));
  const setTyping = (on) => { if (on) { list.append(typing); scroll(); } else typing.remove(); };
  const pills = (items, onPick) => {
    const wrap = el("div", "wk-pills");
    for (const it of items) {
      const b = el("button", "wk-pill", it.label); b.type = "button"; b.dir = "auto";
      b.addEventListener("click", () => { wrap.remove(); onPick(it); });
      wrap.append(b);
    }
    list.append(wrap); scroll(); return wrap;
  };
  const cards = (items) => {
    const row = el("div", "wk-cards" + (items.length === 1 ? " one" : ""));
    for (const c of items) {
      const card = el("div", "wk-card");
      if (c.imageUrl && /^https:\/\//.test(c.imageUrl)) card.append(picture(c.imageUrl));
      const ct = el("div", "wk-ct"); const t = el("b", "", c.title); t.dir = "auto"; ct.append(t);
      if (c.subtitle) { const s = el("span", "", c.subtitle); s.dir = "auto"; ct.append(s); }
      card.append(ct);
      for (const l of c.links || []) {
        if (!/^https:\/\//.test(l.url)) continue;
        const a = el("a", "", cfg.cardLinkLabel && hostLike(l.label) ? cfg.cardLinkLabel : l.label);
        a.href = l.url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.dir = "auto"; card.append(a);
      }
      for (const r of c.replies || []) {
        const b = el("button", "", r.label); b.type = "button"; b.dir = "auto";
        b.addEventListener("click", () => submit(r.value, r.label)); card.append(b);
      }
      row.append(card);
    }
    list.append(row); scroll();
  };
  let lastPills = null;
  let starterWrap = null;
  const render = (m) => {
    const key = m.id !== undefined ? "i" + m.id : "s" + m.seq;
    if (shown.has(key)) return; shown.add(key);
    if (starterWrap) { starterWrap.remove(); starterWrap = null; }
    const mine = m.author === "customer" || m.author === "visitor";
    if (mine) { const k = echoes.indexOf(m.text); if (k >= 0) { echoes.splice(k, 1); return; } }
    if (!mine) { waiting = 0; setTyping(false); }
    if (lastPills) { lastPills.remove(); lastPills = null; }
    if (m.author === "staff" || m.author === "member") list.append(el("div", "wk-who", m.staffName || T.staff));
    if (m.text) bubble(m.text, mine);
    for (const url of m.images || []) if (/^https:\/\//.test(url)) list.append(picture(url, "wk-img"));
    for (const f of m.files || []) if (/^https:\/\//.test(f.url)) {
      const b = bubble("", false); const a = el("a", "", f.name || T.file);
      a.href = f.url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.dir = "auto"; b.append(a);
    }
    if (m.cards && m.cards.length) cards(m.cards);
    if (m.choices && m.choices.length) lastPills = pills(m.choices, (it) => submit(it.value, it.label));
  };
  const call = async (path, body) => {
    if (preview) throw new Error("preview");
    const r = await fetch(api + path, { method: body ? "POST" : "GET", headers: Object.assign({ "content-type": "application/json" }, session ? { authorization: "Bearer " + session.token } : {}), body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  };
  const identity = () => { if (preview) return preview.signedIn ? "preview" : ""; const w = window.WakeelkChat; return w && typeof w.identity === "string" ? w.identity : ""; };
  const ensure = async () => {
    const id = identity();
    if (session && (identityTried || !id || session.identified)) return;
    identityTried = true;
    const r = await call("/session", id ? { identity: id } : {});
    session = { token: r.token, visitorId: r.visitorId, identified: !!r.identified }; save();
  };
  const cadence = () => (Date.now() < fastUntil ? 1000 : openNow ? 3000 : 15000);
  const poll = async () => {
    clearTimeout(timer);
    if (preview) return;
    try {
      await ensure();
      const r = await call("/messages?after=" + last);
      for (const m of r.messages) { render(m); last = Math.max(last, m.id !== undefined ? m.id : m.seq); }
    } catch (e) { if (String(e.message) === "401") { session = null; identityTried = false; try { localStorage.removeItem(store); } catch (x) {} } }
    if (waiting && Date.now() - waiting > 60000) { waiting = 0; setTyping(false); }
    timer = setTimeout(poll, cadence());
  };
  const submit = async (text, label) => {
    if (!text) return;
    bubble(label || text, true); echoes.push(text);
    if (starterWrap) { starterWrap.remove(); starterWrap = null; }
    if (lastPills) { lastPills.remove(); lastPills = null; }
    if (preview) { bubble(T.preview, false); return; }
    waiting = Date.now(); setTyping(true); fastUntil = Date.now() + 30000;
    try {
      await ensure();
      const r = await call("/messages", { text, clientId: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), page: { path: here().pathname.slice(0, 500), title: docTitle().slice(0, 300) } });
      if (r && r.token) { session.token = r.token; save(); }
      poll();
    } catch (e) { waiting = 0; setTyping(false); bubble(T.error, false); }
  };
  const toggle = (open) => {
    openNow = open === undefined ? !openNow : open;
    panel.style.display = openNow ? "flex" : "none";
    panel.classList.toggle("on", openNow);
    launcher.setAttribute("aria-expanded", String(openNow));
    launcher.setAttribute("aria-label", openNow ? T.close : T.open);
    // Without a picture, the open launcher shows a chevron: the same button closes the chat.
    if (!cfg.avatarUrl) launcher.replaceChildren(openNow ? icon(ICON_DOWN, 26) : chatIcon());
    if (openNow) { hidePop(); if (!preview && !embedded) input.focus(); if (session) scroll(); else list.scrollTop = 0; poll(); }
  };
  launcher.addEventListener("click", () => toggle());
  closeBtn.addEventListener("click", () => toggle(false));
  const onKey = (ev) => { if (ev.key === "Escape" && openNow) toggle(false); };
  document.addEventListener("keydown", onKey);
  form.addEventListener("submit", (ev) => { ev.preventDefault(); const text = input.value.trim(); input.value = ""; send.disabled = true; submit(text); });
  // ---- Popups (ADR-123 §2): the business's words, page by page; the visitor can close them. ----
  // The preview tries the rules on the address and title the builder typed, not the preview frame's.
  function here() { return preview ? { host: preview.host || "", pathname: preview.path || "/", search: "" } : location; }
  function docTitle() { return preview ? preview.title || "" : document.title || ""; }
  const loggedIn = () => !!identity();
  const pageLang = () => {
    const l = (document.documentElement.getAttribute("lang") || "").toLowerCase();
    if (l.indexOf("en") === 0) return "en";
    if (l.indexOf("ar") === 0) return "ar";
    return /^\/en(?:[-_][a-z]{2,3})?(?:\/|$)/i.test(here().pathname) ? "en" : "ar";
  };
  const words = (p, key) => (pageLang() === "en" && p.en && p.en[key] ? p.en[key] : p[key]);
  const urlHas = (pats) => {
    const at = here(), addr = (at.host + at.pathname + at.search).toLowerCase();
    let dec = addr; try { dec = decodeURIComponent(addr); } catch (e) { /* keep encoded */ }
    return (pats || []).some((p) => { const q = String(p).trim().toLowerCase(); return !!q && (addr.indexOf(q) !== -1 || dec.indexOf(q) !== -1); });
  };
  const hasEl = (sel) => { try { return !!(sel && document.querySelector(sel)); } catch (e) { return false; } };
  const textHas = (pats) => {
    const parts = [docTitle()];
    try { document.querySelectorAll("h1, .breadcrumb").forEach((n, i) => { if (i < 6) parts.push(n.textContent || ""); }); } catch (e) { /* none */ }
    const txt = parts.join(" ").replace(/\s+/g, " ").toLowerCase();
    return (pats || []).some((p) => { const q = String(p).trim().toLowerCase(); return !!q && txt.indexOf(q) !== -1; });
  };
  const isHome = () => /^\/(?:(?:ar|en)(?:[_-][a-z0-9]{2,4})?\/?)?(?:home\/?)?$/.test(here().pathname.toLowerCase());
  const inWindow = (p) => {
    const now = Date.now(), from = p.activeFrom ? Date.parse(p.activeFrom) : NaN, until = p.activeUntil ? Date.parse(p.activeUntil) : NaN;
    return !(!isNaN(from) && now < from) && !(!isNaN(until) && now >= until);
  };
  const targeted = (p) => !!(p.showOn || p.showOnSelector || p.showOnHome || p.showOnText);
  const matches = (p) => {
    if (!inWindow(p)) return false;
    if (p.excludeOn && urlHas(p.excludeOn)) return false;
    if (p.excludeOnSelector && hasEl(p.excludeOnSelector)) return false;
    if (!targeted(p)) return true;
    return !!((p.showOnHome && isHome()) || (p.showOnSelector && hasEl(p.showOnSelector)) || (p.showOn && urlHas(p.showOn)) || (p.showOnText && textHas(p.showOnText)));
  };
  const visible = () => {
    const logged = loggedIn();
    const list = cfg.popups.filter(matches).filter((p) => (p.guestOnly ? !logged : p.loggedInOnly ? logged : true));
    const first = list.filter((p) => p.priority), rest = list.filter((p) => !p.priority);
    return first.concat(rest.filter(targeted), rest.filter((p) => !targeted(p)));
  };
  const courseName = () => {
    const pick = (sel) => { try { const n = sel && document.querySelector(sel); return n ? (n.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80) : ""; } catch (e) { return ""; } };
    const name = pick(cfg.courseNameSelector) || docTitle().split(/\s[|\-–—•·]\s/)[0].trim().slice(0, 80);
    return name.length > 2 ? name : pageLang() === "en" ? "this course" : "هذه الدورة";
  };
  const fill = (s) => (s && s.indexOf("{{course}}") !== -1 ? s.split("{{course}}").join(courseName()) : s || "");
  // Double-asterisk bold and line breaks only, built as text nodes.
  const rich = (node, text) => {
    text.split("**").forEach((part, i) => { if (!part) return; if (i % 2) node.append(el("b", "", part)); else node.append(document.createTextNode(part)); });
  };
  const dismissKey = "wakeel-pop-off-" + cfg.id + "-" + (loggedIn() ? "in" : "out");
  const dismissed = () => { if (preview) return false; try { return sessionStorage.getItem(dismissKey) === "1"; } catch (e) { return false; } };
  let popIndex = 0, popTimer = 0, popRotate = 0, popOn = false;
  // The preview can hold one popup on screen, the one being edited, whatever its rules say.
  const pinned = () => (preview && typeof preview.pin === "number" ? cfg.popups[preview.pin] || null : null);
  const renderPop = () => {
    const list = pinned() ? [pinned()] : visible(); const p = list[popIndex % list.length]; if (!p) return false;
    const en = pageLang() === "en";
    pop.replaceChildren(avatar());
    pop.dir = en ? "ltr" : "rtl";
    const body = el("div"); const t = el("div", "wk-pt"); t.dir = "auto"; rich(t, fill(words(p, "text"))); body.append(t);
    const acts = el("div", "wk-pa");
    const ask = words(p, "ask");
    if (ask) {
      const b = el("button", "go", words(p, "askLabel") || (en ? "Chat with us" : "تحدث معنا")); b.type = "button";
      b.addEventListener("click", (ev) => { ev.stopPropagation(); hidePop(); toggle(true); submit(fill(ask)); });
      acts.append(b);
    }
    if (p.link) {
      const a = el("a", "", words(p, "linkLabel") || (en ? "Open" : "افتح الرابط")); a.href = p.link; a.target = "_blank"; a.rel = "noopener noreferrer";
      a.addEventListener("click", (ev) => ev.stopPropagation()); acts.append(a);
    }
    if (p.code) {
      const label = words(p, "codeLabel") || p.code;
      const b = el("button", "", label + ": " + p.code); b.type = "button";
      b.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const done = () => { b.textContent = (en ? "Copied: " : "تم النسخ: ") + p.code; setTimeout(() => { b.textContent = label + ": " + p.code; }, 2200); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(p.code).then(done, done); else done();
      });
      acts.append(b);
    }
    if (acts.childNodes.length) body.append(acts);
    const x = el("button", "wk-px", "×"); x.type = "button"; x.setAttribute("aria-label", en ? "Dismiss" : "إخفاء");
    x.addEventListener("click", (ev) => { ev.stopPropagation(); hidePop(); try { sessionStorage.setItem(dismissKey, "1"); } catch (e) { /* private mode */ } });
    pop.append(body, x);
    return true;
  };
  function hidePop() { clearTimeout(popTimer); clearInterval(popRotate); pop.classList.remove("on"); popOn = false; }
  const showPop = () => {
    if (!cfg.popups.length || dismissed() || openNow || popOn) return;
    popTimer = setTimeout(() => {
      if (openNow || dismissed() || !renderPop()) return;
      pop.classList.add("on"); popOn = true;
      popRotate = setInterval(() => { if (!popOn || pinned() || visible().length < 2) return; popIndex++; renderPop(); }, cfg.popupRotateMs);
    }, preview ? 0 : cfg.popupDelayMs);
  };
  pop.addEventListener("click", () => { hidePop(); toggle(true); });
  closeBtn.addEventListener("click", () => setTimeout(showPop, 0));
  if (embedded) toggle(true); else showPop();

  const opening = () => {
    list.append(hello());
    if (cfg.greeting) bubble(cfg.greeting, false);
    if (cfg.starters.length && !session) starterWrap = pills(cfg.starters.map((s) => ({ label: s, value: s })), (it) => submit(it.value));
  };
  opening();
  // A new conversation: this visitor's session is forgotten here, and the first view comes back.
  newBtn.addEventListener("click", () => {
    session = null; last = 0; identityTried = false; echoes.length = 0;
    try { localStorage.removeItem(store); } catch (e) { /* private mode */ }
    list.replaceChildren(); opening();
  });
  poll();
  if (preview) {
    const shownHere = visible();
    try { parent.postMessage({ type: "wakeelk-preview-visible", indexes: cfg.popups.map((p, i) => (shownHere.indexOf(p) >= 0 ? i : -1)).filter((i) => i >= 0) }, "*"); } catch (e) { /* not framed */ }
    if (preview.open) toggle(true);
    window.__wakeelkPreviewStop = () => { clearTimeout(timer); hidePop(); host.remove(); style.remove(); document.removeEventListener("keydown", onKey); };
  }
}`;

/** What runs in the preview page: the widget, redrawn on every settings message from the Studio. */
const PREVIEW_SCRIPT = `(() => {
  const run = ${WIDGET_RUNTIME};
  addEventListener("message", (e) => {
    const d = e.data;
    if (e.source !== parent || !d || d.type !== "wakeelk-preview" || !d.settings) return;
    if (window.__wakeelkPreviewStop) { window.__wakeelkPreviewStop(); window.__wakeelkPreviewStop = null; }
    try { run(Object.assign({}, d.settings, { id: "preview", preview: d.page || {} })); } catch (err) { /* a half-typed draft never breaks the page */ }
  });
  parent.postMessage({ type: "wakeelk-preview-ready" }, "*");
})();`;

/**
 * The Studio's live preview of the real widget (ADR-124 §3): a static page with no data of its own.
 * The Studio frames it sandboxed (`allow-scripts`, no same origin) and posts the unsaved settings
 * into it; the page opens no session and makes no request. The page is transparent, so the Studio's own frame colour shows in light and dark. Its `lang` is left out so the widget reads
 * the page language from the address the builder typed, as it would on the site.
 */
export function widgetPreviewPage(): { html: string; scriptHash: string } {
  const scriptHash = createHash("sha256").update(PREVIEW_SCRIPT).digest("base64");
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>Web chat preview</title><style>html,body{margin:0;height:100%;background:transparent}</style></head><body><script>${PREVIEW_SCRIPT}</script></body></html>`;
  return { html, scriptHash };
}
