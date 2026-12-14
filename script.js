"use strict";

/* ====== SETTINGS ====== */
// Paste your Firebase web app config here (see setup steps). Leave empty for demo mode.
const FIREBASE_CONFIG = { apiKey: "", authDomain: "", projectId: "", appId: "" };
const LOCAL_PIN = "2026"; // demo mode only

const FB = !!(FIREBASE_CONFIG.apiKey && window.firebase);

const DEFAULTS = {
  // A service / activity is either weekly:  { name, day, time, note }
  // or one-time on a date:                  { name, date: "YYYY-MM-DD", time, note }
  services: [], // empty on purpose: only leaders add services and activities
  sermons: [],
  verse: { text: "", ref: "" },
  announcement: "",
  liveServiceLink: "",
  callRoomUrl: "",
  contact: { address: "", phone: "", email: "" }, // old fixed contact fields (kept only so old data still shows)
  contacts: [],                                    // new: any number of contacts { type, label, value }
  about: { history: "", beliefs: "" },
  pastor: { name: "", title: "", bio: "", photo: "" },
  giving: { type: "paybill", number: "", name: "", account: "", note: "", link: "" },
  events: [],        // { title, date, time, place, details }
  announcements: [], // { title, date, text }
  call: { active: false, title: "", startedAt: 0 }
};
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const CONTACT_TYPES = [
  ["phone", "📞 Phone"], ["whatsapp", "💬 WhatsApp"], ["email", "✉️ Email"],
  ["address", "📍 Address"], ["other", "ℹ️ Other"]
];

/* ====== HELPERS ====== */
const $ = (id) => document.getElementById(id);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const clean = (v) => String(v).replace(/\s+/g, " ").trim();
const validPhone = (p) => p === "" || /^\+?[\d\s-]{7,15}$/.test(p);
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 80);
const lines = (t) => String(t || "").split(/\n+/).map((x) => x.trim()).filter(Boolean);
const on = (id, ev, fn) => { const el = $(id); if (el) el.addEventListener(ev, fn); };
const setVal = (id, v) => { const el = $(id); if (el) el.value = v; };
const getVal = (id) => { const el = $(id); return el ? el.value : ""; };
// show or hide a whole section and its menu link
function setSectionVisible(id, visible) {
  const sec = $(id);
  if (sec) { sec.hidden = !visible; sec.style.display = visible ? "" : "none"; }
  const link = document.querySelector('#mainNav a[href="#' + id + '"]');
  if (link) link.style.display = visible ? "" : "none";
}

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
let draft = { services: [], sermons: [], contacts: [], events: [], announcements: [] };
let upcoming = []; // [{ s: service, d: Date }] sorted by date, past one-time services removed

/* ====== SERVICES / COUNTDOWN ====== */
function parseTime(t) { const [h, m] = String(t || "00:00").split(":").map(Number); return [h || 0, m || 0]; }

// Returns the next Date this service happens, or null if it was a one-time service that has passed.
function nextOccurrence(s, from = new Date()) {
  const [h, m] = parseTime(s.time);
  if (s.date) {
    const [y, mo, da] = String(s.date).split("-").map(Number);
    if (!y || !mo || !da) return null;
    const d = new Date(y, mo - 1, da, h, m, 0, 0);
    return d > from ? d : null;
  }
  const d = new Date(from);
  d.setHours(h, m, 0, 0);
  d.setDate(d.getDate() + (((s.day || 0) - from.getDay() + 7) % 7));
  if (d <= from) d.setDate(d.getDate() + 7);
  return d;
}
function upcomingServices(from = new Date()) {
  return S.services
    .map((s) => ({ s, d: nextOccurrence(s, from) }))
    .filter((x) => x.d)
    .sort((a, b) => a.d - b.d);
}
const formatDate = (d) => d.toLocaleDateString("en-KE", { weekday: "short", day: "numeric", month: "short" });
const dateKeyOf = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
function formatTime(s) {
  const [h, m] = parseTime(s.time);
  const d = new Date(); d.setHours(h, m);
  return d.toLocaleTimeString("en-KE", { hour: "numeric", minute: "2-digit" });
}
function updateCountdown() {
  const list = upcomingServices();
  if (!list.length) { $("nextServiceName").textContent = "-"; $("countdown").textContent = "--"; return; }
  const next = list[0];
  const diff = Math.max(0, next.d - new Date());
  const days = Math.floor(diff / 86400000);
  const hh = Math.floor((diff % 86400000) / 3600000);
  const mm = Math.floor((diff % 3600000) / 60000);
  const ss = Math.floor((diff % 60000) / 1000);
  $("nextServiceName").textContent = next.s.name + " (" + formatDate(next.d) + ")";
  $("countdown").textContent = (days ? days + "d " : "") + String(hh).padStart(2, "0") + "h " + String(mm).padStart(2, "0") + "m " + String(ss).padStart(2, "0") + "s";
}

/* ====== CONTACTS ====== */
const waNumber = (v) => {
  let d = String(v).replace(/\D/g, "");
  if (d.startsWith("0")) d = "254" + d.slice(1); // Kenyan numbers
  return d;
};
function contactNode(c) {
  const p = document.createElement("p");
  const icon = { phone: "📞", whatsapp: "💬", email: "✉️", address: "📍", other: "ℹ️" }[c.type] || "ℹ️";
  const text = (c.label ? c.label + ": " : "") + c.value;
  let href = "";
  if (c.type === "phone") href = "tel:" + String(c.value).replace(/[^\d+]/g, "");
  else if (c.type === "whatsapp") href = "https://wa.me/" + waNumber(c.value);
  else if (c.type === "email") href = "mailto:" + c.value;
  if (href) {
    const a = document.createElement("a");
    a.href = href; a.textContent = text;
    if (c.type === "whatsapp") { a.target = "_blank"; a.rel = "noopener noreferrer"; }
    p.append(icon + " ", a);
  } else p.textContent = icon + " " + text;
  return p;
}

/* ====== RENDER PUBLIC PAGE FROM SETTINGS ====== */
function renderPublic() {
  upcoming = upcomingServices();

  // services cards + select
  const cards = $("serviceCards");
  cards.replaceChildren();
  if (!upcoming.length) {
    const e = document.createElement("p"); e.className = "empty";
    e.textContent = "No services or activities have been posted yet. Please check back soon.";
    cards.append(e);
  }
  upcoming.forEach(({ s, d }) => {
    const a = document.createElement("article"); a.className = "card";
    const h = document.createElement("h3"); h.textContent = s.name;
    const t = document.createElement("p"); t.className = "time";
    t.textContent = s.date
      ? formatDate(d) + " · " + formatTime(s)
      : "Every " + DAYS[s.day || 0] + " · " + formatTime(s);
    a.append(h, t);
    if (s.note) {
      const n = document.createElement("p"); n.className = "sermon-meta"; n.textContent = s.note;
      a.append(n);
    }
    cards.append(a);
  });
  const sel = $("service"), keep = sel.value;
  sel.replaceChildren();
  if (!upcoming.length) {
    const o = document.createElement("option");
    o.value = ""; o.textContent = "No upcoming services";
    sel.append(o);
  }
  upcoming.forEach(({ s, d }, i) => {
    const o = document.createElement("option");
    o.value = String(i);
    o.textContent = s.name + " · " + formatDate(d) + " · " + formatTime(s);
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

  // contacts (any number, added and removed by leaders)
  const c = $("contactCard");
  c.replaceChildren();
  S.contacts.forEach((ct) => { if (ct && ct.value) c.append(contactNode(ct)); });
  if (!c.children.length) { const p = document.createElement("p"); p.textContent = "Contact details coming soon."; c.append(p); }

  renderEvents();
  renderAnnouncements();
  renderAbout();
  renderGiving();
  renderSermons();
  renderCall();
  updateCountdown();
}

/* ====== EVENTS, ANNOUNCEMENTS, ABOUT, GIVING (all filled in by leaders) ====== */
function paragraphs(card, text) {
  lines(text).forEach((t) => { const p = document.createElement("p"); p.className = "para"; p.textContent = t; card.append(p); });
}
function renderEvents() {
  const box = $("eventCards"); if (!box) return;
  box.replaceChildren();
  const list = (S.events || [])
    .map((e) => ({ e, d: nextOccurrence({ date: e.date, time: e.time }) }))
    .filter((x) => x.d && clean(x.e.title || ""))
    .sort((a, b) => a.d - b.d);
  list.forEach(({ e, d }) => {
    const card = document.createElement("article"); card.className = "card";
    const h = document.createElement("h3"); h.textContent = e.title;
    const t = document.createElement("p"); t.className = "time"; t.textContent = formatDate(d) + " · " + formatTime(e);
    card.append(h, t);
    if (e.place) { const p = document.createElement("p"); p.className = "sermon-meta"; p.textContent = "📍 " + e.place; card.append(p); }
    if (e.details) paragraphs(card, e.details);
    box.append(card);
  });
  setSectionVisible("events", list.length > 0);
}
function renderAnnouncements() {
  const box = $("announceCards"); if (!box) return;
  box.replaceChildren();
  const list = (S.announcements || [])
    .filter((a) => clean(a.title || "") || clean(a.text || ""))
    .slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  list.forEach((a) => {
    const card = document.createElement("article"); card.className = "card";
    if (a.title) { const h = document.createElement("h3"); h.textContent = a.title; card.append(h); }
    if (a.date) {
      const dt = new Date(a.date + "T00:00:00");
      if (!isNaN(dt)) { const m = document.createElement("p"); m.className = "sermon-meta"; m.textContent = dt.toLocaleDateString("en-KE", { day: "numeric", month: "long", year: "numeric" }); card.append(m); }
    }
    if (a.text) paragraphs(card, a.text);
    box.append(card);
  });
  setSectionVisible("announcements", list.length > 0);
}
function renderAbout() {
  const box = $("aboutContent"); if (!box) return;
  box.replaceChildren();
  const a = S.about || {}, p = S.pastor || {};
  if (lines(a.history).length) {
    const card = document.createElement("article"); card.className = "card";
    const h = document.createElement("h3"); h.textContent = "Our history";
    card.append(h); paragraphs(card, a.history); box.append(card);
  }
  const beliefs = lines(a.beliefs);
  if (beliefs.length) {
    const card = document.createElement("article"); card.className = "card";
    const h = document.createElement("h3"); h.textContent = "What we believe";
    const ul = document.createElement("ul"); ul.className = "beliefs";
    beliefs.forEach((b) => { const li = document.createElement("li"); li.textContent = b; ul.append(li); });
    card.append(h, ul); box.append(card);
  }
  if (clean(p.name || "") || clean(p.bio || "")) {
    const card = document.createElement("article"); card.className = "card";
    const photo = clean(p.photo || "");
    if (photo && !/^\s*(javascript|data):/i.test(photo)) {
      const img = document.createElement("img"); img.className = "pastor-photo"; img.src = photo;
      img.alt = p.name ? "Photo of " + p.name : "Our pastor";
      img.addEventListener("error", () => img.remove());
      card.append(img);
    }
    const h = document.createElement("h3"); h.textContent = p.name || "Our pastor";
    card.append(h);
    if (p.title) { const t = document.createElement("p"); t.className = "sermon-meta"; t.textContent = p.title; card.append(t); }
    paragraphs(card, p.bio);
    box.append(card);
  }
  setSectionVisible("about", box.children.length > 0);
}
function renderGiving() {
  const box = $("givingContent"); if (!box) return;
  box.replaceChildren();
  const g = S.giving || {};
  const number = clean(g.number || "");
  const link = clean(g.link || "");
  const line = (card, label, value) => {
    const p = document.createElement("p"); p.className = "give-line";
    const s = document.createElement("strong"); s.textContent = value;
    p.append(label + ": ", s); card.append(p);
  };
  if (number) {
    const card = document.createElement("article"); card.className = "card";
    const h = document.createElement("h3"); h.textContent = "Give by M-Pesa";
    card.append(h);
    const step = document.createElement("p");
    if (g.type === "till") {
      step.textContent = "Open M-Pesa, choose Lipa na M-Pesa, then Buy Goods and Services.";
      card.append(step); line(card, "Till number", number);
    } else if (g.type === "send") {
      step.textContent = "Open M-Pesa and choose Send Money.";
      card.append(step); line(card, "Phone number", number);
    } else {
      step.textContent = "Open M-Pesa, choose Lipa na M-Pesa, then Pay Bill.";
      card.append(step); line(card, "Business number", number);
      if (g.account) line(card, "Account number", g.account);
    }
    if (g.name) line(card, "Name shown", g.name);
    const copy = document.createElement("button"); copy.type = "button"; copy.className = "copy-btn";
    copy.textContent = "Copy number"; copy.addEventListener("click", () => copyText(number));
    card.append(copy);
    box.append(card);
  }
  if (/^https:\/\//i.test(link)) {
    const card = document.createElement("article"); card.className = "card";
    const h = document.createElement("h3"); h.textContent = "Give online";
    const a = document.createElement("a"); a.className = "btn"; a.href = link; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = "Give online";
    card.append(h, a); box.append(card);
  }
  if (box.children.length) {
    const last = box.lastElementChild;
    if (g.note) paragraphs(last, g.note);
    const safe = document.createElement("p"); safe.className = "give-safe";
    safe.textContent = "Never share your M-Pesa PIN with anyone. Church leaders will never ask for it.";
    last.append(safe);
  }
  setSectionVisible("give", box.children.length > 0);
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
  const item = upcoming[Number($("service").value)];
  const guests = Number($("guests").value);
  if (name.length < 2) return setMessage("visitMessage", "Please enter your name.", true);
  if (!item) return setMessage("visitMessage", "Please choose a service.", true);
  if (!Number.isInteger(guests) || guests < 1 || guests > 10) return setMessage("visitMessage", "Number of people must be between 1 and 10.", true);
  const service = item.s;
  const date = nextOccurrence(service);
  if (!date) return setMessage("visitMessage", "That service has already passed. Please choose another.", true);
  const dateKey = dateKeyOf(date);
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

/* The contacts editor is created here, so index.html does not need to change.
   It replaces the old fixed Address / Phone / Email boxes. */
function ensureContactEditor() {
  if ($("contactEditor")) return;
  const panel = $("tab-content");
  ["adAddress", "adPhone", "adEmail"].forEach((id) => {
    const input = $(id);
    if (!input) return;
    const label = panel.querySelector('label[for="' + id + '"]');
    if (label) label.remove();
    input.remove();
  });
  const box = document.createElement("div"); box.id = "contactEditor";
  const btn = document.createElement("button"); btn.type = "button"; btn.id = "addContact"; btn.textContent = "+ Add contact";
  const heading = [...panel.querySelectorAll("h3")].find((h) => h.textContent.trim() === "Contact details");
  if (heading) { heading.textContent = "Contacts"; heading.after(box, btn); }
  else $("saveContent").before(box, btn);
}
ensureContactEditor();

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
  // services and activities
  const sv = $("svcEditor"); sv.replaceChildren();
  draft.services.forEach((s, idx) => {
    // "One-time" (pick any date) or "Every <weekday>"
    const mode = document.createElement("select");
    const once = document.createElement("option"); once.value = "once"; once.textContent = "One-time (pick a date)";
    mode.append(once);
    DAYS.forEach((d, i) => { const o = document.createElement("option"); o.value = String(i); o.textContent = "Every " + d; mode.append(o); });
    mode.value = s.mode === "once" ? "once" : String(s.day || 0);
    mode.addEventListener("change", () => {
      if (mode.value === "once") s.mode = "once";
      else { s.mode = "weekly"; s.day = Number(mode.value); }
      renderEditors();
    });

    const parts = [field(s.name, "Service or activity name (e.g. Youth Night)", (v) => (s.name = v)), mode];
    if (s.mode === "once") parts.push(field(s.date, "", (v) => (s.date = v), "date"));
    parts.push(field(s.time, "", (v) => (s.time = v), "time"));
    parts.push(field(s.note, "Place or details (optional)", (v) => (s.note = v)));
    sv.append(editRow(parts, () => { draft.services.splice(idx, 1); renderEditors(); }));
  });

  // sermons
  const se = $("sermEditor"); se.replaceChildren();
  draft.sermons.forEach((s, idx) => {
    se.append(editRow([
      field(s.title, "Title", (v) => (s.title = v)), field(s.preacher, "Preacher", (v) => (s.preacher = v)),
      field(s.date, "", (v) => (s.date = v), "date"), field(s.youtube, "YouTube link", (v) => (s.youtube = v))
    ], () => { draft.sermons.splice(idx, 1); renderEditors(); }));
  });

  // contacts
  const ce = $("contactEditor"); ce.replaceChildren();
  draft.contacts.forEach((c, idx) => {
    const type = document.createElement("select");
    CONTACT_TYPES.forEach(([val, text]) => { const o = document.createElement("option"); o.value = val; o.textContent = text; type.append(o); });
    type.value = c.type || "phone";
    type.addEventListener("change", () => { c.type = type.value; });
    ce.append(editRow([
      type,
      field(c.label, "Who / what (e.g. Pastor, Church office)", (v) => (c.label = v)),
      field(c.value, "Number, email or address", (v) => (c.value = v))
    ], () => { draft.contacts.splice(idx, 1); renderEditors(); }));
  });

  // events
  const ee = $("eventEditor");
  if (ee) {
    ee.replaceChildren();
    draft.events.forEach((ev, idx) => {
      ee.append(editRow([
        field(ev.title, "Event name (e.g. Harvest Sunday)", (v) => (ev.title = v)),
        field(ev.date, "", (v) => (ev.date = v), "date"),
        field(ev.time, "", (v) => (ev.time = v), "time"),
        field(ev.place, "Place (optional)", (v) => (ev.place = v)),
        field(ev.details, "Details (optional)", (v) => (ev.details = v))
      ], () => { draft.events.splice(idx, 1); renderEditors(); }));
    });
  }

  // announcements
  const ae = $("announceEditor");
  if (ae) {
    ae.replaceChildren();
    draft.announcements.forEach((a, idx) => {
      ae.append(editRow([
        field(a.title, "Title", (v) => (a.title = v)),
        field(a.date, "", (v) => (a.date = v), "date"),
        field(a.text, "Message", (v) => (a.text = v))
      ], () => { draft.announcements.splice(idx, 1); renderEditors(); }));
    });
  }
}
$("addSvc").addEventListener("click", () => { draft.services.push({ name: "", mode: "once", day: 0, date: "", time: "09:00", note: "" }); renderEditors(); });
$("addSerm").addEventListener("click", () => { draft.sermons.push({ title: "", preacher: "", date: "", youtube: "" }); renderEditors(); });
$("addContact").addEventListener("click", () => { draft.contacts.push({ type: "phone", label: "", value: "" }); renderEditors(); });
on("addEvent", "click", () => { draft.events.push({ title: "", date: "", time: "09:00", place: "", details: "" }); renderEditors(); });
on("addAnn", "click", () => { draft.announcements.push({ title: "", date: dateKeyOf(new Date()), text: "" }); renderEditors(); });

function loadContentForm() {
  // heading shows this version of the file is running
  const firstHeading = $("tab-content").querySelector("h3");
  if (firstHeading) firstHeading.textContent = "Services and activities";

  draft = {
    services: structuredClone(S.services).map((s) => ({ ...s, mode: s.date ? "once" : "weekly", day: s.day || 0, date: s.date || "", note: s.note || "" })),
    sermons: structuredClone(S.sermons),
    contacts: structuredClone(S.contacts),
    events: structuredClone(S.events || []),
    announcements: structuredClone(S.announcements || [])
  };
  // church info tab
  setVal("adHistory", (S.about || {}).history || "");
  setVal("adBeliefs", (S.about || {}).beliefs || "");
  setVal("adPastorName", (S.pastor || {}).name || "");
  setVal("adPastorTitle", (S.pastor || {}).title || "");
  setVal("adPastorPhoto", (S.pastor || {}).photo || "");
  setVal("adPastorBio", (S.pastor || {}).bio || "");
  setVal("adGiveType", (S.giving || {}).type || "paybill");
  setVal("adGiveNumber", (S.giving || {}).number || "");
  setVal("adGiveAccount", (S.giving || {}).account || "");
  setVal("adGiveName", (S.giving || {}).name || "");
  setVal("adGiveLink", (S.giving || {}).link || "");
  setVal("adGiveNote", (S.giving || {}).note || "");
  $("adRoom").value = S.callRoomUrl || "";
  $("adLive").value = S.liveServiceLink || "";
  $("adAnnounce").value = S.announcement || "";
  $("adVerseText").value = S.verse.text || "";
  $("adVerseRef").value = S.verse.ref || "";
  renderEditors();
}
$("saveContent").addEventListener("click", async () => {
  const named = draft.services.filter((s) => clean(s.name));
  if (named.some((s) => s.mode === "once" && !s.date)) {
    return setMessage("contentMsg", "Please pick a date for every one-time service or activity.", true);
  }
  const services = named.map((s) => {
    const time = s.time || "09:00";
    const note = clean(s.note || "");
    const base = s.mode === "once"
      ? { name: clean(s.name), date: s.date, time }
      : { name: clean(s.name), day: Number(s.day) || 0, time };
    return note ? { ...base, note } : base;
  });
  const sermons = draft.sermons.filter((s) => clean(s.title)).map((s) => ({ title: clean(s.title), preacher: clean(s.preacher || ""), date: s.date || "", youtube: clean(s.youtube || "") }));
  const contacts = draft.contacts.filter((c) => clean(c.value)).map((c) => ({ type: c.type || "phone", label: clean(c.label || ""), value: clean(c.value) }));
  try {
    await data.saveSettings({
      services, sermons, contacts,
      callRoomUrl: clean($("adRoom").value),
      liveServiceLink: clean($("adLive").value),
      announcement: clean($("adAnnounce").value),
      verse: { text: $("adVerseText").value.trim(), ref: clean($("adVerseRef").value) }
    });
    setMessage("contentMsg", "Saved. The website is updated.");
  } catch { setMessage("contentMsg", "Could not save. Are you signed in as a leader?", true); }
});

/* save: church info (history, beliefs, pastor, giving) */
on("saveInfo", "click", async () => {
  const link = clean(getVal("adGiveLink"));
  if (link && !/^https:\/\//i.test(link)) return setMessage("infoMsg", "The online giving link must start with https://", true);
  try {
    await data.saveSettings({
      about: { history: getVal("adHistory").trim(), beliefs: getVal("adBeliefs").trim() },
      pastor: { name: clean(getVal("adPastorName")), title: clean(getVal("adPastorTitle")), photo: clean(getVal("adPastorPhoto")), bio: getVal("adPastorBio").trim() },
      giving: {
        type: getVal("adGiveType") || "paybill", number: clean(getVal("adGiveNumber")), account: clean(getVal("adGiveAccount")),
        name: clean(getVal("adGiveName")), link, note: getVal("adGiveNote").trim()
      }
    });
    setMessage("infoMsg", "Saved. The website is updated.");
  } catch { setMessage("infoMsg", "Could not save. Are you signed in as a leader?", true); }
});

/* save: events and announcements */
on("saveEvents", "click", async () => {
  const events = draft.events.filter((e) => clean(e.title));
  if (events.some((e) => !e.date)) return setMessage("eventsMsg", "Please pick a date for every event.", true);
  const announcements = draft.announcements.filter((a) => clean(a.title) || clean(a.text));
  try {
    await data.saveSettings({
      events: events.map((e) => ({ title: clean(e.title), date: e.date, time: e.time || "09:00", place: clean(e.place || ""), details: clean(e.details || "") })),
      announcements: announcements.map((a) => ({ title: clean(a.title || ""), date: a.date || dateKeyOf(new Date()), text: clean(a.text || "") }))
    });
    setMessage("eventsMsg", "Saved. The website is updated.");
  } catch { setMessage("eventsMsg", "Could not save. Are you signed in as a leader?", true); }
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
  $("demoNote").textContent = "Test mode: this password is visible in the website code and everything is saved on this device only. Connect Firebase so only your leaders can sign in and everyone sees your changes.";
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
// the footer used to have fixed service times written in index.html; leaders now control all times
const footerLine = document.querySelector("footer p");
if (footerLine) footerLine.textContent = "Mtwapa Methodist Church";
data.watchSettings((doc) => {
  // contacts: use the new list if it exists, otherwise carry over the old fixed fields
  const oldContact = { ...DEFAULTS.contact, ...(doc.contact || {}) };
  let contacts;
  if (Array.isArray(doc.contacts)) contacts = doc.contacts;
  else {
    contacts = [];
    if (oldContact.phone) contacts.push({ type: "phone", label: "", value: oldContact.phone });
    if (oldContact.email) contacts.push({ type: "email", label: "", value: oldContact.email });
    if (oldContact.address) contacts.push({ type: "address", label: "", value: oldContact.address });
  }
  S = {
    ...DEFAULTS, ...doc,
    services: Array.isArray(doc.services) ? doc.services : DEFAULTS.services,
    sermons: Array.isArray(doc.sermons) ? doc.sermons : [],
    verse: { ...DEFAULTS.verse, ...(doc.verse || {}) },
    contact: oldContact,
    contacts,
    about: { ...DEFAULTS.about, ...(doc.about || {}) },
    pastor: { ...DEFAULTS.pastor, ...(doc.pastor || {}) },
    giving: { ...DEFAULTS.giving, ...(doc.giving || {}) },
    events: Array.isArray(doc.events) ? doc.events : [],
    announcements: Array.isArray(doc.announcements) ? doc.announcements : [],
    call: { ...DEFAULTS.call, ...(doc.call || {}) }
  };
  renderPublic();
});
data.watch("posts", (l) => { posts = l; renderPosts(); });
setInterval(updateCountdown, 1000);
if (FB) auth.onAuthStateChanged((u) => { if (!u && isAdmin) lockAdmin(); });