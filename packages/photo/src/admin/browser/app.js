// Photo Studio app (phone first). Talks only to /api/photos/* through API.call, which the phone demo
// replaces with an in-browser backend. All text from people, reviews and captions is set with
// textContent, never innerHTML.
/* global drawStory, loadStoryFonts, STORY_W, STORY_H */
(() => {
"use strict";
const API = window.STUDIO_API || {
  async call(method, path, body) {
    const init = { method, credentials: "same-origin", headers: {} };
    if (method !== "GET") init.headers["x-photo-admin"] = "1";
    if (body instanceof FormData) init.body = body;
    else if (body !== undefined) { init.headers["content-type"] = "application/json"; init.body = JSON.stringify(body); }
    const r = await fetch("/api/photos" + path, init);
    const j = await r.json().catch(() => ({ error: "Bad response (" + r.status + ")" }));
    return { status: r.status, body: j };
  },
};

// ---------- tiny helpers ----------
const $ = (s, r = document) => r.querySelector(s);
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") e.className = v; else if (k === "text") e.textContent = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) e.append(k);
  return e;
}
const ICON = {
  stories: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M9 7h6M9 10.5h6"/></svg>',
  requests: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  library: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/></svg>',
  website: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="4" width="19" height="15" rx="2"/><path d="M2.5 8.5h19"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
};
const svg = (name) => { const s = el("span"); s.innerHTML = ICON[name]; return s.firstChild; }; // static icons only
const STATUS_LABEL = { draft: "Draft", review: "To review", approved: "Approved", scheduled: "Scheduled", posted: "Posted", needs_photo: "Needs photo", archived: "Archived" };
const fmtDate = (iso) => { if (!iso) return ""; const d = new Date(iso); return d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };
const ago = (iso) => { const s = (Date.now() - new Date(iso).getTime()) / 1000; if (s < 60) return "just now"; if (s < 3600) return Math.round(s / 60) + " min ago"; if (s < 86400) return Math.round(s / 3600) + " h ago"; return Math.round(s / 86400) + " d ago"; };
const srcOf = (it) => (it?.tags || []).find((t) => t.startsWith("source:"))?.slice(7) || it?.ctx?.source || "";
const isStock = (it) => !!it && ((it.tags || []).some((t) => t === "source:stock" || t === "source:ai") || it.ctx?.stock === "1");

const S = { me: null, brand: null, tab: "stories", filter: "todo", stories: [], templates: [], requests: [], sources: [], lib: [], libNext: null, libTag: "", libQ: "" };
const can = (p) => !!S.me && (S.me.perms || []).includes(p);

async function api(method, path, body) {
  const r = await API.call(method, path, body);
  if (r.status === 401 && r.body?.login) { showLogin(); throw new Error("login"); }
  if (r.status >= 400) throw new Error(r.body?.error || "Error " + r.status);
  return r.body;
}

// ---------- toast ----------
let toastT;
function toast(msg, actLabel, act) {
  const t = $("#toast"); $("#toastMsg").textContent = msg;
  const b = $("#toastAct"); b.hidden = !actLabel;
  if (actLabel) { b.textContent = actLabel; b.onclick = () => { t.classList.remove("on"); act(); }; }
  t.style.bottom = sheets.length ? "calc(92px + env(safe-area-inset-bottom))" : "";
  t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), actLabel ? 7000 : 3200);
}
const fail = (e) => { if (e && e.message !== "login") toast(e.message || String(e)); };

// ---------- sheets (stackable) ----------
const sheets = [];
function openSheet(title, build, opts = {}) {
  const wrap = el("div", { class: "sheet on", role: "dialog", "aria-modal": "true", "aria-label": title, style: `z-index:${20 + sheets.length * 2}` });
  const body = el("div", { class: "body" });
  const head = el("div", { class: "bar" }, el("h3", { text: title }), opts.headExtra || null, el("button", { class: "x", "aria-label": "Close", text: "×", onclick: () => close() }));
  const inner = el("div", { class: opts.flush ? "" : "inner" });
  body.append(head, inner); wrap.append(body);
  wrap.addEventListener("click", (e) => { if (e.target === wrap) close(); });
  document.body.append(wrap);
  const h = { wrap, body, inner, head, close, setTitle: (t) => { head.querySelector("h3").textContent = t; } };
  function close() { wrap.remove(); const i = sheets.indexOf(h); if (i >= 0) sheets.splice(i, 1); if (opts.onClose) opts.onClose(); }
  sheets.push(h);
  build(inner, h);
  return h;
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && sheets.length) sheets[sheets.length - 1].close(); });

// ---------- images + story canvas ----------
const imgCache = new Map();
function loadImg(url) {
  if (!url) return Promise.resolve(null);
  if (!imgCache.has(url)) imgCache.set(url, new Promise((res) => { const i = new Image(); i.crossOrigin = "anonymous"; i.decoding = "async"; i.onload = () => res(i); i.onerror = () => res(null); i.src = url; }));
  return imgCache.get(url);
}
async function paint(canvas, story, width) {
  const scale = width / STORY_W;
  canvas.width = Math.round(STORY_W * scale); canvas.height = Math.round(STORY_H * scale);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  const img = await loadImg(story.photoItem?.full || story.photoItem?.thumb);
  return drawStory(ctx, story, img, S.brand);
}
async function storyBlob(story) {
  const c = document.createElement("canvas");
  await paint(c, story, STORY_W);
  return new Promise((res) => c.toBlob(res, "image/png"));
}

// ---------- layout ----------
function shell() {
  sheets.length = 0;
  document.body.replaceChildren(
    el("header", { class: "top" }, el("h1", { id: "title", text: "Studio" }), el("span", { class: "who", id: "who" })),
    el("main", { id: "main" }),
    el("nav", { class: "tabs", id: "tabs", "aria-label": "Sections" }),
    el("div", { class: "toast", id: "toast", role: "status", "aria-live": "polite" }, el("span", { id: "toastMsg" }), el("button", { id: "toastAct", hidden: true })),
  );
}
function tabsFor() {
  const t = [["stories", "Stories"], ["requests", "Requests"]];
  if (can("library")) t.push(["library", "Library"]);
  if (can("website")) t.push(["website", "Website"]);
  t.push(["more", "More"]);
  return t;
}
function drawTabs() {
  const nav = $("#tabs"); nav.replaceChildren();
  const review = S.stories.filter((s) => s.status === "review" || s.status === "draft").length;
  const open = S.requests.filter((r) => r.status === "open").length;
  for (const [id, label] of tabsFor()) {
    const b = el("button", { "aria-current": S.tab === id ? "page" : null, onclick: () => go(id) }, svg(id), el("span", { text: label }));
    const n = id === "stories" ? review : id === "requests" ? open : 0;
    if (n) b.append(el("span", { class: "dot", text: String(n) }));
    nav.append(b);
  }
}
function go(tab) { S.tab = tab; drawTabs(); render(); window.scrollTo(0, 0); }
function render() { ({ stories: vStories, requests: vRequests, library: vLibrary, website: vWebsite, more: vMore })[S.tab](); }

async function refresh() {
  const [st, rq] = await Promise.all([api("GET", "/stories"), api("GET", "/requests")]);
  S.stories = st.stories; S.templates = st.templates; S.requests = rq.requests;
}

// ---------- Stories ----------
const FILTERS = [["todo", "To review", (s) => s.status === "review" || s.status === "draft"], ["needs_photo", "Needs photo", (s) => s.status === "needs_photo"], ["approved", "Approved", (s) => s.status === "approved"], ["scheduled", "Scheduled", (s) => s.status === "scheduled"], ["posted", "Posted", (s) => s.status === "posted"], ["archived", "Archived", (s) => s.status === "archived"], ["all", "All", () => true]];
function vStories() {
  const m = $("#main"); m.replaceChildren();
  const chips = el("div", { class: "chips", role: "toolbar", "aria-label": "Filter stories" });
  for (const [id, label, fn] of FILTERS) {
    const n = S.stories.filter(fn).length;
    chips.append(el("button", { class: "chip", "aria-pressed": String(S.filter === id), onclick: () => { S.filter = id; vStories(); } }, label, el("span", { class: "n", text: String(n) })));
  }
  m.append(chips);
  const fn = FILTERS.find((f) => f[0] === S.filter)[2];
  let list = S.stories.filter(fn);
  if (S.filter === "scheduled") list = list.sort((a, b) => String(a.scheduledFor).localeCompare(String(b.scheduledFor)));
  if (!list.length) m.append(el("div", { class: "empty" }, el("p", { text: S.filter === "todo" ? "Nothing waiting for review." : "No stories here." }), can("create") ? el("button", { class: "b", text: "New story", onclick: newStory }) : null));
  const g = el("div", { class: "grid-stories" });
  for (const s of list) {
    const cv = el("canvas", { "aria-hidden": "true" });
    const card = el("button", { class: "scard", onclick: () => openStory(s.id), "aria-label": `${s.title} (${STATUS_LABEL[s.status]})` }, cv,
      el("div", { class: "t", text: s.title }),
      el("div", { class: "meta" }, el("span", { class: `pill s-${s.status}`, text: STATUS_LABEL[s.status] }),
        s.scheduledFor && s.status === "scheduled" ? el("span", { text: fmtDate(s.scheduledFor) }) : null,
        s.comments?.length ? el("span", { text: `💬 ${s.comments.length}` }) : null,
        s.photoItem && isStock(s.photoItem) ? el("span", { class: "pill s-needs_photo", text: "stock" }) : null));
    g.append(card);
    paint(cv, s, 300);
  }
  m.append(g);
  if (can("create")) m.append(el("button", { class: "b p fab", text: "+ New", onclick: newStory, "aria-label": "New story" }));
}

function replaceStory(s) { const i = S.stories.findIndex((x) => x.id === s.id); if (i >= 0) S.stories[i] = s; else S.stories.unshift(s); drawTabs(); }

function openStory(id) {
  let s = S.stories.find((x) => x.id === id);
  if (!s) return;
  let pvState = { photoRect: null };
  openSheet(s.title, (inner, sheet) => {
    const draw = () => {
      inner.replaceChildren();
      s = S.stories.find((x) => x.id === id) || s;
      sheet.setTitle(s.title);
      const cv = el("canvas", { role: "img", "aria-label": "Story preview. Tap the photo to change it." });
      const pv = el("div", { class: "pv" }, cv, can("edit") && s.status !== "posted" ? el("span", { class: "hint", text: "Tap the photo to change it" }) : null);
      paint(cv, s, 720).then((r) => { pvState = r; });
      cv.addEventListener("click", (e) => {
        if (!can("edit") || s.status === "posted") return;
        const rect = cv.getBoundingClientRect(), x = (e.clientX - rect.left) / rect.width * STORY_W, y = (e.clientY - rect.top) / rect.height * STORY_H;
        const pr = pvState.photoRect;
        if (!pr || (x >= pr.x && x <= pr.x + pr.w && y >= pr.y && y <= pr.y + pr.h)) changePhoto();
      });
      const left = el("div", {}, pv);
      const right = el("div", {});
      right.append(el("div", { class: "row" }, el("span", { class: `pill s-${s.status}`, text: STATUS_LABEL[s.status] }),
        s.status === "scheduled" ? el("span", { class: "small", text: "Goes out " + fmtDate(s.scheduledFor) }) : null,
        s.approvedBy ? el("span", { class: "small mute", text: `Approved by ${s.approvedBy}` }) : null));
      if (s.photoItem && isStock(s.photoItem)) right.append(el("div", { class: "warnbox", text: s.photoRole === "mood" ? "Stock photo, marked as mood only." : "This is a stock photo. It can set the mood but can't stand in for the product. Request a real photo, or mark it as mood." }));
      if (s.status === "needs_photo") { const rq = S.requests.find((r) => r.id === s.requestId); right.append(el("div", { class: "warnbox", text: "Waiting for a photo: " + (rq ? rq.text : "") })); }

      if (can("edit") && s.status !== "posted") {
        right.append(el("label", { class: "f", text: "Photo" }), el("div", { class: "row" },
          el("button", { class: "b sm", text: "Change photo", onclick: changePhoto }),
          s.prevPhotos?.length ? el("button", { class: "b sm", text: "Undo photo", onclick: () => api("POST", `/stories/${s.id}/undo-photo`).then((r) => { replaceStory(r.story); draw(); }).catch(fail) }) : null));
        const seg = el("div", { class: "seg", role: "group", "aria-label": "Layout" });
        for (const t of S.templates) seg.append(el("button", { "aria-pressed": String(s.template === t.id), title: t.note, text: `${t.id} · ${t.name}`, onclick: () => update({ template: t.id }) }));
        right.append(el("label", { class: "f", text: "Layout" }), seg);
        const role = el("div", { class: "seg", role: "group", "aria-label": "Photo shows" },
          el("button", { "aria-pressed": String(s.photoRole !== "mood"), text: "Shows the product", onclick: () => update({ photoRole: "product" }) }),
          el("button", { "aria-pressed": String(s.photoRole === "mood"), text: "Mood only", onclick: () => update({ photoRole: "mood" }) }));
        right.append(el("label", { class: "f", text: "The photo" }), role);
        right.append(textEditor());
      }
      right.append(commentsBox());
      right.append(el("details", {}, el("summary", { class: "small mute", text: "History" }), ...(s.log || []).map((l) => el("div", { class: "log", text: `${fmtDate(l.at)} · ${l.by} · ${l.action}${l.note ? " — " + l.note : ""}` }))));
      inner.append(el("div", { class: "detail" }, left, right));
      sheet.body.querySelector(".decide")?.remove();
      const bar = decideBar();
      if (bar) sheet.body.append(bar);
    };
    async function update(patch) { try { const r = await api("POST", `/stories/${s.id}`, patch); replaceStory(r.story); draw(); } catch (e) { fail(e); } }
    function textEditor() {
      const f = s.fields || {};
      const hl = el("textarea", { rows: 2, "aria-label": "Headline" }); hl.value = f.headline || "";
      const sp = el("textarea", { rows: 3, "aria-label": "Supporting line" }); sp.value = f.support || "";
      const cr = el("input", { type: "text", "aria-label": "Credit" }); cr.value = f.credit || "";
      const ct = el("input", { type: "text", "aria-label": "Button text" }); ct.value = f.cta || "";
      const cap = el("textarea", { rows: 3, "aria-label": "Caption" }); cap.value = f.caption || "";
      const save = el("button", { class: "b sm", text: "Save text", onclick: () => update({ fields: { headline: hl.value, support: sp.value, credit: cr.value, cta: ct.value, caption: cap.value } }) });
      return el("details", {}, el("summary", { class: "f", text: "Edit text" }),
        el("label", { class: "f", text: "Headline" }), hl, el("label", { class: "f", text: "Supporting line" }), sp,
        el("label", { class: "f", text: "Credit" }), cr, el("label", { class: "f", text: "Button" }), ct,
        el("label", { class: "f", text: "Post caption (for Instagram)" }), cap, el("div", { class: "row end", style: "margin-top:8px" }, save));
    }
    function commentsBox() {
      const box = el("div", {}, el("h2", { text: `Comments (${(s.comments || []).length})` }));
      for (const c of s.comments || []) box.append(el("div", { class: "cmt" }, el("b", { text: c.by }), el("span", { class: "when", text: ago(c.at) }), el("div", { text: c.text })));
      if (can("comment")) {
        const t = el("textarea", { rows: 2, placeholder: "Add a comment…", "aria-label": "Comment" });
        box.append(t, el("div", { class: "row end", style: "margin-top:6px" }, el("button", { class: "b sm", text: "Comment", onclick: async () => {
          if (!t.value.trim()) return;
          try { const r = await api("POST", `/stories/${s.id}/comment`, { text: t.value }); replaceStory(r.story); draw(); } catch (e) { fail(e); }
        } })));
      }
      return box;
    }
    function decideBar() {
      const st = s.status, b = [];
      const act = (action, extra = {}) => api("POST", `/stories/${s.id}/action`, { action, ...extra }).then((r) => { replaceStory(r.story); return r.story; });
      if (can("decide") && ["draft", "review"].includes(st)) {
        b.push(el("button", { class: "b warn", text: "Needs photo", onclick: () => needsPhoto(s, () => { draw(); }) }));
        b.push(el("button", { class: "b bad", text: "Reject", onclick: async () => { try { await act("reject"); toast("Archived", "Undo", () => act("restore").then(() => draw()).catch(fail)); sheet.close(); } catch (e) { fail(e); } } }));
        b.push(el("button", { class: "b p", text: "Approve", onclick: async (e) => {
          e.target.disabled = true;
          try { const ns = await act("approve"); toast("Approved"); saveRender(ns); draw(); } catch (err) { e.target.disabled = false; fail(err); }
        } }));
      } else if (can("edit") && st === "draft") {
        b.push(el("button", { class: "b p", text: "Send for review", onclick: () => act("submit").then(() => { toast("Sent for review"); draw(); }).catch(fail) }));
      } else if (can("edit") && st === "needs_photo") {
        b.push(el("button", { class: "b", text: "Change photo", onclick: changePhoto }));
      } else if (["approved", "scheduled"].includes(st)) {
        if (can("decide")) b.push(el("button", { class: "b", text: st === "scheduled" ? "Reschedule" : "Schedule", onclick: () => schedule(s, draw) }));
        b.push(el("button", { class: "b", text: "Save image", onclick: () => shareStory(s) }));
        if (can("post")) b.push(el("button", { class: "b p", text: "Mark posted", onclick: () => act("posted").then(() => { toast("Marked as posted"); draw(); }).catch(fail) }));
      } else if (st === "archived" && can("edit")) {
        b.push(el("button", { class: "b", text: "Restore", onclick: () => act("restore").then(() => draw()).catch(fail) }));
      } else if (st === "posted") {
        b.push(el("button", { class: "b", text: "Save image", onclick: () => shareStory(s) }));
      }
      if (can("ask") && !["posted", "archived"].includes(st)) b.unshift(el("button", { class: "b", title: "Ask Claude", "aria-label": "Ask Claude", text: "✨", style: "flex:0 0 52px", onclick: () => askClaude({ storyId: s.id }) }));
      return b.length ? el("div", { class: "decide" }, ...b) : null;
    }
    function changePhoto() {
      openPicker({
        title: "Choose a photo", current: s.photo, ratioHint: "story",
        onPick: async (it) => {
          const prev = s.photo;
          await update({ photo: it.id, ...(isStock(it) ? { photoRole: "mood" } : {}) });
          toast("Photo changed", "Undo", () => update({ photo: prev }));
          return true;
        },
        onRequest: can("decide") ? () => needsPhoto(s, () => draw()) : null,
      });
    }
    sheet.redraw = draw;
    draw();
  }, { flush: false, onClose: () => refreshView() });
}

async function saveRender(s) {
  try {
    const blob = await storyBlob(s);
    const fd = new FormData(); fd.append("file", blob, `${s.id}.png`);
    const r = await api("POST", `/stories/${s.id}/render`, fd);
    replaceStory(r.story);
  } catch (e) { /* the image can still be saved from the device */ }
}
async function shareStory(s) {
  try {
    const blob = await storyBlob(s);
    const name = `${(S.brand.name || "story").toLowerCase()}-${s.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}.png`;
    const file = new File([blob], name, { type: "image/png" });
    if (window.STUDIO_DEMO) { const url = URL.createObjectURL(blob); openSheet("Story image", (inner) => inner.append(el("p", { class: "mute small", text: "On the live site this saves the image or opens your phone's share sheet. In this preview, press and hold the image to save it." }), el("img", { src: url, alt: s.title, style: "width:100%;border-radius:12px" }), s.fields?.caption ? el("div", {}, el("label", { class: "f", text: "Caption" }), el("div", { class: "linkbox", text: s.fields.caption })) : null)); return; }
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text: s.fields?.caption || "" }); return; }
    const a = el("a", { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove();
    if (s.fields?.caption && navigator.clipboard) { await navigator.clipboard.writeText(s.fields.caption).catch(() => {}); toast("Image saved. Caption copied."); } else toast("Image saved");
  } catch (e) { if (e.name !== "AbortError") fail(e); }
}
function needsPhoto(s, after) {
  openSheet("Request a photo", (inner, h) => {
    const t = el("textarea", { rows: 3, "aria-label": "What photo is needed" });
    t.value = s ? `Photo for "${s.fields?.headline || s.title}": ` : "";
    let ratio = "9:16";
    const seg = el("div", { class: "seg", role: "group", "aria-label": "Shape" });
    const opts = [["9:16", "Tall (story)"], ["4:5", "Portrait"], ["1:1", "Square"], ["16:9", "Wide"]];
    const drawSeg = () => { seg.replaceChildren(...opts.map(([v, l]) => el("button", { "aria-pressed": String(ratio === v), text: l, onclick: () => { ratio = v; drawSeg(); } }))); };
    drawSeg();
    inner.append(el("p", { class: "mute small", text: s ? "The story comes off the schedule and waits. When someone adds the photo, it comes back to review on its own." : "Adds a photo to the shot list." }),
      el("label", { class: "f", text: "What should the photo show?" }), t, el("label", { class: "f", text: "Shape" }), seg,
      el("div", { class: "row end", style: "margin-top:14px" }, el("button", { class: "b p", text: "Send request", onclick: async () => {
        try {
          if (s) { const r = await api("POST", `/stories/${s.id}/action`, { action: "needs_photo", text: t.value, ratio }); replaceStory(r.story); }
          else await api("POST", "/requests", { text: t.value, ratio });
          const rq = await api("GET", "/requests"); S.requests = rq.requests; drawTabs();
          h.close(); toast("Photo requested"); sheets.filter((x) => x.wrap.querySelector(".grid")).forEach((x) => x.close());
          if (after) after();
        } catch (e) { fail(e); }
      } })));
    setTimeout(() => { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }, 50);
  });
}
function schedule(s, after) {
  openSheet("Schedule", (inner, h) => {
    const d = new Date(s.scheduledFor || Date.now() + 864e5); if (!s.scheduledFor) d.setHours(18, 0, 0, 0);
    const pad = (n) => String(n).padStart(2, "0");
    const input = el("input", { type: "datetime-local", "aria-label": "Date and time", value: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}` });
    inner.append(el("label", { class: "f", text: "Goes out on" }), input,
      el("p", { class: "mute small", text: "The Studio reminds the team and keeps the image ready. Posting itself is still done by a person for now." }),
      el("div", { class: "row end" }, el("button", { class: "b p", text: "Schedule", onclick: async () => {
        try { const r = await api("POST", `/stories/${s.id}/action`, { action: "schedule", when: new Date(input.value).toISOString() }); replaceStory(r.story); h.close(); toast("Scheduled for " + fmtDate(r.story.scheduledFor)); if (after) after(); } catch (e) { fail(e); }
      } })));
  });
}
function askClaude(o = {}) {
  openSheet("Ask Claude", (inner, h) => {
    const kinds = o.storyId ? [["suggest-photo", "Suggest better photos"], ["rewrite", "Rewrite the text"], ["other", "Something else"]] : [["stories-from-reviews", "Draft stories from new reviews"], ["fill-request", "Find photos for open requests"], ["other", "Something else"]];
    let kind = kinds[0][0];
    const seg = el("div", { class: "seg", role: "group" });
    const drawSeg = () => seg.replaceChildren(...kinds.map(([v, l]) => el("button", { "aria-pressed": String(kind === v), text: l, onclick: () => { kind = v; drawSeg(); } })));
    drawSeg();
    const note = el("textarea", { rows: 3, placeholder: "Anything Claude should know (optional)", "aria-label": "Note" });
    inner.append(seg, el("label", { class: "f", text: "Note" }), note,
      el("p", { class: "mute small", text: "Claude picks this up on its next run and leaves the result as a draft for you. It never approves or posts." }),
      el("div", { class: "row end" }, el("button", { class: "b p", text: "Ask", onclick: async () => {
        try { await api("POST", "/jobs", { kind, storyId: o.storyId, note: note.value }); h.close(); toast("Queued for Claude"); } catch (e) { fail(e); }
      } })));
  });
}
function newStory() {
  openSheet("New story", (inner, h) => {
    const hl = el("textarea", { rows: 2, placeholder: "Best sausage on the island!", "aria-label": "Headline" });
    const sp = el("textarea", { rows: 2, placeholder: "Supporting line", "aria-label": "Supporting line" });
    const cr = el("input", { type: "text", placeholder: "— Name · Google review", "aria-label": "Credit" });
    let tpl = "A";
    const seg = el("div", { class: "seg", role: "group", "aria-label": "Layout" });
    const drawSeg = () => seg.replaceChildren(...S.templates.map((t) => el("button", { "aria-pressed": String(tpl === t.id), text: `${t.id} · ${t.name}`, onclick: () => { tpl = t.id; drawSeg(); } })));
    drawSeg();
    inner.append(el("label", { class: "f", text: "Headline" }), hl, el("label", { class: "f", text: "Supporting line" }), sp, el("label", { class: "f", text: "Credit" }), cr, el("label", { class: "f", text: "Layout" }), seg,
      el("div", { class: "row end", style: "margin-top:14px" },
        can("ask") ? el("button", { class: "b", text: "Let Claude draft some", onclick: () => { h.close(); askClaude({}); } }) : null,
        el("button", { class: "b p", text: "Create and pick photo", onclick: async () => {
          if (!hl.value.trim()) { hl.focus(); return; }
          try { const r = await api("POST", "/stories", { fields: { headline: hl.value, support: sp.value, credit: cr.value }, template: tpl }); replaceStory(r.story); h.close(); S.filter = "todo"; vStories(); openStory(r.story.id); } catch (e) { fail(e); }
        } })));
    setTimeout(() => hl.focus(), 50);
  });
}

// ---------- photo picker (library + stock) ----------
function openPicker(o) {
  openSheet(o.title || "Choose a photo", (inner, h) => {
    let mode = "library", tag = "", q = "", items = [], next = null, stock = [];
    const grid = el("div", { class: "grid" });
    const more = el("button", { class: "b sm", text: "Load more", style: "display:block;margin:12px auto" });
    const search = el("input", { type: "search", placeholder: "Search photos", "aria-label": "Search photos" });
    const top = el("div", {});
    const modeSeg = el("div", { class: "seg", role: "group", "aria-label": "Where from", style: "margin-bottom:10px" });
    const drawMode = () => modeSeg.replaceChildren(
      el("button", { "aria-pressed": String(mode === "library"), text: "Our photos", onclick: () => { mode = "library"; drawMode(); load(true); } }),
      can("stock") ? el("button", { "aria-pressed": String(mode === "stock"), text: "Stock (mood only)", onclick: () => { mode = "stock"; drawMode(); load(true); } }) : null);
    drawMode();
    const chips = el("div", { class: "chips" });
    const drawChips = () => {
      const tags = ["", ...new Set(S.sourcesTags || ["source:drive", "source:instagram", "source:upload"])];
      chips.replaceChildren(...tags.map((t) => el("button", { class: "chip", "aria-pressed": String(tag === t), text: t ? t.slice(7) : "all", onclick: () => { tag = t; drawChips(); load(true); } })));
    };
    drawChips();
    const tools = el("div", { class: "row", style: "margin-bottom:8px;flex-wrap:nowrap" }, search,
      can("upload") ? el("button", { class: "b sm", text: "Upload", onclick: () => uploadPhotos((its) => { if (its[0]) pick(its[0]); }) }) : null);
    top.append(modeSeg, tools, chips);
    if (o.onRequest) top.append(el("p", { class: "small" }, "Not the right photo here? ", el("a", { href: "#", text: "Request one", onclick: (e) => { e.preventDefault(); o.onRequest(); } })));
    inner.append(top, grid, more);
    let deb; search.addEventListener("input", () => { clearTimeout(deb); deb = setTimeout(() => { q = search.value.trim(); load(true); }, 300); });
    more.onclick = () => load(false);
    async function pick(it) {
      try { const keep = await o.onPick(it); if (keep !== false) h.close(); } catch (e) { fail(e); }
    }
    async function load(reset) {
      try {
        if (mode === "stock") {
          chips.hidden = true;
          if (!q) { grid.replaceChildren(el("p", { class: "mute", text: "Type what you need, e.g. \"rye bread on board\". Stock photos can set the mood, never stand in for the product." })); more.hidden = true; return; }
          const r = await api("GET", "/stock?q=" + encodeURIComponent(q)); stock = r.results; more.hidden = true;
          grid.replaceChildren(...stock.map((p) => el("button", { class: "ph", title: `${p.alt} · ${p.photographer}`, onclick: async () => {
            try { const u = await api("POST", "/stock/use", p); pick(u.item); } catch (e) { fail(e); }
          } }, el("img", { src: p.thumb, alt: p.alt || "", loading: "lazy" }), el("span", { class: "src stock", text: "Pexels · " + p.photographer }))));
          if (!stock.length) grid.append(el("p", { class: "mute", text: "No stock results." }));
          return;
        }
        chips.hidden = false;
        const qs = new URLSearchParams(); if (tag) qs.set("tag", tag); if (q) qs.set("q", q); if (!reset && next) qs.set("cursor", next);
        const r = await api("GET", "/library?" + qs);
        items = reset ? r.items : items.concat(r.items); next = r.next || null;
        grid.replaceChildren(...items.map((it) => {
          const b = el("button", { class: "ph" + (it.id === o.current ? " sel" : ""), title: it.ctx?.caption || it.id, onclick: () => pick(it) }, el("img", { src: it.thumb, alt: it.ctx?.caption || "", loading: "lazy" }));
          const s = srcOf(it); if (s) b.append(el("span", { class: "src" + (isStock(it) ? " stock" : ""), text: s }));
          return b;
        }));
        if (!items.length) grid.append(el("p", { class: "mute", text: "No photos yet. Upload some, or add a Drive folder under More → Sources." }));
        more.hidden = !next;
      } catch (e) { fail(e); }
    }
    load(true);
  });
}
function uploadPhotos(done) {
  const input = el("input", { type: "file", accept: "image/*", multiple: true });
  input.addEventListener("change", async () => {
    const files = [...input.files], out = [];
    for (const f of files) {
      try {
        if (S.me.directUpload) {
          const sig = await api("POST", "/upload-sign", { filename: f.name });
          const fd = new FormData(); for (const [k, v] of Object.entries(sig.fields)) fd.append(k, v); fd.append("file", f);
          const r = await fetch(sig.url, { method: "POST", body: fd }); if (!r.ok) throw new Error("Upload failed (" + r.status + ")");
          const j = await r.json();
          out.push({ id: sig.id, thumb: j.secure_url, full: j.secure_url, tags: ["source:upload"], ctx: { source: "upload" } });
        } else {
          const fd = new FormData(); fd.append("file", f, f.name);
          const r = await api("POST", "/upload", fd); out.push(r.item);
        }
        toast(`Uploaded ${out.length} of ${files.length}`);
      } catch (e) { fail(e); }
    }
    if (done) done(out);
  });
  input.click();
}

// ---------- Requests (shot list) ----------
function vRequests() {
  const m = $("#main"); m.replaceChildren();
  const open = S.requests.filter((r) => r.status === "open"), closed = S.requests.filter((r) => r.status !== "open");
  m.append(el("p", { class: "mute", text: open.length ? `${open.length} photo${open.length > 1 ? "s" : ""} needed. Add one and the waiting stories go back to review.` : "No photos needed right now." }));
  for (const r of open) m.append(requestCard(r));
  if (can("requests")) m.append(el("div", { class: "row", style: "margin:12px 0" }, el("button", { class: "b", text: "+ Add to shot list", onclick: () => needsPhoto(null, () => vRequests()) })));
  if (closed.length) {
    m.append(el("h2", { text: "Done" }));
    for (const r of closed.slice(0, 30)) m.append(el("div", { class: "card small" }, el("div", { text: r.text }), el("div", { class: "mute", text: `${r.status === "done" ? "Added" : "Closed"} ${r.doneAt ? ago(r.doneAt) : ""} ${r.doneBy ? "by " + r.doneBy : ""}` })));
  }
}
function requestCard(r) {
  const thumbs = el("div", { class: "thumbs" });
  for (const sid of r.storyIds || []) { const s = S.stories.find((x) => x.id === sid); if (s) { const cv = el("canvas"); thumbs.append(cv); paint(cv, s, 108); } }
  const fulfil = async (it) => {
    try { await api("POST", `/requests/${r.id}/fulfil`, { sourceId: it.id }); await refresh(); drawTabs(); vRequests(); toast((r.storyIds || []).length ? "Photo added. The story is back in review." : "Photo added"); }
    catch (e) { fail(e); }
  };
  return el("div", { class: "card" }, el("div", { class: "req" }, thumbs, el("div", { style: "flex:1;min-width:0" },
    el("div", { style: "font-weight:600", text: r.text }),
    el("div", { class: "mute small", text: `${r.ratio || ""} · asked by ${r.createdBy} ${ago(r.createdAt)}` }),
    can("requests") ? el("div", { class: "row", style: "margin-top:10px" },
      can("upload") ? el("button", { class: "b sm p", text: "📷 Add photo", onclick: () => uploadPhotos((its) => { if (its[0]) fulfil(its[0]); }) }) : null,
      el("button", { class: "b sm", text: "Pick from library", onclick: () => openPicker({ title: "Pick the photo", onPick: fulfil }) }),
      el("button", { class: "b sm", text: "Close", onclick: () => api("POST", `/requests/${r.id}/close`).then(async () => { await refresh(); drawTabs(); vRequests(); }).catch(fail) })) : null)));
}

// ---------- Library ----------
function vLibrary() {
  const m = $("#main"); m.replaceChildren();
  const search = el("input", { type: "search", placeholder: "Search name or caption", value: S.libQ, "aria-label": "Search" });
  let deb; search.addEventListener("input", () => { clearTimeout(deb); deb = setTimeout(async () => { S.libQ = search.value.trim(); await loadLib(true); drawLib(); }, 300); });
  m.append(el("div", { class: "row", style: "flex-wrap:nowrap;margin-bottom:8px" }, search, can("upload") ? el("button", { class: "b sm", text: "Upload", onclick: () => uploadPhotos(async () => { await loadLib(true); drawLib(); }) }) : null));
  const chips = el("div", { class: "chips" });
  for (const t of ["", "source:drive", "source:instagram", "source:upload", "source:stock", "status:new"]) chips.append(el("button", { class: "chip", "aria-pressed": String(S.libTag === t), text: t ? t.split(":")[1] : "all", onclick: async () => { S.libTag = t; await loadLib(true); vLibrary(); } }));
  m.append(chips, el("div", { class: "grid", id: "libgrid" }), el("button", { class: "b sm", id: "libmore", text: "Load more", style: "display:block;margin:12px auto", onclick: async () => { await loadLib(false); drawLib(); } }));
  m.append(el("p", { class: "small" }, el("a", { href: "#", text: "Find the same photo in several places", onclick: (e) => { e.preventDefault(); showDupes(); } })));
  (S.lib.length ? Promise.resolve() : loadLib(true)).then(drawLib).catch(fail);
}
async function loadLib(reset) {
  const qs = new URLSearchParams(); if (S.libTag) qs.set("tag", S.libTag); if (S.libQ) qs.set("q", S.libQ); if (!reset && S.libNext) qs.set("cursor", S.libNext);
  const r = await api("GET", "/library?" + qs); S.lib = reset ? r.items : S.lib.concat(r.items); S.libNext = r.next || null;
}
function drawLib() {
  const g = $("#libgrid"); if (!g) return;
  g.replaceChildren(...S.lib.map((it) => { const b = el("button", { class: "ph", title: it.ctx?.caption || it.id, onclick: () => photoInfo(it) }, el("img", { src: it.thumb, alt: it.ctx?.caption || "", loading: "lazy" })); const s = srcOf(it); if (s) b.append(el("span", { class: "src" + (isStock(it) ? " stock" : ""), text: s })); return b; }));
  if (!S.lib.length) g.append(el("p", { class: "mute", text: "No photos yet." }));
  $("#libmore").hidden = !S.libNext;
}
function photoInfo(it) {
  openSheet(it.id.split("/").pop(), (inner) => {
    const used = S.stories.filter((s) => s.photo === it.id);
    inner.append(el("div", { class: "frame", style: "width:100%;aspect-ratio:4/3" }, el("img", { src: it.full || it.thumb, alt: it.ctx?.caption || "" })),
      el("p", { class: "small", text: [srcOf(it), it.ctx?.caption].filter(Boolean).join(" · ") }),
      isStock(it) ? el("div", { class: "warnbox", text: "Stock photo: mood only, never as the product." }) : null,
      used.length ? el("p", { class: "small mute", text: "Used in: " + used.map((s) => s.title).join(", ") }) : null,
      it.ctx?.source_url ? el("p", {}, el("a", { href: it.ctx.source_url, target: "_blank", rel: "noopener", text: "Open where it came from" })) : null);
  });
}
function showDupes() {
  openSheet("Same photo, several places", async (inner) => {
    inner.append(el("p", { class: "mute", text: "Looking…" }));
    try {
      const j = await api("GET", "/dupes"); inner.replaceChildren();
      inner.append(el("p", { class: "mute small", text: j.groups.length ? `${j.groups.length} photos appear more than once.` : "No duplicates found yet. Photos are compared by their visual fingerprint after import." }));
      for (const g of j.groups) inner.append(el("div", { class: "card" }, el("div", { class: "mute small", text: "In: " + g.sources.join(", ") }), el("div", { class: "grid" }, ...g.items.map((it) => el("button", { class: "ph", onclick: () => photoInfo(it) }, el("img", { src: it.thumb, alt: "" }), el("span", { class: "src", text: srcOf(it) }))))));
    } catch (e) { fail(e); }
  });
}

// ---------- Website slots ----------
async function vWebsite() {
  const m = $("#main"); m.replaceChildren(el("p", { class: "mute", text: "Loading…" }));
  try {
    const r = await api("GET", "/slots"); m.replaceChildren();
    m.append(el("p", { class: "mute", text: "Photos on the website. Change one and the live page updates within a minute. No redeploy." }));
    for (const pg of [...new Set(r.slots.map((s) => s.page))]) {
      m.append(el("h2", { text: pg }));
      const g = el("div", { class: "slots" });
      for (const s of r.slots.filter((x) => x.page === pg)) {
        const [a, b] = String(s.ratio).split(":");
        const fr = el("div", { class: "frame", style: `aspect-ratio:${a}/${b}` }); if (s.thumb) fr.append(el("img", { src: s.thumb, alt: "" })); else fr.append(el("span", { class: "mute small", text: "empty" }));
        g.append(el("button", { class: "slot", onclick: () => openPicker({ title: s.label, current: s.state?.sourceId, onPick: async (it) => {
          if (isStock(it)) { toast("Stock photos can't be used on the website."); return false; }
          await api("POST", "/assign", { slotId: s.id, sourceId: it.id });
          toast("Updated: " + s.label, s.state ? "Undo" : null, async () => { await api("POST", "/undo", { slotId: s.id }); vWebsite(); });
          vWebsite(); return true;
        } }) }, fr, el("div", {}, el("div", { style: "font-weight:600", text: s.label }), el("div", { class: "mute small", text: s.ratio + (s.state ? " · " + fmtDate(s.state.assignedAt) : "") }),
          !s.state && s.required ? el("span", { class: "pill s-needs_photo", text: "required" }) : null, s.stale ? el("span", { class: "pill s-review", text: "newer version" }) : null)));
      }
      m.append(g);
    }
  } catch (e) { fail(e); m.replaceChildren(el("p", { class: "err", text: e.message })); }
}

// ---------- More: sources, people, Claude, brand ----------
function vMore() {
  const m = $("#main"); m.replaceChildren();
  const sec = (title, fn) => { const c = el("div", { class: "card" }, el("h2", { text: title, style: "margin-top:0" })); m.append(c); fn(c); };
  if (can("sources")) sec("Photo sources", drawSources);
  if (can("people")) sec("People", drawPeople);
  sec("Claude", drawJobs);
  if (can("sources")) sec("Brand (story colours and names)", drawBrand);
  m.append(el("div", { class: "card small mute" }, el("div", { text: `${S.me.user.name} · ${S.me.user.role} · ${S.me.mode === "online" ? "live" : "local"} · site ${S.me.site}` }),
    S.me.mode === "online" && S.me.user.role === "owner" ? el("button", { class: "b sm", style: "margin-top:8px", text: "Log out", onclick: () => api("POST", "/logout").then(() => location.reload()) }) : null));
}
async function drawSources(c) {
  const list = el("div", { class: "list" }); c.append(list);
  const r = await api("GET", "/sources").catch((e) => { fail(e); return { sources: [] }; });
  const draw = (sources) => {
    list.replaceChildren();
    if (!sources.length) list.append(el("p", { class: "mute small", text: "No Drive folders yet. Paste a folder link below (shared as \"anyone with the link\")." }));
    for (const s of sources) list.append(el("div", { class: "item" }, el("div", { style: "min-width:0" }, el("div", { style: "font-weight:600", text: s.label + (s.active === false ? " (hidden)" : "") }),
      el("div", { class: "mute small", text: s.lastImport ? `Imported ${ago(s.lastImport)}${s.lastReport ? ` · ${s.lastReport.added} new, ${s.lastReport.updated} changed` : ""}` : "Not imported yet" })),
      el("div", { class: "row", style: "flex:none" },
        s.active !== false ? el("button", { class: "b sm", text: "Import", onclick: async (e) => { e.target.disabled = true; try { const j = await api("POST", `/sources/${s.id}/import`); draw(j.sources); toast(j.report.errors?.length ? j.report.errors[0] : "Import done"); S.lib = []; } catch (err) { fail(err); } e.target.disabled = false; } }) : null,
        el("button", { class: "b sm", text: s.active === false ? "Show" : "Hide", onclick: async () => { try { const j = await api("POST", `/sources/${s.id}/${s.active === false ? "restore" : "remove"}`); draw(j.sources); S.lib = []; } catch (e) { fail(e); } } }))));
  };
  draw(r.sources || []);
  if (!r.driveReady) c.append(el("p", { class: "warnbox small", text: "Drive import needs GOOGLE_API_KEY in the site settings." }));
  const link = el("input", { type: "text", placeholder: "https://drive.google.com/drive/folders/…", "aria-label": "Drive folder link" });
  const label = el("input", { type: "text", placeholder: "Name, e.g. Product photos", "aria-label": "Folder name" });
  c.append(el("label", { class: "f", text: "Add a Drive folder" }), link, el("div", { style: "height:8px" }), label,
    el("div", { class: "row end", style: "margin-top:8px" }, el("button", { class: "b p sm", text: "Add folder", onclick: async () => {
      try { const j = await api("POST", "/sources", { type: "drive", link: link.value, label: label.value || "Drive folder" }); link.value = ""; label.value = ""; draw(j.sources); toast("Folder added. Tap Import to bring its photos in."); } catch (e) { fail(e); }
    } })),
    el("p", { class: "mute small", text: "Hiding a folder removes its photos from the picker. Nothing is deleted, and photos already used stay where they are." }));
}
async function drawPeople(c) {
  const list = el("div", { class: "list" }); c.append(list);
  const load = async () => {
    const r = await api("GET", "/people").catch((e) => { fail(e); return { people: [] }; });
    list.replaceChildren();
    for (const p of r.people.filter((x) => !x.revoked)) list.append(el("div", { class: "item" }, el("div", {}, el("div", { style: "font-weight:600", text: p.name }), el("div", { class: "mute small", text: `${p.role} · link valid until ${new Date(p.expires).toLocaleDateString("en-GB")}` })),
      el("button", { class: "b sm bad", text: "Switch off", onclick: async () => { await api("POST", `/people/${p.id}/revoke`).catch(fail); load(); } })));
    if (!list.children.length) list.append(el("p", { class: "mute small", text: "Nobody yet. Add your creative director below." }));
  };
  load();
  const name = el("input", { type: "text", placeholder: "Name", "aria-label": "Name" });
  let role = "director";
  const seg = el("div", { class: "seg", role: "group" });
  const drawSeg = () => seg.replaceChildren(...[["director", "Can decide"], ["viewer", "Can comment"], ["assistant", "Claude"]].map(([v, l]) => el("button", { "aria-pressed": String(role === v), text: l, onclick: () => { role = v; drawSeg(); } })));
  drawSeg();
  const out = el("div", {});
  c.append(el("label", { class: "f", text: "Give someone a personal link" }), name, el("div", { style: "height:8px" }), seg,
    el("div", { class: "row end", style: "margin-top:8px" }, el("button", { class: "b p sm", text: "Make link", onclick: async () => {
      try {
        const r = await api("POST", "/people", { name: name.value, role, days: role === "assistant" ? 365 : 60 });
        const base = (S.me.liveSite || location.origin) + "/admin/photos";
        const link = role === "assistant" ? r.token : `${base}#r=${r.token}`;
        out.replaceChildren(el("p", { class: "small", text: role === "assistant" ? "Token for Claude's routine (keep it private):" : `Link for ${r.person.name} (works for 60 days, switch it off any time):` }), el("div", { class: "linkbox", text: link }),
          el("div", { class: "row", style: "margin-top:8px" }, el("button", { class: "b sm", text: "Copy", onclick: () => navigator.clipboard.writeText(link).then(() => toast("Copied")) }),
            role !== "assistant" ? el("a", { class: "b sm", href: `https://wa.me/?text=${encodeURIComponent(`Here's your link to review our stories: ${link}`)}`, target: "_blank", rel: "noopener", text: "Send on WhatsApp" }) : null));
        name.value = ""; load();
        if (S.me.mode !== "online") out.append(el("p", { class: "warnbox small", text: "You're on the local copy: links only work once the site is live." }));
      } catch (e) { fail(e); }
    } })), out);
}
async function drawJobs(c) {
  const r = await api("GET", "/jobs").catch(() => ({ jobs: [] }));
  const q = r.jobs.filter((j) => j.status === "queued");
  c.append(el("p", { class: "mute small", text: "Ask Claude to draft stories, find photos or rewrite text. Claude works the list on its next run and leaves drafts for people to approve." }));
  if (can("ask")) c.append(el("button", { class: "b sm", text: "✨ Ask Claude", onclick: () => askClaude({}) }));
  if (r.jobs.length) {
    const l = el("div", { class: "list" });
    for (const j of r.jobs.slice(0, 12)) l.append(el("div", { class: "item small" }, el("div", {}, el("div", { text: j.kind.replace(/-/g, " ") + (j.note ? ": " + j.note : "") }), el("div", { class: "mute", text: `${j.createdBy} · ${ago(j.createdAt)}${j.result ? " · " + j.result : ""}` })), el("span", { class: "pill " + (j.status === "queued" ? "s-review" : "s-approved"), text: j.status })));
    c.append(el("div", { style: "height:8px" }), l);
  }
  if (q.length) c.prepend(el("div", { class: "banner small", text: `${q.length} waiting for Claude` }));
}
async function drawBrand(c) {
  const b = { ...S.brand };
  const sw = el("div", { class: "swatches" });
  for (const [k, l] of [["bg", "Background"], ["tint", "Tint"], ["ink", "Text"], ["mute", "Soft text"], ["accent", "Accent"], ["gold", "Stars"], ["button", "Button"], ["buttonInk", "Button text"]]) {
    const i = el("input", { type: "color", value: b[k], "aria-label": l }); i.addEventListener("input", () => { b[k] = i.value; });
    sw.append(el("label", {}, i, l));
  }
  const txt = (k, l) => { const i = el("input", { type: "text", value: b[k] || "", "aria-label": l }); i.addEventListener("input", () => { b[k] = i.value; }); return [el("label", { class: "f", text: l }), i]; };
  c.append(sw, ...txt("name", "Name"), ...txt("tagline", "Tagline"), ...txt("rating", "Rating"), ...txt("ratingLabel", "Rating label"),
    el("div", { class: "row end", style: "margin-top:10px" }, el("button", { class: "b p sm", text: "Save brand", onclick: async () => { try { const r = await api("POST", "/brand", b); S.brand = r.brand; toast("Saved. Stories use the new look."); } catch (e) { fail(e); } } })));
}

// ---------- login + boot ----------
function showLogin(msg) {
  shell();
  const pw = el("input", { type: "password", placeholder: "Password", autocomplete: "current-password", "aria-label": "Password" });
  const err = el("p", { class: "err", text: msg || "" });
  const goIn = async () => { try { const r = await API.call("POST", "/login", { password: pw.value }); if (r.status >= 400) throw new Error(r.body.error); boot(); } catch (e) { err.textContent = e.message; } };
  pw.addEventListener("keydown", (e) => { if (e.key === "Enter") goIn(); });
  $("#main").append(el("div", { class: "login" }, el("h2", { text: "Studio" }), pw, el("button", { class: "b p", onclick: goIn, text: "Log in" }), err,
    el("p", { class: "mute small", text: "Got a personal link? Open it again: it logs you in by itself." })));
  $("#tabs").hidden = true;
  pw.focus();
}
function refreshView() { refresh().then(() => { drawTabs(); render(); }).catch(fail); }

async function boot() {
  shell();
  const m = /[#&]r=([\w.-]+)/.exec(location.hash);
  if (m) {
    const r = await API.call("POST", "/review-login", { token: m[1] });
    history.replaceState(null, "", location.pathname + location.search);
    if (r.status >= 400) { showLogin(r.body.error); return; }
  }
  try {
    S.me = await api("GET", "/me");
    S.brand = (await api("GET", "/brand")).brand;
    $("#title").textContent = `${S.brand.name ? S.brand.name.charAt(0).toUpperCase() + S.brand.name.slice(1) : "Studio"} Studio`;
    $("#who").textContent = `${S.me.user.name} · ${window.STUDIO_DEMO ? "demo" : S.me.mode === "online" ? "live" : "local"}`;
    if (window.STUDIO_DEMO) { const w = $("#who"); w.setAttribute("role", "button"); w.tabIndex = 0; w.style.cursor = "pointer"; w.textContent += " ⇄"; w.title = "Switch between owner and creative director"; w.onclick = () => window.STUDIO_DEMO.switchRole(); }
    await Promise.all([refresh(), loadStoryFonts(S.brand)]);
    if (!S.stories.some((s) => s.status === "review" || s.status === "draft") && S.stories.length) S.filter = "all";
    drawTabs(); render();
  } catch (e) { if (e.message !== "login") { $("#main").replaceChildren(el("p", { class: "err", text: e.message })); } }
}
window.addEventListener("load", boot);
window.STUDIO = { S, refreshView, boot };
})();
