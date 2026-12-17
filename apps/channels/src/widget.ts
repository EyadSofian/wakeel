/**
 * The website chat widget (ADR-114 §7): one self-contained script, no third-party calls, no HTML
 * from the network. Visitor and agent text is only ever set with `textContent`, and each message is
 * `dir="auto"` so Arabic, English and mixed text lay out correctly. The script finds its own origin
 * from its `src`, keeps the visitor's token in `localStorage`, and polls: faster while open.
 */
export function widgetScript(
  channelId: string,
  settings: { title: string; greeting: string; color: string; lang: "ar" | "en" },
): string {
  const config = JSON.stringify({ id: channelId, ...settings });
  return `(() => {
  const cfg = ${config};
  const script = document.currentScript;
  const base = new URL(script ? script.src : location.href).origin;
  const api = base + "/chat/v1/" + cfg.id;
  const rtl = cfg.lang === "ar";
  const T = rtl
    ? { send: "إرسال", placeholder: "اكتب رسالتك", open: "افتح المحادثة", close: "إغلاق", error: "تعذر الإرسال. حاول مرة أخرى." }
    : { send: "Send", placeholder: "Type your message", open: "Open chat", close: "Close", error: "Could not send. Try again." };
  const store = "wakeel-chat-" + cfg.id;
  let session = null;
  try { session = JSON.parse(localStorage.getItem(store) || "null"); } catch (e) { session = null; }
  let last = 0, openNow = false, timer = 0;
  const el = (tag, css, text) => { const n = document.createElement(tag); if (css) n.style.cssText = css; if (text) n.textContent = text; return n; };
  const host = el("div", "position:fixed;bottom:20px;" + (rtl ? "left" : "right") + ":20px;z-index:2147483000;font:15px/1.5 system-ui,sans-serif");
  host.dir = rtl ? "rtl" : "ltr";
  const panel = el("div", "display:none;width:340px;max-width:calc(100vw - 40px);height:460px;max-height:calc(100vh - 100px);background:#fff;color:#111;border:1px solid #d6dadd;border-radius:12px;flex-direction:column;overflow:hidden;margin-bottom:12px");
  const head = el("div", "padding:12px 16px;background:" + cfg.color + ";color:#fff;font-weight:600", cfg.title);
  const list = el("div", "flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:8px;background:#f6f7f8");
  const form = el("form", "display:flex;gap:8px;padding:10px;border-top:1px solid #d6dadd;background:#fff");
  const input = el("input", "flex:1;padding:10px;border:1px solid #c3c8cc;border-radius:8px;font:inherit");
  input.type = "text"; input.maxLength = 4000; input.placeholder = T.placeholder; input.dir = "auto";
  const send = el("button", "padding:0 14px;border:0;border-radius:8px;background:" + cfg.color + ";color:#fff;font:inherit;cursor:pointer", T.send);
  send.type = "submit";
  form.append(input, send); panel.append(head, list, form);
  const launcher = el("button", "width:56px;height:56px;border:0;border-radius:50%;background:" + cfg.color + ";color:#fff;font-size:22px;cursor:pointer");
  launcher.type = "button"; launcher.setAttribute("aria-label", T.open); launcher.textContent = "\\u{1F4AC}";
  host.append(panel, launcher); document.body.append(host);
  const bubble = (m) => {
    const mine = m.author === "customer";
    const b = el("div", "max-width:80%;padding:8px 12px;border-radius:10px;white-space:pre-wrap;overflow-wrap:anywhere;align-self:" + (mine ? "flex-end" : "flex-start") + ";background:" + (mine ? cfg.color : "#fff") + ";color:" + (mine ? "#fff" : "#111") + ";border:" + (mine ? "0" : "1px solid #d6dadd"), m.text);
    b.dir = "auto"; list.append(b); list.scrollTop = list.scrollHeight;
  };
  const call = async (path, body) => {
    const r = await fetch(api + path, { method: body ? "POST" : "GET", headers: Object.assign({ "content-type": "application/json" }, session ? { authorization: "Bearer " + session.token } : {}), body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  };
  const ensure = async () => {
    if (session) return;
    session = await call("/session", {});
    try { localStorage.setItem(store, JSON.stringify(session)); } catch (e) { /* private mode */ }
  };
  const poll = async () => {
    try {
      await ensure();
      const r = await call("/messages?after=" + last);
      for (const m of r.messages) { bubble(m); last = Math.max(last, m.seq); }
    } catch (e) { if (String(e.message) === "401") { session = null; try { localStorage.removeItem(store); } catch (x) {} } }
    timer = setTimeout(poll, openNow ? 2000 : 8000);
  };
  const toggle = () => { openNow = !openNow; panel.style.display = openNow ? "flex" : "none"; if (openNow) { input.focus(); clearTimeout(timer); poll(); } };
  launcher.addEventListener("click", toggle);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const text = input.value.trim(); if (!text) return;
    input.value = "";
    try {
      await ensure();
      await call("/messages", { text, clientId: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) });
      clearTimeout(timer); poll();
    } catch (e) { bubble({ author: "agent", text: T.error }); }
  });
  if (cfg.greeting) bubble({ author: "agent", text: cfg.greeting });
  poll();
})();`;
}
