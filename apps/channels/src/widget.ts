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

export interface WidgetSettings {
  title: string;
  subtitle: string;
  greeting: string;
  color: string;
  lang: "ar" | "en";
  /** An https picture for the header and the launcher; a drawn chat icon without one. */
  avatarUrl: string;
  /** Up to four suggestions shown before the first message. */
  starters: string[];
  /** Replaces a card link labelled with a bare site name ("example.com"). */
  cardLinkLabel: string;
}

/** Reads the widget settings from a channel's stored settings, with safe defaults. */
export function widgetSettings(s: Record<string, unknown>): WidgetSettings {
  const text = (v: unknown, max: number, fallback = "") => (typeof v === "string" ? v.trim().slice(0, max) : fallback);
  const avatar = text(s["avatarUrl"], 500);
  return {
    title: text(s["title"], 60, "Chat") || "Chat",
    subtitle: text(s["subtitle"], 80),
    greeting: text(s["greeting"], 300),
    color: typeof s["color"] === "string" && /^#[0-9a-fA-F]{6}$/.test(s["color"]) ? s["color"] : "#0e7c7b",
    lang: s["language"] === "en" ? "en" : "ar",
    avatarUrl: /^https:\/\/\S+$/.test(avatar) ? avatar : "",
    starters: (Array.isArray(s["starters"]) ? s["starters"] : [])
      .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      .map((x) => x.trim().slice(0, 80))
      .slice(0, 4),
    cardLinkLabel: text(s["cardLinkLabel"], 40),
  };
}

export function widgetScript(channelId: string, settings: WidgetSettings): string {
  // JSON in a script: `<` is escaped so a setting can never close the script element.
  const config = JSON.stringify({ id: channelId, ...settings }).replace(/</g, "\\u003c");
  return String.raw`(() => {
  const cfg = ${config};
  if (window.__wakeelkChat && window.__wakeelkChat[cfg.id]) return;
  (window.__wakeelkChat = window.__wakeelkChat || {})[cfg.id] = true;
  const script = document.currentScript;
  const base = new URL(script ? script.src : location.href).origin;
  const api = base + "/chat/v1/" + cfg.id;
  const rtl = cfg.lang === "ar";
  const T = rtl
    ? { send: "إرسال", placeholder: "اكتب رسالتك", open: "افتح المحادثة", close: "إغلاق المحادثة", error: "تعذر الإرسال. حاول مرة أخرى.", typing: "يكتب…", staff: "فريق الدعم" }
    : { send: "Send", placeholder: "Type your message", open: "Open chat", close: "Close chat", error: "Could not send. Try again.", typing: "Typing…", staff: "Support team" };
  const store = "wakeel-chat-" + cfg.id;
  let session = null;
  try { session = JSON.parse(localStorage.getItem(store) || "null"); } catch (e) { session = null; }
  const save = () => { try { localStorage.setItem(store, JSON.stringify(session)); } catch (e) { /* private mode */ } };
  let last = 0, openNow = false, timer = 0, fastUntil = 0, waiting = 0, identityTried = false;
  const shown = new Set();
  // The visitor's own words are shown at once; their echo from the server is then skipped once.
  const echoes = [];
  const C = cfg.color;
  const css = [
    ".wk-host{position:fixed;bottom:20px;" + (rtl ? "left" : "right") + ":20px;z-index:2147483000;font:15px/1.55 system-ui,-apple-system,'Segoe UI',Tahoma,sans-serif;color:#14181c}",
    ".wk-panel{display:none;width:370px;max-width:calc(100vw - 32px);height:560px;max-height:calc(100vh - 110px);background:#fff;border:1px solid #dfe3e6;border-radius:16px;flex-direction:column;overflow:hidden;margin-bottom:12px;box-shadow:0 12px 32px rgba(16,24,32,.18)}",
    ".wk-head{display:flex;align-items:center;gap:10px;padding:12px 14px;background:" + C + ";color:#fff}",
    ".wk-head img,.wk-av{width:36px;height:36px;border-radius:50%;object-fit:cover;background:rgba(255,255,255,.2);flex:none}",
    ".wk-head b{display:block;font-size:15px}.wk-head span{display:block;font-size:12px;opacity:.85}",
    ".wk-x{margin-inline-start:auto;background:transparent;border:0;color:#fff;cursor:pointer;width:32px;height:32px;border-radius:8px;font-size:18px;line-height:1}",
    ".wk-x:hover{background:rgba(255,255,255,.15)}",
    ".wk-list{flex:1;overflow:auto;padding:14px 12px;display:flex;flex-direction:column;gap:8px;background:#f5f7f8}",
    ".wk-list>*{flex:none}",
    ".wk-b{max-width:84%;padding:9px 12px;border-radius:14px;white-space:pre-wrap;overflow-wrap:anywhere;background:#fff;border:1px solid #e3e7ea;align-self:flex-start}",
    ".wk-b.me{align-self:flex-end;background:" + C + ";color:#fff;border-color:transparent}",
    ".wk-b a{color:inherit;text-decoration:underline}",
    ".wk-who{font-size:12px;color:#5c6670;align-self:flex-start;margin-bottom:-4px}",
    ".wk-cards{display:flex;gap:8px;overflow-x:auto;scroll-snap-type:x mandatory;align-self:stretch;padding-bottom:4px}",
    ".wk-card{flex:0 0 240px;scroll-snap-align:start;background:#fff;border:1px solid #e3e7ea;border-radius:14px;overflow:hidden;display:flex;flex-direction:column}",
    ".wk-cards.one .wk-card{flex-basis:84%}",
    ".wk-card img{width:100%;aspect-ratio:16/9;object-fit:cover;display:block;background:#eef1f3}",
    ".wk-card .wk-ct{padding:10px 12px 6px}.wk-card .wk-ct b{display:block;font-size:14px}.wk-card .wk-ct span{display:block;font-size:13px;color:#5c6670;margin-top:2px}",
    ".wk-card a,.wk-card button{display:block;padding:10px 12px;font:inherit;font-size:14px;font-weight:600;color:" + C + ";text-decoration:none;border:0;border-top:1px solid #eef1f3;background:transparent;text-align:start;cursor:pointer;width:100%}",
    ".wk-card a:hover,.wk-card button:hover{background:#f5f7f8}",
    ".wk-pills{display:flex;flex-wrap:wrap;gap:6px;align-self:flex-start}",
    ".wk-pill{padding:7px 12px;border-radius:999px;border:1px solid " + C + ";color:" + C + ";background:#fff;font:inherit;font-size:14px;cursor:pointer}",
    ".wk-pill:hover{background:" + C + ";color:#fff}",
    ".wk-img{max-width:84%;border-radius:12px;border:1px solid #e3e7ea;align-self:flex-start}",
    ".wk-typing{align-self:flex-start;font-size:13px;color:#5c6670;padding:4px 2px}",
    ".wk-form{display:flex;gap:8px;padding:10px;border-top:1px solid #e3e7ea;background:#fff}",
    ".wk-in{flex:1;padding:10px 12px;border:1px solid #cfd5da;border-radius:10px;font:inherit;min-width:0}",
    ".wk-in:focus{outline:2px solid " + C + ";outline-offset:-1px}",
    ".wk-send{padding:0 16px;border:0;border-radius:10px;background:" + C + ";color:#fff;font:inherit;font-weight:600;cursor:pointer}",
    ".wk-launch{width:60px;height:60px;border:0;border-radius:50%;background:" + C + ";cursor:pointer;padding:0;overflow:hidden;box-shadow:0 6px 18px rgba(16,24,32,.25);display:flex;align-items:center;justify-content:center;margin-inline-start:auto}",
    ".wk-launch img{width:100%;height:100%;object-fit:cover}",
    "@media (prefers-reduced-motion:no-preference){.wk-panel{transition:opacity .15s}}",
  ].join("");
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
  const style = el("style"); style.textContent = css; document.head.append(style);
  const host = el("div", "wk-host"); host.dir = rtl ? "rtl" : "ltr";
  const panel = el("div", "wk-panel"); panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", cfg.title);
  // A picture that fails to load is removed, so a broken image icon never shows.
  const picture = (url, cls, onFail) => {
    const i = el("img", cls); i.alt = ""; i.loading = "lazy"; i.referrerPolicy = "no-referrer";
    i.addEventListener("error", () => { if (onFail) onFail(i); else i.remove(); });
    i.src = url; return i;
  };
  const initial = () => { const s = el("span", "wk-av"); return s; };
  const avatar = () => (cfg.avatarUrl ? picture(cfg.avatarUrl, "", (i) => i.replaceWith(initial())) : initial());
  const head = el("div", "wk-head");
  const names = el("div"); names.append(el("b", "", cfg.title)); if (cfg.subtitle) names.append(el("span", "", cfg.subtitle));
  const closeBtn = el("button", "wk-x", "×"); closeBtn.type = "button"; closeBtn.setAttribute("aria-label", T.close);
  head.append(avatar(), names, closeBtn);
  const list = el("div", "wk-list"); list.setAttribute("aria-live", "polite");
  const form = el("form", "wk-form");
  const input = el("input", "wk-in"); input.type = "text"; input.maxLength = 4000; input.placeholder = T.placeholder; input.dir = "auto";
  input.setAttribute("aria-label", T.placeholder);
  const send = el("button", "wk-send", T.send); send.type = "submit";
  form.append(input, send); panel.append(head, list, form);
  const launcher = el("button", "wk-launch"); launcher.type = "button"; launcher.setAttribute("aria-label", T.open);
  const chatIcon = () => {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg"); svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("width", "28"); svg.setAttribute("height", "28");
    const p = document.createElementNS(ns, "path"); p.setAttribute("fill", "#fff");
    p.setAttribute("d", "M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z");
    svg.append(p); return svg;
  };
  launcher.append(cfg.avatarUrl ? picture(cfg.avatarUrl, "", (i) => i.replaceWith(chatIcon())) : chatIcon());
  host.append(panel, launcher); document.body.append(host);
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
  const typing = el("div", "wk-typing", T.typing);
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
    for (const f of m.files || []) if (/^https:\/\//.test(f.url)) bubble(f.name + "\n" + f.url, false);
    if (m.cards && m.cards.length) cards(m.cards);
    if (m.choices && m.choices.length) lastPills = pills(m.choices, (it) => submit(it.value, it.label));
  };
  const call = async (path, body) => {
    const r = await fetch(api + path, { method: body ? "POST" : "GET", headers: Object.assign({ "content-type": "application/json" }, session ? { authorization: "Bearer " + session.token } : {}), body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  };
  const identity = () => { const w = window.WakeelkChat; return w && typeof w.identity === "string" ? w.identity : ""; };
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
    waiting = Date.now(); setTyping(true); fastUntil = Date.now() + 30000;
    try {
      await ensure();
      const r = await call("/messages", { text, clientId: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), page: { path: location.pathname.slice(0, 500), title: document.title.slice(0, 300) } });
      if (r && r.token) { session.token = r.token; save(); }
      poll();
    } catch (e) { waiting = 0; setTyping(false); bubble(T.error, false); }
  };
  const toggle = (open) => {
    openNow = open === undefined ? !openNow : open;
    panel.style.display = openNow ? "flex" : "none";
    launcher.setAttribute("aria-expanded", String(openNow));
    if (openNow) { input.focus(); scroll(); poll(); }
  };
  launcher.addEventListener("click", () => toggle());
  closeBtn.addEventListener("click", () => toggle(false));
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && openNow) toggle(false); });
  form.addEventListener("submit", (ev) => { ev.preventDefault(); const text = input.value.trim(); input.value = ""; submit(text); });
  if (cfg.greeting) bubble(cfg.greeting, false);
  if (cfg.starters.length && !session) starterWrap = pills(cfg.starters.map((s) => ({ label: s, value: s })), (it) => submit(it.value));
  poll();
})();`;
}
