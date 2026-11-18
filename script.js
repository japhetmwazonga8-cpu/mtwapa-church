"use strict";

/* ====== SETTINGS ====== */
// Paste your Firebase web app config here (see setup steps). Leave empty for demo mode.
const FIREBASE_CONFIG = { apiKey: "", authDomain: "", projectId: "", appId: "" };
const LOCAL_PIN = "2026"; // demo mode only

const FB = !!(FIREBASE_CONFIG.apiKey && window.firebase);

const DEFAULTS = {
  services: [
    { name: "Sunday Morning Worship", day: 0, time: "08:30" },
    { name: "Family Service", day: 0, time: "10:30" },
    { name: "Midweek Fellowship", day: 3, time: "18:00" }
  ],
  sermons: [],
  verse: { text: "", ref: "" },
  announcement: "",
  liveServiceLink: "",
  callRoomUrl: "",
  contact: { address: "", phone: "", email: "" },
  call: { active: false, title: "", startedAt: 0 }
};
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/* ====== HELPERS ====== */
const $ = (id) => document.getElementById(id);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const clean = (v) => String(v).replace(/\s+/g, " ").trim();
const validPhone = (p) => p === "" || /^\+?[\d\s-]{7,15}$/.test(p);
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 80);

let toastTimer;
function toast(text) {
  const el = $("toast");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3000);
}
function setMessage(id, text, isError) {
  const el = $(id);
  el.textContent = text;
  el.classList.toggle("error", !!isError);
}
function timeAgo(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const m = Math.round(s / 60);
  if (m < 60) return rtf.format(-m, "minute");
  const h = Math.round(m / 60);
  if (h < 24) return rtf.format(-h, "hour");
  return rtf.format(-Math.round(h / 24), "day");
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast("Copied"); }
  catch {
    const box = document.createElement("textarea");
    box.value = text; document.body.append(box); box.select();
    try { document.execCommand("copy"); toast("Copied"); } catch { toast("Could not copy"); }
    box.remove();
  }
}

/* ====== DATA LAYER (Firebase, or this device only in demo mode) ====== */
let fdb, auth;
if (FB) {
  firebase.initializeApp(FIREBASE_CONFIG);
  fdb = firebase.firestore();
  auth = firebase.auth();
}
const subs = {};
const lget = (k) => { try { return JSON.parse(localStorage.getItem("mmc_" + k)); } catch { return null; } };
const lset = (k, v) => { try { localStorage.setItem("mmc_" + k, JSON.stringify(v)); } catch { toast("Browser storage is full or blocked."); } };
const notify = (k) => (subs[k] || []).forEach((f) => f());
window.addEventListener("storage", (e) => { if (e.key && e.key.startsWith("mmc_")) notify(e.key.slice(4)); });

const data = {
  watchSettings(cb) {
    if (FB) return fdb.doc("settings/main").onSnapshot((s) => cb(s.data() || {}), () => cb({}));
    const run = () => cb(lget("settings") || {});
    (subs.settings = subs.settings || []).push(run); run();
  },
  saveSettings(patch) {
    if (FB) return fdb.doc("settings/main").set(patch, { merge: true });
    lset("settings", { ...(lget("settings") || {}), ...patch });
    notify("settings");
    return Promise.resolve();
  },
  watch(col, cb) {
    if (FB) return fdb.collection(col).orderBy("createdAt").onSnapshot((s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() }))), () => cb([]));
    const run = () => cb(lget(col) || []);
    (subs[col] = subs[col] || []).push(run); run();
  },
  async add(col, obj, id) {
    obj = { ...obj, createdAt: Date.now() };
    if (FB) {
      const ref = id ? fdb.collection(col).doc(id) : fdb.collection(col).doc();
      await ref.set(obj);
      return;
    }
    const list = lget(col) || [];
    if (id && list.some((x) => x.id === id)) throw new Error("exists");
    list.push({ ...obj, id: id || uid() });
    lset(col, list); notify(col);
  },
  async like(id, delta) {
    if (FB) { await fdb.collection("posts").doc(id).update({ likes: firebase.firestore.FieldValue.increment(delta) }); return; }
    const list = lget("posts") || [];
    const p = list.find((x) => x.id === id);
    if (p) { p.likes = Math.max(0, (p.likes || 0) + delta); lset("posts", list); notify("posts"); }
  },
  async remove(col, id) {
    if (FB) { await fdb.collection(col).doc(id).delete(); return; }
    lset(col, (lget(col) || []).filter((x) => x.id !== id)); notify(col);
  }
};

/* ====== STATE ====== */
let S = structuredClone(DEFAULTS);
let posts = [], members = [], visits = [];
let isAdmin = false;
let activeFilter = "all";
let draft = { services: [], sermons: [] };

/* ====== SERVICES / COUNTDOWN ====== */
function parseTime(t) { const [h, m] = String(t || "00:00").split(":").map(Number); return [h || 0, m || 0]; }
function nextOccurrence(s, from = new Date()) {
  const [h, m] = parseTime(s.time);
  const d = new Date(from);
  d.setHours(h, m, 0, 0);
  d.setDate(d.getDate() + ((s.day - from.getDay() + 7) % 7));
  if (d <= from) d.setDate(d.getDate() + 7);
  return d;
}
const formatDate = (d) => d.toLocaleDateString("en-KE", { weekday: "short", day: "numeric", month: "short" });
function formatTime(s) {
  const [h, m] = parseTime(s.time);
  const d = new Date(); d.setHours(h, m);
  return d.toLocaleTimeString("en-KE", { hour: "numeric", minute: "2-digit" });
}
function updateCountdown() {
  if (!S.services.length) { $("nextServiceName").textContent = "-"; $("countdown").textContent = "--"; return; }
  const next = S.services.map((s) => ({ s, d: nextOccurrence(s) })).sort((a, b) => a.d - b.d)[0];
  const diff = Math.max(0, next.d - new Date());
  const days = Math.floor(diff / 86400000);
  const hh = Math.floor((diff % 86400000) / 3600000);
  const mm = Math.floor((diff % 3600000) / 60000);
  const ss = Math.floor((diff % 60000) / 1000);
  $("nextServiceName").textContent = next.s.name + " (" + formatDate(next.d) + ")";
  $("countdown").textContent = (days ? days + "d " : "") + String(hh).padStart(2, "0") + "h " + String(mm).padStart(2, "0") + "m " + String(ss).padStart(2, "0") + "s";
}

/* ====== RENDER PUBLIC PAGE FROM SETTINGS ====== */
function renderPublic() {
  // services cards + select
  const cards = $("serviceCards");
  cards.replaceChildren();
  S.services.forEach((s) => {
    const a = document.createElement("article"); a.className = "card";
    const h = document.createElement("h3"); h.textContent = s.name;
    const t = document.createElement("p"); t.className = "time"; t.textContent = DAYS[s.day] + " · " + formatTime(s);
    a.append(h, t); cards.append(a);
  });
  const sel = $("service"), keep = sel.value;
  sel.replaceChildren();
  S.services.forEach((s, i) => {
    const o = document.createElement("option");
    o.value = String(i);
    o.textContent = s.name + " · " + formatDate(nextOccurrence(s)) + " · " + formatTime(s);
    sel.append(o);
  });
  if (keep && sel.querySelector('option[value="' + keep + '"]')) sel.value = keep;

  // verse (only when a leader has set one)
  const hasVerse = !!(S.verse.text && S.verse.text.trim());
  $("verse").hidden = !hasVerse;
  if (hasVerse) {
    $("verseText").textContent = "“" + S.verse.text.trim() + "”";
    $("verseRef").textContent = S.verse.ref ? "— " + S.verse.ref : "";
  }

  // announcement
  $("announceBar").hidden = !S.announcement;
  $("announceBar").textContent = S.announcement || "";

  // live service link
  const live = (S.liveServiceLink || "").trim();
  $("liveServiceBtn").hidden = !live;
  if (live) $("liveServiceBtn").href = /^https?:\/\//i.test(live) ? live : "https://" + live;
  $("liveServiceNote").textContent = live ? "" : "The online service link will appear here when your leaders add it.";

  // contact
  const c = $("contactCard");
  c.replaceChildren();
  [["📍", S.contact.address], ["📞", S.contact.phone], ["✉️", S.contact.email]].forEach(([icon, val]) => {
    if (!val) return;
    const p = document.createElement("p"); p.textContent = icon + " " + val; c.append(p);
  });
  if (!c.children.length) { const p = document.createElement("p"); p.textContent = "Contact details coming soon."; c.append(p); }

  renderSermons();
  renderCall();
  updateCountdown();
}

/* ====== CALLS ====== */
function roomUrl() {
  let u = (S.callRoomUrl || "").trim();
  if (u && !/^https?:\/\//i.test(u)) u = "https://" + u;
  return u;
}
function renderCall() {
  const on = !!S.call.active && !!roomUrl();
  $("callBanner").hidden = !on;
  $("bannerTitle").textContent = S.call.title || "Church call";
  $("callCardTitle").textContent = on ? "🔴 " + (S.call.title || "Church call") + " is live" : "Church call";
  $("callCardText").textContent = on
    ? "Tap the button to join. It opens right here, no app needed."
    : "No call is running right now. When a leader starts one, a red banner appears at the top of this page and you can join in one tap.";
  $("joinCallBtn").hidden = !on;
  if (!on && !$("callOverlay").hidden) { leaveCall(); toast("The call has ended."); }
  if (isAdmin) {
    $("callStatus").textContent = on ? "A call is live: " + (S.call.title || "Church call") : "No call running.";
  }
}
function joinCall() {
  const u = roomUrl();
  if (!S.call.active || !u) return toast("No call is running right now.");
  if (/meet\.google|zoom\.us|teams\.microsoft/i.test(u)) { window.open(u, "_blank", "noopener"); return; }
  $("callFrame").src = u;
  $("callNewTab").href = u;
  $("callOverlayTitle").textContent = S.call.title || "Church call";
  $("callOverlay").hidden = false;
  document.body.style.overflow = "hidden";
}
function leaveCall() {
  $("callFrame").src = "about:blank";
  $("callOverlay").hidden = true;
  document.body.style.overflow = "";
}
$("joinCallBtn").addEventListener("click", joinCall);
$("bannerJoin").addEventListener("click", joinCall);
$("callLeave").addEventListener("click", leaveCall);

/* ====== MEMBER REGISTRATION ====== */
$("memberForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = clean($("memberName").value);
  const email = clean($("memberEmail").value).toLowerCase();
  const phone = clean($("memberPhone").value);
  const interest = $("memberInterest").value;
  if (name.length < 2) return setMessage("memberMessage", "Please enter your full name.", true);
  if (!$("memberEmail").checkValidity() || !email) return setMessage("memberMessage", "Please enter a valid email.", true);
  if (!validPhone(phone)) return setMessage("memberMessage", "Please enter a valid phone number.", true);
  try {
    await data.add("members", { name, email, phone, interest }, "m_" + slug(email));
    setMessage("memberMessage", "Welcome to the family, " + name.split(" ")[0] + "! 🎉");
    toast("Registration saved");
    event.target.reset();
  } catch {
    setMessage("memberMessage", "This email is already registered (or we could not save). Thank you!", true);
  }
});

/* ====== SERVICE REGISTRATION ====== */
$("visitForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = clean($("visitorName").value);
  const service = S.services[Number($("service").value)];
  const guests = Number($("guests").value);
  if (name.length < 2) return setMessage("visitMessage", "Please enter your name.", true);
  if (!service) return setMessage("visitMessage", "Please choose a service.", true);
  if (!Number.isInteger(guests) || guests < 1 || guests > 10) return setMessage("visitMessage", "Number of people must be between 1 and 10.", true);
  const date = nextOccurrence(service);
  const dateKey = date.toISOString().slice(0, 10);
  try {
    await data.add("visits", { name, service: service.name, dateKey, guests }, "v_" + slug(name + service.name + dateKey));
    setMessage("visitMessage", "See you on " + formatDate(date) + " at " + formatTime(service) + "! 🙏");
    toast("Visit registered");
    event.target.reset();
    $("guests").value = 1;
  } catch {
    setMessage("visitMessage", "You are already registered for this service.", true);
  }
});

/* ====== COMMUNITY POSTS ====== */
const likedKey = "mmc_liked";
const getLiked = () => { try { return JSON.parse(localStorage.getItem(likedKey)) || []; } catch { return []; } };
const setLiked = (v) => { try { localStorage.setItem(likedKey, JSON.stringify(v)); } catch {} };

$("postText").addEventListener("input", () => { $("charCount").textContent = $("postText").value.length; });

$("postForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = clean($("postName").value);
  const text = $("postText").value.trim();
  const type = $("postType").value;
  if (name.length < 2) return setMessage("postMessage", "Please enter your name.", true);
  if (text.length < 3) return setMessage("postMessage", "Please write a little more.", true);
  try {
    await data.add("posts", { name, type, text, likes: 0 });
    setMessage("postMessage", "Posted! Thank you for sharing.");
    event.target.reset();
    $("charCount").textContent = 0;
  } catch { setMessage("postMessage", "Could not post. Please try again.", true); }
});

function postCard(post, withDelete) {
  const liked = getLiked();
  const item = document.createElement("article"); item.className = "post";
  const head = document.createElement("div"); head.className = "post-head";
  const who = document.createElement("strong"); who.textContent = post.name;
  const badge = document.createElement("span"); badge.className = "badge"; badge.textContent = post.type;
  const when = document.createElement("span"); when.className = "post-time"; when.textContent = timeAgo(post.createdAt);
  head.append(who, badge, when);
  const body = document.createElement("p"); body.textContent = post.text;
  const actions = document.createElement("div"); actions.className = "post-actions";
  if (!withDelete) {
    const btn = document.createElement("button"); btn.type = "button";
    const isLiked = liked.includes(post.id);
    btn.classList.toggle("liked", isLiked);
    btn.textContent = (isLiked ? "♥ " : "♡ ") + (post.likes || 0);
    btn.setAttribute("aria-label", "Like this post");
    btn.addEventListener("click", async () => {
      const l = getLiked(), has = l.includes(post.id);
      try {
        await data.like(post.id, has ? -1 : 1);
        setLiked(has ? l.filter((x) => x !== post.id) : [...l, post.id]);
        renderPosts();
      } catch { toast("Could not update like"); }
    });
    actions.append(btn);
  } else {
    const del = document.createElement("button"); del.type = "button"; del.className = "del"; del.textContent = "Delete";
    del.addEventListener("click", async () => {
      if (!confirm("Delete this post?")) return;
      try { await data.remove("posts", post.id); toast("Post deleted"); } catch { toast("Could not delete"); }
    });
    actions.append(del);
  }
  item.append(head, body, actions);
  return item;
}
function renderPosts() {
  const area = $("posts");
  area.replaceChildren();
  const list = posts.filter((p) => activeFilter === "all" || p.type === activeFilter).slice().reverse();
  if (!list.length) {
    const e = document.createElement("p"); e.className = "empty"; e.textContent = "No posts yet. Be the first to share.";
    area.append(e);
  } else list.forEach((p) => area.append(postCard(p, false)));
  if (isAdmin) {
    const box = $("adminPosts"); box.replaceChildren();
    posts.slice().reverse().forEach((p) => box.append(postCard(p, true)));
  }
}
document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    document.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    activeFilter = chip.dataset.filter;
    renderPosts();
  });
});

/* ====== BIBLE VERSE FINDER ====== */
let foundVerse = null;
const verseShareText = () => "“" + foundVerse.text + "” — " + foundVerse.ref;

$("verseForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const ref = clean($("verseRefInput").value);
  const version = $("verseVersion").value;
  if (ref.length < 3) return setMessage("verseMessage", "Type a verse, for example John 3:16.", true);
  setMessage("verseMessage", "Searching…");
  $("verseResult").hidden = true; foundVerse = null;
  try {
    const res = await fetch("https://bible-api.com/" + encodeURIComponent(ref) + "?translation=" + encodeURIComponent(version));
    if (!res.ok) throw new Error("not found");
    const d = await res.json();
    const text = clean(d.text || "");
    if (!text) throw new Error("empty");
    foundVerse = { ref: d.reference + " (" + String(d.translation_id || version).toUpperCase() + ")", text };
    $("foundText").textContent = "“" + foundVerse.text + "”";
    $("foundRef").textContent = "— " + foundVerse.ref;
    $("verseResult").hidden = false;
    setMessage("verseMessage", "");
  } catch { setMessage("verseMessage", "Could not find that verse. Check the spelling and your internet connection.", true); }
});
$("shareCommunityBtn").addEventListener("click", async () => {
  if (!foundVerse) return;
  const name = clean($("verseName").value);
  if (name.length < 2) { setMessage("verseMessage", "Enter your name above to post this verse.", true); $("verseName").focus(); return; }
  try {
    await data.add("posts", { name, type: "Bible verse", text: verseShareText(), likes: 0 });
    setMessage("verseMessage", "Verse posted to the community!"); toast("Verse posted");
  } catch { setMessage("verseMessage", "Could not post.", true); }
});
$("shareWhatsAppBtn").addEventListener("click", () => { if (foundVerse) window.open("https://wa.me/?text=" + encodeURIComponent(verseShareText()), "_blank", "noopener"); });
$("copyVerseBtn").addEventListener("click", () => { if (foundVerse) copyText(verseShareText()); });

/* ====== SERMONS ====== */
function youtubeId(url) {
  const m = String(url || "").match(/(?:youtu\.be\/|[?&]v=|embed\/|live\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}
function playSermon(id, title) {
  const box = $("sermonPlayer"); box.replaceChildren();
  const f = document.createElement("iframe");
  f.className = "player";
  f.src = "https://www.youtube-nocookie.com/embed/" + id + "?rel=0";
  f.title = title;
  f.allow = "accelerometer; encrypted-media; picture-in-picture; fullscreen";
  f.allowFullscreen = true;
  box.append(f);
  box.scrollIntoView({ behavior: "smooth", block: "center" });
}
function renderSermons() {
  const list = $("sermonList"); list.replaceChildren();
  if (!S.sermons.length) {
    const e = document.createElement("p"); e.className = "empty"; e.textContent = "Sermons will be posted here soon.";
    list.append(e); return;
  }
  S.sermons.forEach((s) => {
    const card = document.createElement("article"); card.className = "card";
    const t = document.createElement("h3"); t.textContent = s.title || "Sermon";
    const meta = document.createElement("p"); meta.className = "sermon-meta"; meta.textContent = [s.preacher, s.date].filter(Boolean).join(" · ");
    card.append(t, meta);
    const id = youtubeId(s.youtube);
    if (id) {
      const b = document.createElement("button"); b.type = "button"; b.textContent = "▶ Watch";
      b.addEventListener("click", () => playSermon(id, s.title || "Sermon"));
      card.append(b);
    }
    list.append(card);
  });
}

/* ====== LEADERS PANEL ====== */
const dialog = $("adminDialog");
let adminUnsubs = [];

function fillTable(tableId, rows, columns) {
  const table = $(tableId); table.replaceChildren();
  const head = table.createTHead().insertRow();
  columns.forEach((c) => { const th = document.createElement("th"); th.textContent = c.label; head.append(th); });
  const body = table.createTBody();
  rows.forEach((r) => { const tr = body.insertRow(); columns.forEach((c) => { tr.insertCell().textContent = c.get(r); }); });
}
const memberCols = [
  { label: "Name", get: (m) => m.name }, { label: "Email", get: (m) => m.email },
  { label: "Phone", get: (m) => m.phone || "-" }, { label: "Interest", get: (m) => m.interest },
  { label: "Date", get: (m) => new Date(m.createdAt).toLocaleDateString() }
];
const visitCols = [
  { label: "Name", get: (v) => v.name }, { label: "Service", get: (v) => v.service },
  { label: "Date", get: (v) => v.dateKey }, { label: "People", get: (v) => v.guests }
];
function renderAdminTables() {
  $("memberCount").textContent = members.length;
  $("visitCount").textContent = visits.length;
  fillTable("memberTable", members, memberCols);
  fillTable("visitTable", visits, visitCols);
}

/* tabs */
document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t === tab));
    document.querySelectorAll(".panel").forEach((p) => { p.hidden = p.id !== "tab-" + tab.dataset.tab; });
  });
});

/* content editors */
function editRow(children, onRemove) {
  const row = document.createElement("div"); row.className = "edit-row";
  row.append(...children);
  const rm = document.createElement("button"); rm.type = "button"; rm.className = "danger"; rm.textContent = "Remove";
  rm.addEventListener("click", onRemove);
  row.append(rm);
  return row;
}
function field(value, placeholder, onInput, type = "text") {
  const i = document.createElement("input"); i.type = type; i.value = value || ""; i.placeholder = placeholder;
  i.addEventListener("input", () => onInput(i.value));
  return i;
}
function renderEditors() {
  const sv = $("svcEditor"); sv.replaceChildren();
  draft.services.forEach((s, idx) => {
    const sel = document.createElement("select");
    DAYS.forEach((d, i) => { const o = document.createElement("option"); o.value = i; o.textContent = d; sel.append(o); });
    sel.value = s.day;
    sel.addEventListener("change", () => { s.day = Number(sel.value); });
    sv.append(editRow([field(s.name, "Service name", (v) => (s.name = v)), sel, field(s.time, "", (v) => (s.time = v), "time")],
      () => { draft.services.splice(idx, 1); renderEditors(); }));
  });
  const se = $("sermEditor"); se.replaceChildren();
  draft.sermons.forEach((s, idx) => {
    se.append(editRow([
      field(s.title, "Title", (v) => (s.title = v)), field(s.preacher, "Preacher", (v) => (s.preacher = v)),
      field(s.date, "", (v) => (s.date = v), "date"), field(s.youtube, "YouTube link", (v) => (s.youtube = v))
    ], () => { draft.sermons.splice(idx, 1); renderEditors(); }));
  });
}
$("addSvc").addEventListener("click", () => { draft.services.push({ name: "", day: 0, time: "09:00" }); renderEditors(); });
$("addSerm").addEventListener("click", () => { draft.sermons.push({ title: "", preacher: "", date: "", youtube: "" }); renderEditors(); });

function loadContentForm() {
  draft = { services: structuredClone(S.services), sermons: structuredClone(S.sermons) };
  $("adRoom").value = S.callRoomUrl || "";
  $("adLive").value = S.liveServiceLink || "";
  $("adAnnounce").value = S.announcement || "";
  $("adVerseText").value = S.verse.text || "";
  $("adVerseRef").value = S.verse.ref || "";
  $("adAddress").value = S.contact.address || "";
  $("adPhone").value = S.contact.phone || "";
  $("adEmail").value = S.contact.email || "";
  renderEditors();
}
$("saveContent").addEventListener("click", async () => {
  const services = draft.services.filter((s) => clean(s.name)).map((s) => ({ name: clean(s.name), day: Number(s.day), time: s.time || "09:00" }));
  const sermons = draft.sermons.filter((s) => clean(s.title)).map((s) => ({ title: clean(s.title), preacher: clean(s.preacher || ""), date: s.date || "", youtube: clean(s.youtube || "") }));
  try {
    await data.saveSettings({
      services, sermons,
      callRoomUrl: clean($("adRoom").value),
      liveServiceLink: clean($("adLive").value),
      announcement: clean($("adAnnounce").value),
      verse: { text: $("adVerseText").value.trim(), ref: clean($("adVerseRef").value) },
      contact: { address: clean($("adAddress").value), phone: clean($("adPhone").value), email: clean($("adEmail").value) }
    });
    setMessage("contentMsg", "Saved. The website is updated.");
  } catch { setMessage("contentMsg", "Could not save. Are you signed in as a leader?", true); }
});

/* call controls */
const inviteLink = () => location.href.split("#")[0] + "#live";
$("startCall").addEventListener("click", async () => {
  if (!roomUrl()) return setMessage("callAdminMsg", "First add your call room link in the Content tab and save.", true);
  const title = clean($("callTitle").value) || "Church call";
  try {
    await data.saveSettings({ call: { active: true, title, startedAt: Date.now() } });
    setMessage("callAdminMsg", "Call started. Members now see the Live banner. Tap 'Join my call' to enter.");
  } catch { setMessage("callAdminMsg", "Could not start the call.", true); }
});
$("endCall").addEventListener("click", async () => {
  try { await data.saveSettings({ call: { active: false, title: "", startedAt: 0 } }); setMessage("callAdminMsg", "Call ended."); }
  catch { setMessage("callAdminMsg", "Could not end the call.", true); }
});
$("joinMyCall").addEventListener("click", () => { dialog.close(); joinCall(); });
$("copyInvite").addEventListener("click", () => copyText(inviteLink()));
$("waInvite").addEventListener("click", () => {
  const t = (S.call.active ? "🔴 We are live: " + (S.call.title || "Church call") + ". Join here: " : "Join our church website: ") + inviteLink();
  window.open("https://wa.me/?text=" + encodeURIComponent(t), "_blank", "noopener");
});

/* open / sign in / out */
function unlockAdmin() {
  isAdmin = true;
  $("pinForm").hidden = true;
  $("adminContent").hidden = false;
  $("demoNote").hidden = FB;
  loadContentForm();
  renderCall();
  adminUnsubs.push(data.watch("members", (l) => { members = l; renderAdminTables(); }));
  adminUnsubs.push(data.watch("visits", (l) => { visits = l; renderAdminTables(); }));
  renderPosts();
}
function lockAdmin() {
  isAdmin = false;
  adminUnsubs.forEach((u) => typeof u === "function" && u());
  adminUnsubs = []; members = []; visits = [];
  $("adminContent").hidden = true;
  $("pinForm").hidden = false;
  renderPosts();
}
$("adminOpen").addEventListener("click", () => {
  $("adminEmail").hidden = !FB; $("adminEmailLabel").hidden = !FB;
  $("pinInput").value = ""; setMessage("pinMessage", "");
  if (!isAdmin) { $("pinForm").hidden = false; $("adminContent").hidden = true; }
  dialog.showModal();
});
$("adminClose").addEventListener("click", () => dialog.close());
$("pinForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (FB) {
    try { await auth.signInWithEmailAndPassword(clean($("adminEmail").value), $("pinInput").value); unlockAdmin(); }
    catch { setMessage("pinMessage", "Wrong email or password.", true); }
  } else if ($("pinInput").value === LOCAL_PIN) unlockAdmin();
  else setMessage("pinMessage", "Wrong password.", true);
});
$("signOut").addEventListener("click", async () => { if (FB) await auth.signOut(); lockAdmin(); });

function csvCell(v) {
  let t = String(v ?? "");
  if (/^[=+\-@]/.test(t)) t = "'" + t;
  return '"' + t.replace(/"/g, '""') + '"';
}
function downloadCsv(filename, rows, cols) {
  const lines = [cols.map((c) => csvCell(c.label)).join(",")];
  rows.forEach((r) => lines.push(cols.map((c) => csvCell(c.get(r))).join(",")));
  const url = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
$("exportMembers").addEventListener("click", () => downloadCsv("members.csv", members, memberCols));
$("exportVisits").addEventListener("click", () => downloadCsv("service-registrations.csv", visits, visitCols));

/* ====== THEME, MENU, REVEAL ====== */
const THEME_KEY = "mmc_theme";
const applyTheme = (t) => { document.documentElement.dataset.theme = t; };
(function () {
  let saved = null;
  try { saved = localStorage.getItem(THEME_KEY); } catch {}
  applyTheme(saved || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
})();
$("themeToggle").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  try { localStorage.setItem(THEME_KEY, next); } catch {}
});
const nav = $("mainNav");
$("menuToggle").addEventListener("click", () => {
  const open = nav.classList.toggle("open");
  $("menuToggle").setAttribute("aria-expanded", String(open));
});
nav.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => {
  nav.classList.remove("open");
  $("menuToggle").setAttribute("aria-expanded", "false");
}));
if ("IntersectionObserver" in window) {
  const obs = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("visible"); obs.unobserve(e.target); } });
  }, { threshold: 0.1 });
  document.querySelectorAll(".reveal").forEach((el) => obs.observe(el));
} else document.querySelectorAll(".reveal").forEach((el) => el.classList.add("visible"));

/* ====== START ====== */
$("year").textContent = new Date().getFullYear();
data.watchSettings((doc) => {
  S = {
    ...DEFAULTS, ...doc,
    services: Array.isArray(doc.services) ? doc.services : DEFAULTS.services,
    sermons: Array.isArray(doc.sermons) ? doc.sermons : [],
    verse: { ...DEFAULTS.verse, ...(doc.verse || {}) },
    contact: { ...DEFAULTS.contact, ...(doc.contact || {}) },
    call: { ...DEFAULTS.call, ...(doc.call || {}) }
  };
  renderPublic();
});
data.watch("posts", (l) => { posts = l; renderPosts(); });
setInterval(updateCountdown, 1000);
if (FB) auth.onAuthStateChanged((u) => { if (!u && isAdmin) lockAdmin(); });