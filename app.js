import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, collection, doc, onSnapshot, setDoc, getDoc, deleteDoc, query, where, writeBatch, addDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const VERSION = "1.3";
const firebaseConfig = {
  apiKey: "AIzaSyDTyaDNQMKexP7Durqq46aAreKKZ0m8viU",
  authDomain: "mi-dia-e0fa8.firebaseapp.com",
  projectId: "mi-dia-e0fa8",
  storageBucket: "mi-dia-e0fa8.firebasestorage.app",
  messagingSenderId: "706357065927",
  appId: "1:706357065927:web:8f301cb07845e30b50e6e2"
};
const PEOPLE = { patricio: "Patricio", cynthia: "Cynthia" };
const OWNERS = [["patricio", "Patricio"], ["cynthia", "Cynthia"], ["familia", "Los dos"]];
const AREAS = [
  { id: "rutina", name: "Rutinas", c: "#7d8799" },
  { id: "habito", name: "Hábitos", c: "#8a5cc7" },
  { id: "trabajo", name: "Trabajo", c: "#2f6fb5" },
  { id: "proposito", name: "Propósito", c: "#c28a0c" }
];
const KINDS = [["semanal", "Se repite"], ["unico", "Una vez"], ["anual", "Cumpleaños"]];
const PARTS = [{ id: "manana", name: "Mañana", from: 0, to: 12 }, { id: "tarde", name: "Tarde", from: 12, to: 19 }, { id: "noche", name: "Noche", from: 19, to: 24 }];
const DAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const DL = ["D", "L", "M", "M", "J", "V", "S"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DEF_SET = { every: 2, atStart: true, askAfter: true, quietFrom: "21:00", quietTo: "07:00" };

const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb);
const db = initializeFirestore(fb, { localCache: persistentLocalCache() });

/* ---------- utilidades ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = n => String(n).padStart(2, "0");
const ymd = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const hm = d => pad(d.getHours()) + ":" + pad(d.getMinutes());
const mins = s => { const [h, m] = String(s || "0:0").split(":").map(Number); return h * 60 + (m || 0) };
const areaOf = id => AREAS.find(a => a.id === id) || AREAS[0];
const clone = o => JSON.parse(JSON.stringify(o || {}));
let toastTimer;
function toast(msg) { $("toast-t").textContent = msg; $("toast").classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(() => $("toast").classList.remove("on"), 5000) }

/* ---------- estado ---------- */
let me = null, uid = null, viewing = "patricio", view = "hoy";
let now = new Date(), today = ymd(now);
let events = [], eventsReady = false;
let days = {};
const emptyLocal = () => ({ patricio: { items: {}, extra: [] }, cynthia: { items: {}, extra: [] } });
let local = emptyLocal();
let daysReady = false;
let settings = { patricio: { ...DEF_SET }, cynthia: { ...DEF_SET } };
let vapidKey = null;
let part = curPart().id, areaFilter = null, ownerFilter = "todos", mode = "lista", pvDate = null, calMode = "eventos", calRef = new Date(), calSel = null;
let sel = null, editing = null, unsubs = [];
const nowMin = () => now.getHours() * 60 + now.getMinutes();

function curPart() { const h = new Date().getHours(); return PARTS.find(p => h >= p.from && h < p.to) || PARTS[0] }
const partOf = t => { const h = Math.floor(mins(t.start) / 60); return (PARTS.find(p => h >= p.from && h < p.to) || PARTS[2]).id };

function occurs(ev, d) {
  if (ev.active === false) return false;
  if (ev.kind === "unico") return ev.date === ymd(d);
  if (ev.kind === "anual") return ev.md === pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  return Array.isArray(ev.days) && ev.days.includes(d.getDay());
}
function tasksFor(p, d = now) {
  return events.filter(e => e.kind !== "anual" && e.start && (e.owner === p || e.owner === "familia") && occurs(e, d))
    .sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
}
const planOf = p => tasksFor(p).map(t => ({ k: t.id, t: t.title, s: t.start, e: t.end || "", a: t.area }));
const recFor = t => local[viewing].items[t.id];
function state(t) {
  const r = recFor(t); if (r) return r.status === "hecho" ? "done" : r.status === "otro" ? "otro" : "no";
  return mins(t.start) <= nowMin() ? "due" : "todo";
}

/* ---------- ingreso ---------- */
setPersistence(auth, browserLocalPersistence).catch(() => { });
$("login-form").addEventListener("submit", async e => {
  e.preventDefault(); $("l-err").textContent = "";
  try { await signInWithEmailAndPassword(auth, $("l-email").value.trim().toLowerCase(), $("l-pass").value) }
  catch (err) {
    const c = err && err.code || "";
    $("l-err").textContent = c.includes("invalid") || c.includes("wrong") || c.includes("not-found") ? "Email o contraseña incorrectos." : c.includes("network") ? "Sin conexión. Probá de nuevo." : c.includes("too-many") ? "Demasiados intentos. Esperá unos minutos." : "No se pudo entrar (" + c + ").";
  }
});
function show(id) { ["login", "pick", "app"].forEach(x => $(x).hidden = x !== id) }
onAuthStateChanged(auth, async u => {
  unsubs.forEach(f => f()); unsubs = []; me = null;
  if (!u) { show("login"); return }
  uid = u.uid;
  let p = null;
  try { const m = await getDoc(doc(db, "members", uid)); p = m.exists() ? m.data().person : null } catch (e) { p = localStorage.getItem("midia-me") }
  if (!PEOPLE[p]) { show("pick"); return }
  enter(p);
});
document.querySelectorAll("[data-me]").forEach(b => b.onclick = async () => {
  const p = b.dataset.me;
  try { await setDoc(doc(db, "members", uid), { person: p, at: serverTimestamp() }) } catch (e) { return toast("No se pudo guardar: " + e.code) }
  enter(p);
});
function enter(p) {
  me = p; viewing = p; localStorage.setItem("midia-me", p); show("app");
  $("acct").textContent = `Entraste como ${PEOPLE[me]}.`;
  $("ver").textContent = "Mi día · versión " + VERSION;
  start(); go(view);
}
$("logout").onclick = () => { localStorage.removeItem("midia-me"); signOut(auth) };

/* ---------- datos ---------- */
function start() {
  render();
  unsubs.push(onSnapshot(collection(db, "events"), s => {
    events = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(e => e && e.title); eventsReady = true;
    syncPlan(); render();
  }, e => toast("No se pudo leer el calendario: " + e.code)));
  const ms = new Date(now.getFullYear(), now.getMonth(), 1), w = new Date(now); w.setDate(w.getDate() - 6);
  unsubs.push(onSnapshot(query(collection(db, "dias"), where("date", ">=", ymd(w < ms ? w : ms))), s => {
    days = {}; s.docs.forEach(d => { const x = d.data(); if (x && PEOPLE[x.person]) days[d.id] = x });
    ["patricio", "cynthia"].forEach(p => { const d = days[today + "_" + p]; if (d && !pending[p]) { local[p].items = clone(d.items); local[p].extra = Array.isArray(d.extra) ? clone(d.extra) : [] } });
    if (!s.metadata.fromCache) { daysReady = true; syncPlan() }
    render();
  }, e => toast("No se pudieron leer los registros: " + e.code)));
  ["patricio", "cynthia"].forEach(p => unsubs.push(onSnapshot(doc(db, "users", p), d => { settings[p] = { ...DEF_SET, ...(d.exists() ? d.data() : {}) }; if (view === "ajustes") renderSettings() })));
  unsubs.push(onSnapshot(doc(db, "config", "vapidPublic"), d => { vapidKey = d.exists() ? d.data().key : null; if (view === "ajustes") renderSettings() }));
}

let pending = {}, chain = Promise.resolve();
function persist(p) {
  pending[p] = true;
  if (!daysReady) return;
  const body = { date: today, person: p, planned: planOf(p), items: clone(local[p].items), extra: clone(local[p].extra || []) };
  chain = chain.then(() => setDoc(doc(db, "dias", today + "_" + p), body)).then(() => { pending[p] = false }).catch(e => { pending[p] = false; toast("No se pudo guardar: " + e.code) });
}
function syncPlan() {
  if (!daysReady || !eventsReady || !me) return;
  const d = days[today + "_" + me];
  if (pending[me] || !d || JSON.stringify(d.planned || []) !== JSON.stringify(planOf(me))) persist(me);
}
function save(t, status, at) {
  if (viewing !== me) return toast("Solo podés marcar tu propia agenda.");
  local[me].items[t.id] = { status, at, title: t.title, planned: t.start, area: t.area, savedAt: new Date().toISOString() };
  render(); persist(me);
}
function removeRec(t) { delete local[me].items[t.id]; render(); persist(me) }
function saveOther(t, did, from, to, area) {
  if (viewing !== me) return toast("Solo podés marcar tu propia agenda.");
  local[me].items[t.id] = { status: "otro", did, from, to, area, title: t.title, planned: t.start, savedAt: new Date().toISOString() };
  render(); persist(me);
}
function saveExtra(x) {
  const ex = (local[me].extra || []).filter(e => e.id !== x.id);
  ex.push(x); ex.sort((a, b) => a.from.localeCompare(b.from)); local[me].extra = ex; render(); persist(me);
}
function removeExtra(id) { local[me].extra = (local[me].extra || []).filter(e => e.id !== id); render(); persist(me) }

/* ---------- render: cabecera + hoy ---------- */
function render() {
  if (!me) return;
  document.body.className = viewing;
  $("date").textContent = DAYS[now.getDay()] + " " + now.getDate() + "/" + (now.getMonth() + 1);
  ["patricio", "cynthia"].forEach(p => $("p-" + p).setAttribute("aria-pressed", p === viewing));
  $("hero").classList.toggle("compact", view !== "hoy");
  if (view === "hoy") renderHoy();
  else if (view === "cal") { $("title").textContent = "Calendario"; $("sub").textContent = `${events.length} eventos cargados`; $("prog").style.width = "0"; renderCal() }
  else if (view === "mes") renderMonth();
  else { $("title").textContent = "Ajustes"; $("sub").textContent = PEOPLE[me]; $("prog").style.width = "0"; renderSettings(); if (swInfo === "comprobando…") checkSW() }
}

function renderHoy() {
  const list = tasksFor(viewing);
  const bd = events.filter(e => e.kind === "anual" && occurs(e, now));
  $("bday").innerHTML = bd.map(e => `<div class="bday">🎂 Hoy: ${esc(e.title)}</div>`).join("");
  const P = PARTS.find(x => x.id === part);
  $("title").textContent = P.name + (part === curPart().id ? " · ahora" : "");
  $("tabs").innerHTML = PARTS.map(x => { const n = list.filter(t => partOf(t) === x.id); const d = n.filter(recFor).length; return `<button role="tab" data-part="${x.id}" aria-selected="${x.id === part}">${x.name}<small>${d}/${n.length}</small></button>` }).join("");
  $("areas").innerHTML = AREAS.map(a => { const all = list.filter(t => t.area === a.id); const d = all.filter(t => { const r = recFor(t); return r && r.status === "hecho" }).length; return `<button class="area" style="--ac:${a.c}" data-area="${a.id}" aria-pressed="${areaFilter === a.id}"><b>${a.name}</b><span>${d}<small>/${all.length} hoy</small></span></button>` }).join("");
  document.querySelectorAll("#mode button").forEach(b => b.setAttribute("aria-pressed", b.dataset.mode === mode));
  $("lista-wrap").hidden = mode !== "lista"; $("pvr-wrap").hidden = mode !== "pvr";
  ["tabs", "areas"].forEach(id => $(id).hidden = mode !== "lista");
  if (!eventsReady) { $("list").innerHTML = '<div class="empty">Cargando…</div>'; return }
  if (!events.length) { $("list").innerHTML = `<div class="empty">Todavía no hay eventos.<br><button class="btn-main" id="seed">Cargar nuestra rutina actual</button></div>`; $("sub").textContent = "Calendario vacío"; renderHist(); return }
  const items = list.filter(t => partOf(t) === part && (!areaFilter || t.area === areaFilter));
  const extras = (local[viewing].extra || []).filter(x => partOf({ start: x.from }) === part && (!areaFilter || x.area === areaFilter));
  const done = items.filter(recFor).length, pend = items.filter(t => state(t) === "due").length;
  $("prog").style.width = (items.length ? done / items.length * 100 : 0) + "%";
  $("sub").textContent = items.length ? `${done} de ${items.length} marcadas` + (pend ? ` · ${pend} esperando tu check` : "") : "Nada agendado en esta franja";
  const ro = viewing !== me;
  const rows = items.map(t => {
    const s = state(t), r = recFor(t), a = areaOf(t.area);
    let stamp = "";
    if (s === "done") { const late = mins(r.at) - mins(t.start); stamp = `<span class="stamp">${esc(r.at)}${late >= 15 ? " +" + late + "'" : ""}</span>` }
    else if (s === "no") stamp = '<span class="stamp">No</span>';
    else if (s === "otro") stamp = `<span class="stamp">↺ ${esc(r.did)}</span>`;
    else if (s === "due") stamp = '<span class="stamp">¿Lo hiciste?</span>';
    return { k: t.start, h: `<div class="row ${s}${ro ? " ro" : ""}"><div class="t">${esc(t.start)}<small>${esc(t.end || "")}</small></div>
    <button class="box" data-check="${esc(t.id)}" aria-label="Marcar ${esc(t.title)}"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>
    <button class="what" data-open="${esc(t.id)}"><b>${esc(t.title)}</b><span class="tag" style="--ac:${a.c}">${a.name}${t.owner === "familia" ? " · Los dos" : ""}</span></button>${stamp}</div>` };
  }).concat(extras.map(x => {
    const a = areaOf(x.area);
    return { k: x.from, h: `<div class="row extra${ro ? " ro" : ""}"><div class="t">${esc(x.from)}<small>${esc(x.to)}</small></div><button class="box" data-xedit="${esc(x.id)}" aria-label="Editar ${esc(x.t)}">+</button><button class="what" data-xedit="${esc(x.id)}"><b>${esc(x.t)}</b><span class="tag" style="--ac:${a.c}">${a.name} · no planificado</span></button><span></span></div>` };
  })).sort((p, q) => p.k.localeCompare(q.k));
  $("list").innerHTML = rows.length ? rows.map(o => o.h).join("") : `<div class="empty">${areaFilter ? "Nada de esta área en la franja. Tocá el bloque otra vez para ver todo." : "Nada agendado en esta franja."}</div>`;
  const ci = PARTS.findIndex(x => x.id === curPart().id);
  const prev = list.filter(t => PARTS.findIndex(x => x.id === partOf(t)) < ci && !recFor(t));
  const al = $("alert");
  if (prev.length && part === curPart().id && !ro) { al.classList.add("on"); al.textContent = `Te quedaron ${prev.length} sin marcar de antes. ¿Las hiciste? Tocá para revisarlas.`; al.dataset.part = partOf(prev[0]) } else al.classList.remove("on");
  $("viewing").textContent = ro ? `Estás viendo la agenda de ${PEOPLE[viewing]}. Solo la puede marcar quien es dueño o dueña.` : "";
  if (mode === "pvr") renderPvr();
  renderHist(); drawArc();
}

/* ---------- plan vs. real ---------- */
function lanes(blocks) {
  // reparte bloques superpuestos en columnas
  blocks.sort((a, b) => a.s - b.s || b.e - a.e);
  let cluster = [], cEnd = -1;
  const flush = () => { const n = Math.max(1, ...cluster.map(b => b.lane + 1)); cluster.forEach(b => b.n = n); cluster = [] };
  for (const b of blocks) {
    if (b.s >= cEnd) { flush(); cEnd = -1 }
    const used = new Set(cluster.filter(c => c.e > b.s).map(c => c.lane));
    let l = 0; while (used.has(l)) l++;
    b.lane = l; cluster.push(b); cEnd = Math.max(cEnd, b.e);
  }
  flush(); return blocks;
}
function renderPvr() {
  const date = pvDate || today, x = dayData(viewing, date), dt = new Date(date + "T12:00:00");
  const oldest = new Date(now); oldest.setDate(oldest.getDate() - 6);
  $("pv-day").textContent = (date === today ? "Hoy · " : "") + DAYS[dt.getDay()] + " " + dt.getDate() + "/" + (dt.getMonth() + 1);
  $("pv-next").disabled = date >= today; $("pv-prev").disabled = date <= ymd(oldest);
  if (!x) { $("pvr").innerHTML = '<div class="empty">No hay registros de ese día.</div>'; $("pv-kpis").innerHTML = ""; return }
  const it = x.items || {}, extra = x.extra || [];
  const endOf = p => { const e = p.e || (events.find(v => v.id === p.k) || {}).end; return e && mins(e) > mins(p.s) ? mins(e) : mins(p.s) + 30 };
  const plan = x.planned.map(p => { const r = it[p.k]; return { s: mins(p.s), e: endOf(p), t: p.t, a: p.a || "rutina", k: p.k, cls: !r ? (date === today && mins(p.s) > nowMin() ? "" : "miss") : r.status === "hecho" ? "done" : r.status === "otro" ? "otro miss" : "miss" } });
  const real = [];
  x.planned.forEach(p => {
    const r = it[p.k]; if (!r) return;
    if (r.status === "hecho" && r.at) { const d = endOf(p) - mins(p.s), st = mins(r.at); real.push({ s: st, e: st + d, t: p.t, a: p.a || "rutina", k: p.k, cls: "done", sub: "hecho " + r.at }) }
    if (r.status === "otro" && r.from) real.push({ s: mins(r.from), e: Math.max(mins(r.to || r.from), mins(r.from) + 15), t: r.did, a: r.area || p.a || "rutina", k: p.k, cls: "otro", sub: "en vez de " + p.t });
  });
  extra.forEach(v => real.push({ s: mins(v.from), e: Math.max(mins(v.to), mins(v.from) + 15), t: v.t, a: v.area, x: v.id, cls: "real-extra", sub: "no planificado" }));
  const planMin = plan.reduce((a, b) => a + b.e - b.s, 0);
  const doneMin = plan.filter(b => b.cls === "done").reduce((a, b) => a + b.e - b.s, 0);
  const otherMin = real.filter(b => b.cls !== "done").reduce((a, b) => a + b.e - b.s, 0);
  const h = m => m >= 60 ? (Math.floor(m / 60) + "h" + (m % 60 ? " " + m % 60 + "'" : "")) : m + "'";
  $("pv-kpis").innerHTML = `<div><b>${h(planMin)}</b><span>planificado</span></div><div><b>${planMin ? Math.round(doneMin / planMin * 100) : 0}%</b><span>del plan cumplido</span></div><div><b>${h(otherMin)}</b><span>en otras cosas</span></div>`;
  const all = plan.concat(real);
  const from = Math.min(5 * 60, ...all.map(b => Math.floor(b.s / 60) * 60)), to = Math.max(22 * 60, ...all.map(b => Math.ceil(b.e / 60) * 60));
  const PX = 1.1, H = (to - from) * PX;
  const place = (arr, side) => lanes(arr).map(b => {
    const top = (b.s - from) * PX, ht = Math.max(22, (b.e - b.s) * PX - 2), w = 100 / b.n, a = areaOf(b.a);
    const left = `calc(40px + ${side} * (100% - 40px)/2 + (100% - 40px)/2 * ${b.lane * w / 100} + 2px)`, width = `calc((100% - 40px)/2 * ${w / 100} - 4px)`;
    const attr = b.x ? `data-xedit="${esc(b.x)}"` : `data-pv="${esc(b.k)}"`;
    return `<button class="blk ${b.cls}" ${attr} style="--ac:${a.c};top:${top}px;height:${ht}px;left:${left};width:${width}"><b>${esc(b.t)}</b>${ht > 34 ? `<small>${esc(b.sub || (pad(Math.floor(b.s / 60)) + ":" + pad(b.s % 60)))}</small>` : ""}</button>`;
  }).join("");
  let hours = ""; for (let m = from; m <= to; m += 60) hours += `<div class="hr" style="top:${(m - from) * PX}px">${pad(m / 60)}</div>`;
  const nowLine = date === today && nowMin() >= from && nowMin() <= to ? `<div class="now" style="top:${(nowMin() - from) * PX}px"></div>` : "";
  $("pvr").innerHTML = `<div class="hd"><span></span><span>Planificado</span><span>Lo que hice</span></div><div class="body" style="height:${H + 8}px"><div class="mid"></div>${hours}${nowLine}${place(plan, 0)}${place(real, 1)}</div>`;
}

function drawArc() {
  const s = $("arc"), W = s.clientWidth, H = s.clientHeight; if (!W || !H) return;
  const k = Math.max(0, Math.min(1, (nowMin() - 300) / 960)), cx = W / 2, r = Math.min(W / 2 - 16, H - 22), by = H - 8;
  const ang = Math.PI * (1 - k), x = cx + r * Math.cos(ang), y = by - r * Math.sin(ang), night = curPart().id === "noche";
  s.innerHTML = `<path d="M${cx - r} ${by}A${r} ${r} 0 0 1 ${cx + r} ${by}" fill="none" stroke="currentColor" stroke-opacity=".35" stroke-width="2" stroke-dasharray="4 6"/>
  <path d="M${cx - r} ${by}A${r} ${r} 0 0 1 ${x} ${y}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
  <line x1="8" x2="${W - 8}" y1="${by}" y2="${by}" stroke="currentColor" stroke-opacity=".4"/>
  <circle cx="${x}" cy="${y}" r="${night ? 11 : 15}" fill="${night ? "#f3f0dc" : "#fff6d6"}" stroke="${night ? "none" : "#ffb02e"}" stroke-width="4"/>
  ${night ? `<circle cx="${x + 5}" cy="${y - 4}" r="9" fill="var(--sky2)"/>` : ""}
  <text x="${x}" y="${Math.max(14, y - 22)}" text-anchor="middle" font-family="Barlow Condensed" font-weight="700" font-size="17" fill="currentColor">${hm(now)}</text>`;
}

function dayData(p, d) {
  if (d === today) return eventsReady ? { planned: planOf(p), items: local[p].items, extra: local[p].extra || [] } : null;
  const x = days[d + "_" + p]; return x && Array.isArray(x.planned) && x.planned.length ? x : null;
}
function renderHist() {
  const out = [];
  for (let i = 0; i < 7; i++) {
    const dt = new Date(now); dt.setDate(dt.getDate() - i); const d = ymd(dt), x = dayData(viewing, d); if (!x || !x.planned.length) continue;
    const it = x.items || {}, rs = x.planned.map(p => ({ p, r: it[p.k] })), ok = rs.filter(o => o.r && o.r.status === "hecho").length;
    out.push(`<div class="day"><h3><span>${DAYS[dt.getDay()]} ${dt.getDate()}/${dt.getMonth() + 1}</span><span>${ok} de ${rs.length}</span></h3><ul>${rs.map(({ p, r }) => {
      const late = r && r.status === "hecho" && r.at ? mins(r.at) - mins(p.s) : 0;
      const st = !r ? "sin marcar" : r.status === "hecho" ? "✓ " + esc(r.at) + (late >= 15 ? " (+" + late + "')" : "") : r.status === "otro" ? "↺ " + esc(r.did) + " " + esc(r.from || "") + "–" + esc(r.to || "") : "✗ no";
      return `<li><span>${esc(p.t)}</span><span class="${late >= 15 || !r ? "late" : ""}">${st} · plan ${esc(p.s)}</span></li>`
    }).join("")}${(x.extra || []).map(v => `<li><span>+ ${esc(v.t)}</span><span>no planificado · ${esc(v.from)}–${esc(v.to)}</span></li>`).join("")}</ul></div>`);
  }
  $("hist").innerHTML = out.length ? out.join("") : `<p class="note">Todavía no hay registros de ${PEOPLE[viewing]}.</p>`;
}

/* ---------- mes ---------- */
function heat(p) { return p == null ? "var(--paper)" : p >= .8 ? "color-mix(in srgb,var(--ok) 85%,var(--paper))" : p >= .5 ? "color-mix(in srgb,var(--ok) 45%,var(--paper))" : p > 0 ? "color-mix(in srgb,var(--due) 45%,var(--paper))" : "color-mix(in srgb,var(--no) 30%,var(--paper))" }
function renderMonth() {
  const y = now.getFullYear(), m = now.getMonth(), last = new Date(y, m + 1, 0).getDate();
  $("title").textContent = `Mi mes · ${MESES[m]}`; $("sub").textContent = PEOPLE[viewing]; $("prog").style.width = "0";
  let P = 0, H = 0, good = 0, counted = 0; const delays = [], hab = {}, per = [], ar = {}; AREAS.forEach(a => ar[a.id] = { p: 0, h: 0 });
  for (let i = 1; i <= last; i++) {
    const d = y + "-" + pad(m + 1) + "-" + pad(i), x = i <= now.getDate() ? dayData(viewing, d) : null;
    if (!x) { per.push(null); continue }
    let planned = x.planned;
    if (d === today) planned = planned.filter(p => mins(p.s) <= nowMin() || x.items[p.k]);
    if (!planned.length) { per.push(null); continue }
    const it = x.items || {}; let h = 0;
    planned.forEach(p => {
      const r = it[p.k], n = String(p.t).replace(/^[^\p{L}\p{N}]+/u, "").trim() || p.t, aid = (events.find(e => e.id === p.k) || {}).area || p.a || "rutina";
      const o = hab[n] = hab[n] || { p: 0, h: 0, a: aid }; o.p++; const A = ar[aid] || ar.rutina; A.p++;
      if (r && r.status === "hecho") { h++; o.h++; A.h++; if (r.at) { const dl = mins(r.at) - mins(p.s); if (dl > -180 && dl < 600) delays.push(dl) } }
    });
    const pct = h / planned.length; per.push(pct); P += planned.length; H += h; counted++; if (pct >= .8) good++;
  }
  let streak = 0; for (let i = now.getDate(); i >= 1; i--) { const v = per[i - 1]; if (v == null) break; if (v >= .8) streak++; else if (i !== now.getDate()) break }
  const pct = P ? Math.round(H / P * 100) : 0, avg = delays.length ? Math.round(delays.reduce((a, b) => a + b, 0) / delays.length) : null;
  const first = (new Date(y, m, 1).getDay() + 6) % 7, R = 56, C = 2 * Math.PI * R;
  const habs = Object.entries(hab).filter(([, o]) => o.p >= 2).sort((a, b) => b[1].h / b[1].p - a[1].h / a[1].p);
  $("m-body").innerHTML = counted ? `
  <div class="big">
    <svg class="ring" viewBox="0 0 132 132" role="img" aria-label="Cumplimiento del mes ${pct}%"><circle cx="66" cy="66" r="${R}" fill="none" stroke="var(--line)" stroke-width="12"/><circle cx="66" cy="66" r="${R}" fill="none" stroke="${pct >= 80 ? "var(--ok)" : pct >= 50 ? "var(--due)" : "var(--no)"}" stroke-width="12" stroke-linecap="round" stroke-dasharray="${C * pct / 100} ${C}" transform="rotate(-90 66 66)"/><text x="66" y="72" text-anchor="middle" font-family="Barlow Condensed" font-weight="700" font-size="34" fill="currentColor">${pct}%</text></svg>
    <div class="kpis">
      <div class="kpi"><b>${H} / ${P}</b><span>hábitos hechos</span></div>
      <div class="kpi"><b>${good} de ${counted}</b><span>días al 80% o más</span></div>
      <div class="kpi"><b>${streak} ${streak === 1 ? "día" : "días"}</b><span>racha actual</span></div>
      <div class="kpi"><b>${avg == null ? "—" : (avg > 0 ? "+" : "") + avg + "'"}</b><span>demora promedio</span></div>
    </div>
  </div>
  <h2>Por área</h2>
  <div class="areas">${AREAS.map(a => { const o = ar[a.id]; return `<div class="area" style="--ac:${a.c}"><b>${a.name}</b><span>${o.p ? Math.round(o.h / o.p * 100) + "%" : "—"}<small> ${o.h}/${o.p}</small></span></div>` }).join("")}</div>
  <h2>Día por día</h2>
  <div class="calg">${["L", "M", "M", "J", "V", "S", "D"].map(d => `<div class="h">${d}</div>`).join("")}${"<div></div>".repeat(first)}${per.map((v, i) => `<div class="d${i + 1 === now.getDate() ? " today" : ""}${i + 1 > now.getDate() ? " fut" : ""}" style="background:${heat(v)}">${i + 1}${v != null ? `<small>${Math.round(v * 100)}%</small>` : ""}</div>`).join("")}</div>
  <div class="legend"><span><i style="background:${heat(.9)}"></i>80% o más</span><span><i style="background:${heat(.6)}"></i>50–79%</span><span><i style="background:${heat(.2)}"></i>menos de 50%</span><span><i style="background:${heat(null)};border:1px solid var(--line)"></i>sin datos</span></div>
  <h2>Hábito por hábito</h2>
  <div class="hab">${habs.length ? habs.map(([n, o]) => { const q = o.h / o.p; return `<div class="hrow" style="--ac:${areaOf(o.a).c}"><div><span>${esc(n)}</span><span>${o.h}/${o.p} · ${Math.round(q * 100)}%</span></div><div class="m"><i style="width:${q * 100}%;background:${q >= .8 ? "var(--ok)" : q >= .5 ? "var(--due)" : "var(--no)"}"></i></div></div>` }).join("") : '<p class="note">Hacen falta al menos 2 días de registros.</p>'}</div>
  <p class="note">Lo que no se marca cuenta como no hecho. Los días antes de empezar a usar la app figuran "sin datos".</p>`
    : `<p class="note" style="margin-top:24px">Todavía no hay días registrados este mes para ${PEOPLE[viewing]}. A medida que marquen, acá van a ver el avance.</p>`;
}

/* ---------- calendario ---------- */
function evWhen(e) {
  if (e.kind === "anual") { const [mm, dd] = (e.md || "01-01").split("-"); return `Cumpleaños · ${+dd} de ${MESES[+mm - 1]}` }
  if (e.kind === "unico") { const d = new Date((e.date || today) + "T12:00:00"); return `${DAYS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}` }
  const ds = (e.days || []).slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  if (ds.length === 7) return "Todos los días";
  if (ds.join() === "1,2,3,4,5") return "Lunes a viernes";
  if (ds.join() === "6,0") return "Fines de semana";
  return ds.map(d => DL[d]).join(" ");
}
const ownerName = k => (OWNERS.find(o => o[0] === k) || ["", ""])[1];
function renderCal() {
  $("owner-chips").innerHTML = [["todos", "Todos"], ...OWNERS].map(([k, n]) => `<button data-owner="${k}" aria-pressed="${ownerFilter === k}">${n}</button>`).join("");
  document.querySelectorAll("#cal-mode button").forEach(b => b.setAttribute("aria-pressed", b.dataset.cm === calMode));
  $("cal-list").hidden = calMode !== "eventos"; $("ag").hidden = calMode === "eventos";
  if (calMode !== "eventos") { if (eventsReady) renderAgenda(); return }
  if (!eventsReady) { $("cal-list").innerHTML = '<div class="empty">Cargando…</div>'; return }
  if (!events.length) { $("cal-list").innerHTML = `<div class="empty">Todavía no hay eventos.<br><button class="btn-main" id="seed">Cargar nuestra rutina actual</button></div>`; return }
  const evs = events.filter(e => ownerFilter === "todos" || e.owner === ownerFilter);
  const bdays = evs.filter(e => e.kind === "anual").sort((a, b) => (a.md || "").localeCompare(b.md || ""));
  const item = e => `<button class="ev" data-edit="${esc(e.id)}"><span class="tm">${e.kind === "anual" ? "🎂" : esc(e.start || "")}</span><span><b>${esc(e.title)}</b><span>${esc(evWhen(e))}${e.end ? " · hasta " + esc(e.end) : ""}</span></span><span class="own ${esc(e.owner)}">${esc(ownerName(e.owner))}</span></button>`;
  $("cal-list").innerHTML = AREAS.map(a => {
    const g = evs.filter(e => e.kind !== "anual" && e.area === a.id).sort((x, y) => (x.start || "").localeCompare(y.start || ""));
    return g.length ? `<div class="grp" style="--ac:${a.c}"><h3>${a.name}</h3>${g.map(item).join("")}</div>` : "";
  }).join("") + (bdays.length ? `<div class="grp" style="--ac:#e8a33d"><h3>Cumpleaños</h3>${bdays.map(item).join("")}</div>` : "");
}

/* ---------- agenda: semana, mes, trimestre ---------- */
const agFilter = e => ownerFilter === "todos" || e.owner === ownerFilter || (ownerFilter !== "familia" && e.owner === "familia");
const eventsOn = d => events.filter(e => agFilter(e) && occurs(e, d)).sort((a, b) => (a.kind === "anual" ? "" : a.start || "").localeCompare(b.kind === "anual" ? "" : b.start || ""));
const monday = d => { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return x };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x };
const special = e => e.kind === "anual" || e.kind === "unico";
function renderAgenda() {
  if (calMode === "semana") renderWeek(); else if (calMode === "mes") renderMonthAg(); else renderQuarter();
  renderAgDay();
}
function renderWeek() {
  const m = monday(calRef), dd = [...Array(7)].map((_, i) => addDays(m, i)), e6 = dd[6];
  $("ag-title").textContent = `${m.getDate()}/${m.getMonth() + 1} – ${e6.getDate()}/${e6.getMonth() + 1}`;
  if (!calSel || !dd.some(d => ymd(d) === calSel)) calSel = dd.some(d => ymd(d) === today) ? today : ymd(m);
  const timed = dd.map(d => eventsOn(d).filter(e => e.kind !== "anual" && e.start));
  const all = timed.flat(), from = Math.min(5 * 60, ...all.map(e => Math.floor(mins(e.start) / 60) * 60)), to = Math.max(22 * 60, ...all.map(e => Math.ceil(mins(e.end || e.start) / 60) * 60 + 30));
  const PX = .62, colW = "(100% - 32px)/7";
  let hours = ""; for (let t = from; t <= to; t += 60) hours += `<div class="hr" style="top:${(t - from) * PX}px">${pad(t / 60)}</div>`;
  const cols = dd.map((d, i) => `<div class="col" style="left:calc(32px + ${colW} * ${i})"></div>`).join("");
  const blocks = timed.map((list, i) => lanes(list.map(e => ({ s: mins(e.start), e: e.end && mins(e.end) > mins(e.start) ? mins(e.end) : mins(e.start) + 30, ev: e }))).map(b => {
    const top = (b.s - from) * PX, ht = Math.max(8, (b.e - b.s) * PX - 1), w = 1 / b.n, a = areaOf(b.ev.area);
    return `<button class="b" data-edit="${esc(b.ev.id)}" title="${esc(b.ev.title)}" style="--ac:${a.c};top:${top}px;height:${ht}px;left:calc(32px + ${colW} * ${i} + ${colW} * ${b.lane * w} + 1px);width:calc(${colW} * ${w} - 2px)">${ht >= 18 ? `<span>${esc(b.ev.title.replace(/^[^\p{L}\p{N}]+/u, ""))}</span>` : ""}</button>`;
  }).join("")).join("");
  const nowL = dd.some(d => ymd(d) === today) && nowMin() >= from && nowMin() <= to ? `<div class="now" style="top:${(nowMin() - from) * PX}px;left:calc(32px + ${colW} * ${(now.getDay() + 6) % 7});width:calc(${colW})"></div>` : "";
  $("ag-body").innerHTML = `<div class="wk pvr"><div class="hd"><span></span>${dd.map(d => `<button data-agd="${ymd(d)}" class="${ymd(d) === today ? "today" : ""}${ymd(d) === calSel ? " sel" : ""}">${DL[d.getDay()]}<b>${d.getDate()}</b></button>`).join("")}</div><div class="body" style="height:${(to - from) * PX + 6}px">${hours}${cols}${nowL}${blocks}</div></div>
  <div class="legend">${AREAS.map(a => `<span><i style="background:${a.c}"></i>${a.name}</span>`).join("")}</div>`;
}
function renderMonthAg() {
  const y = calRef.getFullYear(), mo = calRef.getMonth(), first = new Date(y, mo, 1, 12), start = monday(first), last = new Date(y, mo + 1, 0, 12);
  $("ag-title").textContent = MESES[mo].replace(/^./, c => c.toUpperCase()) + " " + y;
  if (!calSel || calSel.slice(0, 7) !== ymd(first).slice(0, 7)) calSel = today.slice(0, 7) === ymd(first).slice(0, 7) ? today : ymd(first);
  const cells = [];
  for (let d = start; d <= last || d.getDay() !== 1; d = addDays(d, 1)) {
    const evs = eventsOn(d), timed = evs.filter(e => e.kind !== "anual" && e.start), sp = evs.filter(special);
    const tot = {}; let sum = 0; timed.forEach(e => { const m = (e.end && mins(e.end) > mins(e.start) ? mins(e.end) : mins(e.start) + 30) - mins(e.start); tot[e.area] = (tot[e.area] || 0) + m; sum += m });
    const bars = AREAS.filter(a => tot[a.id]).map(a => `<i style="width:${tot[a.id] / sum * 100}%;background:${a.c}"></i>`).join("");
    cells.push(`<button data-agd="${ymd(d)}" class="${d.getMonth() !== mo ? "out" : ""}${ymd(d) === today ? " today" : ""}${ymd(d) === calSel ? " sel" : ""}"><b>${d.getDate()}</b><span class="bars">${bars}</span>${sp.length ? `<span class="ic">${sp.map(e => (e.kind === "anual" ? "🎂 " : "★ ") + esc(e.title)).join(" ")}</span>` : `<small>${timed.length || ""}</small>`}</button>`);
  }
  $("ag-body").innerHTML = `<div class="mg">${["L", "M", "M", "J", "V", "S", "D"].map(d => `<div class="h">${d}</div>`).join("")}${cells.join("")}</div>
  <div class="legend">${AREAS.map(a => `<span><i style="background:${a.c}"></i>${a.name}</span>`).join("")}<span>🎂 cumpleaños</span><span>★ evento puntual</span></div>
  <p class="note">La barra de cada día muestra cómo se reparte el tiempo planificado entre las 4 áreas.</p>`;
}
function renderQuarter() {
  const y = calRef.getFullYear(), q = Math.floor(calRef.getMonth() / 3), m0 = q * 3;
  $("ag-title").textContent = `${MESES[m0].slice(0, 3)}–${MESES[m0 + 2].slice(0, 3)} ${y}`.replace(/^./, c => c.toUpperCase());
  const qs = ymd(new Date(y, m0, 1, 12)), qe = ymd(new Date(y, m0 + 3, 0, 12));
  if (!calSel || calSel < qs || calSel > qe) calSel = today >= qs && today <= qe ? today : qs;
  const keys = [];
  const months = [0, 1, 2].map(k => {
    const mo = m0 + k, f = new Date(y, mo, 1, 12), n = new Date(y, mo + 1, 0).getDate(), lead = (f.getDay() + 6) % 7;
    let g = ["L", "M", "M", "J", "V", "S", "D"].map(d => `<span>${d}</span>`).join("") + "<span></span>".repeat(lead);
    for (let i = 1; i <= n; i++) {
      const d = new Date(y, mo, i, 12), sp = eventsOn(d).filter(special);
      sp.forEach(e => keys.push({ d, e }));
      g += `<button data-agd="${ymd(d)}" class="${sp.length ? "sp" : ""}${ymd(d) === today ? " today" : ""}${ymd(d) === calSel ? " sel" : ""}">${i}</button>`;
    }
    return `<div class="qm"><h4>${MESES[mo]}</h4><div class="g">${g}</div></div>`;
  });
  $("ag-body").innerHTML = `<div class="qt">${months.join("")}</div>
  <div class="keys"><h2>Fechas clave del trimestre</h2>${keys.length ? keys.map(({ d, e }) => `<button class="k" data-edit="${esc(e.id)}"><span class="d">${DAYS[d.getDay()].slice(0, 3)} ${d.getDate()}/${d.getMonth() + 1}</span><span><b>${e.kind === "anual" ? "🎂 " : "★ "}${esc(e.title)}</b></span><span class="own ${esc(e.owner)}">${esc(ownerName(e.owner))}</span></button>`).join("") : '<p class="note">No hay cumpleaños ni eventos puntuales cargados en este trimestre. Agregalos con "+ Nuevo" eligiendo "Una vez" o "Cumpleaños".</p>'}</div>`;
}
function renderAgDay() {
  const d = new Date(calSel + "T12:00:00"), evs = eventsOn(d);
  $("ag-day").innerHTML = `<div class="dayl"><h3>${(DAYS[d.getDay()] + " " + d.getDate() + " de " + MESES[d.getMonth()]).replace(/^./, c => c.toUpperCase())}</h3>${evs.length ? evs.map(e => `<button class="ev" data-edit="${esc(e.id)}"><span class="tm">${e.kind === "anual" ? "🎂" : esc(e.start || "")}</span><span><b>${esc(e.title)}</b><span class="tag" style="--ac:${areaOf(e.area).c}">${areaOf(e.area).name}${e.end ? " · hasta " + esc(e.end) : ""}</span></span><span class="own ${esc(e.owner)}">${esc(ownerName(e.owner))}</span></button>`).join("") : '<p class="note">Nada agendado este día.</p>'}</div>`;
}

function segHTML(id, opts, cur) { $(id).innerHTML = opts.map(([k, n, c]) => `<button type="button" data-v="${k}" aria-pressed="${k === cur}"${c ? ` style="--ac:${c}"` : ""}>${n}</button>`).join("") }
function openEvent(e) {
  editing = e ? clone(e) : { title: "", owner: me, area: "habito", kind: "semanal", days: [1, 2, 3, 4, 5], start: "07:00", end: "07:30", date: today, md: "" };
  if (e) editing.id = e.id;
  $("ev-t").textContent = e ? "Editar" : "Nuevo";
  $("ev-title").value = editing.title;
  $("ev-start").value = editing.start || ""; $("ev-end").value = editing.end || "";
  $("ev-date").value = editing.date || today;
  $("ev-md").value = editing.md ? now.getFullYear() + "-" + editing.md : "";
  $("ev-del").hidden = !e; $("ev-del").dataset.sure = ""; $("ev-del").textContent = "Borrar este evento";
  paintEvent(); $("evdlg").classList.add("on");
}
function paintEvent() {
  segHTML("ev-owner", OWNERS, editing.owner);
  segHTML("ev-area", AREAS.map(a => [a.id, a.name, a.c]), editing.area);
  segHTML("ev-kind", KINDS, editing.kind);
  $("ev-days").innerHTML = [1, 2, 3, 4, 5, 6, 0].map(d => `<button type="button" data-d="${d}" aria-pressed="${(editing.days || []).includes(d)}">${DL[d]}</button>`).join("");
  $("ev-days-wrap").hidden = editing.kind !== "semanal";
  $("ev-date-wrap").hidden = editing.kind !== "unico";
  $("ev-md-wrap").hidden = editing.kind !== "anual";
  $("ev-time-wrap").hidden = editing.kind === "anual";
}
$("evdlg").addEventListener("click", e => {
  if (e.target.id === "evdlg") { $("evdlg").classList.remove("on"); return }
  const b = e.target.closest("button"); if (!b) return;
  const g = b.parentElement.id;
  if (g === "ev-owner") editing.owner = b.dataset.v;
  else if (g === "ev-area") editing.area = b.dataset.v;
  else if (g === "ev-kind") editing.kind = b.dataset.v;
  else if (g === "ev-days") { const d = +b.dataset.d, s = new Set(editing.days || []); s.has(d) ? s.delete(d) : s.add(d); editing.days = [...s] }
  else return;
  editing.title = $("ev-title").value; paintEvent();
});
$("ev-cancel").onclick = () => $("evdlg").classList.remove("on");
$("ev-form").addEventListener("submit", async e => {
  e.preventDefault();
  const k = editing.kind;
  const x = {
    title: $("ev-title").value.trim(), owner: editing.owner, area: editing.area, kind: k, active: true,
    days: k === "semanal" ? (editing.days || []).slice().sort() : [],
    date: k === "unico" ? $("ev-date").value : "",
    md: k === "anual" ? ($("ev-md").value || "").slice(5) : "",
    start: k === "anual" ? "" : $("ev-start").value, end: k === "anual" ? "" : $("ev-end").value,
    updatedBy: me, updatedAt: serverTimestamp()
  };
  if (!x.title) return toast("Ponele un nombre.");
  if (k === "semanal" && !x.days.length) return toast("Elegí al menos un día.");
  if (k === "unico" && !x.date) return toast("Elegí la fecha.");
  if (k === "anual" && !x.md) return toast("Elegí la fecha del cumpleaños.");
  if (k !== "anual" && !x.start) return toast("Poné la hora de inicio.");
  if (x.end && x.end <= x.start) x.end = "";
  try {
    if (editing.id) await setDoc(doc(db, "events", editing.id), x, { merge: true });
    else await addDoc(collection(db, "events"), { ...x, createdBy: me, createdAt: serverTimestamp() });
    $("evdlg").classList.remove("on"); toast("Guardado.");
  } catch (err) { toast("No se pudo guardar: " + err.code) }
});
$("ev-del").onclick = async () => {
  if (!editing || !editing.id) return;
  const b = $("ev-del");
  if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Tocá de nuevo para borrar"; return }
  try { await deleteDoc(doc(db, "events", editing.id)); $("evdlg").classList.remove("on"); toast("Borrado.") } catch (err) { toast("No se pudo borrar: " + err.code) }
};

/* ---------- rutina inicial ---------- */
const D = [0, 1, 2, 3, 4, 5, 6], LV = [1, 2, 3, 4, 5], FS = [0, 6];
const SEED = [
  ["patricio", "Leer", "habito", D, "05:00", "05:30"], ["patricio", "Capacitarme con incubadora", "proposito", LV, "05:30", "06:00"], ["patricio", "Capacitarme con incubadora", "proposito", FS, "05:30", "06:30"],
  ["patricio", "Preparar todo para salir", "rutina", LV, "06:00", "06:30"], ["patricio", "Bañarme", "rutina", D, "06:30", "07:00"], ["patricio", "💼 Georgalos", "trabajo", LV, "07:00", "13:00"],
  ["patricio", "📈 Inversiones", "proposito", LV, "13:30", "14:00"], ["patricio", "👩‍💻 Home Office Ecommerce", "trabajo", [1, 3, 5], "14:00", "16:00"], ["patricio", "⚽️ Personalizado Tino", "rutina", [1, 3, 4, 5], "17:00", "18:00"],
  ["patricio", "📚 Tino Deporte Cole", "rutina", [2], "17:00", "18:00"], ["patricio", "⚽️ Fútbol Camba Tino", "rutina", [1, 3, 5], "18:00", "19:30"], ["patricio", "⚽️ Fútbol Escuelita Tino", "rutina", [2], "19:00", "20:00"],
  ["patricio", "🙇 Priming", "habito", D, "20:00", "20:30"], ["patricio", "🛁 Baño Tino y leer", "rutina", D, "20:30", "21:00"],
  ["familia", "Desayunar", "rutina", LV, "06:00", "06:30"], ["familia", "Desayunar", "rutina", FS, "07:00", "07:30"], ["familia", "🍽️ Almorzar", "rutina", D, "13:00", "13:30"],
  ["familia", "🍽️ Merendar", "rutina", D, "16:00", "16:30"], ["familia", "🍽️ Cenar", "rutina", D, "19:30", "20:00"], ["familia", "📊 Planilla de ingresos", "proposito", [6], "14:00", "15:00"],
  ["cynthia", "✨ Conectar con Dios (mañana)", "habito", D, "05:00", "05:05"], ["cynthia", "🛀 Baño", "rutina", D, "05:30", "06:00"], ["cynthia", "📔 Dar Gracias", "habito", D, "06:00", "06:30"],
  ["cynthia", "Llevar niños cole & jardín", "rutina", [1], "06:30", "07:00"], ["cynthia", "📖 Leer", "habito", D, "07:00", "07:30"], ["cynthia", "💪 Entrenar", "habito", LV, "07:30", "08:00"],
  ["cynthia", "🧘 Pilates", "habito", [1], "08:00", "09:00"], ["cynthia", "🏋️ Entrenamiento", "habito", [2], "08:00", "09:00"], ["cynthia", "🧠 Capacitarme", "proposito", D, "09:00", "09:30"],
  ["cynthia", "✍️ Escribir mis metas", "habito", D, "09:30", "10:00"], ["cynthia", "👩‍💻 Crear dinero (mañana)", "trabajo", LV, "10:00", "11:30"], ["cynthia", "🤍 Curso Bioterapia", "proposito", [6], "10:00", "13:00"],
  ["cynthia", "🪐 Crear con códigos", "habito", LV, "11:30", "11:45"], ["cynthia", "Buscar niños cole & jardín", "rutina", [1, 2], "12:00", "13:00"], ["cynthia", "Cocinar", "rutina", D, "13:00", "13:30"],
  ["cynthia", "✨ Conectar con Dios (mediodía)", "habito", D, "13:30", "13:35"], ["cynthia", "👩‍💻 Crear dinero (tarde)", "trabajo", LV, "14:30", "16:00"], ["cynthia", "Llevar niños actividades", "rutina", [1, 3], "16:30", "17:00"],
  ["cynthia", "🩰 Danza Delfi", "rutina", [1], "17:30", "18:30"], ["cynthia", "🙇 Priming", "habito", D, "20:00", "20:30"], ["cynthia", "✨ Conectar con Dios (noche)", "habito", D, "20:30", "20:35"]
];
async function seed() {
  if (events.length) return;
  const b = writeBatch(db);
  SEED.forEach(([owner, title, area, ds, start, end]) => b.set(doc(collection(db, "events")), { owner, title, area, kind: "semanal", days: ds, start, end, date: "", md: "", active: true, createdBy: me, createdAt: serverTimestamp() }));
  try { await b.commit(); toast("Rutina cargada. Revisala en Calendario.") } catch (err) { toast("No se pudo cargar: " + err.code) }
}

/* ---------- ajustes y notificaciones ---------- */
const isStandalone = () => window.navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const hasPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
let pushMsg = "", swInfo = "comprobando…";
async function checkSW() {
  try {
    if (!("serviceWorker" in navigator)) { swInfo = "no disponible"; return }
    const r = await navigator.serviceWorker.getRegistration();
    swInfo = r ? (r.active ? "activo" : "instalándose") : "sin registrar";
    if (r && r.pushManager) { const sub = await r.pushManager.getSubscription(); swInfo += sub ? " · suscripción ok" : " · sin suscripción" }
  } catch (e) { swInfo = "error: " + e.message }
  if (view === "ajustes") renderSettings();
}
function renderSettings() {
  const s = settings[me];
  $("s-every").value = String(s.every); $("s-start").checked = !!s.atStart; $("s-after").checked = !!s.askAfter;
  $("s-qf").value = s.quietFrom; $("s-qt").value = s.quietTo;
  const subbed = !!localStorage.getItem("midia-sub");
  const perm = "Notification" in window ? Notification.permission : "no disponible";
  let msg;
  if (!isStandalone()) msg = "Estás usando Mi día desde Safari. Para recibir notificaciones agregala a la pantalla de inicio (Compartir → Agregar a inicio) y abrila desde ese ícono.";
  else if (!hasPush()) msg = "Este iPhone no soporta notificaciones web: hace falta iOS 16.4 o posterior (Configuración → General → Actualización de software).";
  else if (perm === "denied") msg = "El iPhone tiene bloqueadas las notificaciones de Mi día. Para habilitarlas: Configuración del iPhone → Notificaciones → Mi día → activá \"Permitir notificaciones\". Después volvé acá y tocá el botón.";
  else if (!vapidKey) msg = "El servicio de avisos todavía no está listo.";
  else msg = subbed ? "Este iPhone ya recibe notificaciones." : "Este iPhone todavía no recibe notificaciones.";
  $("push-state").textContent = pushMsg || msg;
  $("push-on").hidden = !(hasPush() && vapidKey);
  $("push-on").disabled = pushBusy;
  $("push-on").textContent = pushBusy ? "Activando…" : subbed ? "Volver a activar en este iPhone" : "Activar notificaciones en este iPhone";
  $("diag").textContent = `Diagnóstico: app instalada ${isStandalone() ? "sí" : "no"} · permiso ${perm} · servicio ${swInfo} · clave ${vapidKey ? "ok" : "falta"} · v${VERSION}`;
}
let setTimer;
function saveSettings() {
  clearTimeout(setTimer);
  setTimer = setTimeout(async () => {
    const s = { every: +$("s-every").value, atStart: $("s-start").checked, askAfter: $("s-after").checked, quietFrom: $("s-qf").value || "21:00", quietTo: $("s-qt").value || "07:00" };
    try { await setDoc(doc(db, "users", me), s, { merge: true }); toast("Ajustes guardados.") } catch (err) { toast("No se pudo guardar: " + err.code) }
  }, 500);
}
["s-every", "s-start", "s-after", "s-qf", "s-qt"].forEach(id => $(id).addEventListener("change", saveSettings));
function b64(s) { const p = "=".repeat((4 - s.length % 4) % 4), r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from([...r].map(c => c.charCodeAt(0))) }
async function sha(s) { const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("") }
let pushBusy = false;
const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what)), ms))]);
$("push-on").onclick = async () => {
  if (pushBusy) return;
  pushBusy = true; pushMsg = "Pidiendo permiso…"; renderSettings();
  try {
    let perm = Notification.permission;
    if (perm !== "granted") perm = await Notification.requestPermission();
    if (perm !== "granted") throw new Error(perm === "denied" ? "El iPhone bloqueó el permiso. Habilitalo en Configuración → Notificaciones → Mi día." : "No se aceptó el permiso. Probá de nuevo y tocá \"Permitir\".");
    pushMsg = "Conectando con el servicio de avisos…"; renderSettings();
    let reg = await navigator.serviceWorker.getRegistration();
    if (!reg) reg = await navigator.serviceWorker.register("sw.js");
    reg = await withTimeout(navigator.serviceWorker.ready, 15000, "El servicio interno de la app no arrancó. Cerrá la app del todo y volvé a abrirla.");
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await withTimeout(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(vapidKey) }), 20000, "Apple no respondió a tiempo. Revisá la conexión y probá de nuevo.");
    pushMsg = "Guardando…"; renderSettings();
    const j = sub.toJSON(), id = (await sha(j.endpoint)).slice(0, 40);
    await withTimeout(setDoc(doc(db, "subs", id), { person: me, sub: j, ua: navigator.userAgent.slice(0, 160), createdAt: serverTimestamp() }), 15000, "No se pudo guardar en la base (sin conexión).");
    localStorage.setItem("midia-sub", id); pushMsg = ""; toast("Listo: este iPhone va a recibir avisos.");
  } catch (err) { pushMsg = "No se pudieron activar: " + (err.message || err.code || err) }
  pushBusy = false; renderSettings(); checkSW();
};
$("push-test").onclick = async () => {
  try { await addDoc(collection(db, "tests"), { person: me, at: serverTimestamp() }); toast("Pedido enviado. La prueba llega en los próximos minutos.") } catch (err) { toast("No se pudo pedir: " + err.code) }
};

/* ---------- hoja de marcar ---------- */
function openSheet(t) {
  if (viewing !== me) return toast("Solo podés marcar tu propia agenda.");
  sel = t; const r = recFor(t);
  $("dlg-t").textContent = t.title;
  $("dlg-p").textContent = `Planeado ${t.start}${t.end ? "–" + t.end : ""}` + (r ? ` · ${r.status === "hecho" ? "hecho a las " + r.at : "marcado como no hecho"}` : "");
  $("dlg-time").value = r && r.at ? r.at : hm(new Date());
  $("b-x").style.display = r ? "" : "none";
  const isOther = r && r.status === "otro";
  $("alt").hidden = !isOther; $("b-alt").hidden = !!isOther;
  $("alt-what").value = isOther ? r.did : ""; $("alt-from").value = isOther ? r.from : t.start; $("alt-to").value = isOther ? r.to : (t.end || "");
  altArea = isOther ? r.area : t.area; segHTML("alt-area", AREAS.map(a => [a.id, a.name, a.c]), altArea);
  const q = [["Ahora", hm(new Date())], ["A la hora planeada", t.start], ["Hace 15 min", hm(new Date(Date.now() - 9e5))], ["Hace 30 min", hm(new Date(Date.now() - 18e5))]];
  $("quick").innerHTML = q.map(([l, v]) => `<button data-q="${v}">${l} · ${v}</button>`).join("");
  $("dlg").classList.add("on");
}
const closeSheet = () => { $("dlg").classList.remove("on"); sel = null };

/* ---------- otra cosa / no planificado ---------- */
let altArea = "rutina", xEditing = null, xArea = "trabajo";
$("alt-area").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; altArea = b.dataset.v; segHTML("alt-area", AREAS.map(a => [a.id, a.name, a.c]), altArea) });
function openExtra(x) {
  if (viewing !== me) return toast("Solo podés anotar en tu propia agenda.");
  xEditing = x || null; xArea = x ? x.area : "trabajo";
  const n = new Date(), b = new Date(Date.now() - 36e5);
  $("x-t").textContent = x ? "Editar lo que hiciste" : "Anotar lo que hice";
  $("x-what").value = x ? x.t : ""; $("x-from").value = x ? x.from : hm(b); $("x-to").value = x ? x.to : hm(n);
  $("x-del").hidden = !x; $("x-del").dataset.sure = ""; $("x-del").textContent = "Borrar esta anotación";
  segHTML("x-area", AREAS.map(a => [a.id, a.name, a.c]), xArea); $("xdlg").classList.add("on");
}
$("x-area").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; xArea = b.dataset.v; segHTML("x-area", AREAS.map(a => [a.id, a.name, a.c]), xArea) });
$("x-cancel").onclick = () => $("xdlg").classList.remove("on");
$("xdlg").addEventListener("click", e => { if (e.target.id === "xdlg") $("xdlg").classList.remove("on") });
$("x-form").addEventListener("submit", e => {
  e.preventDefault();
  const t = $("x-what").value.trim(), from = $("x-from").value, to = $("x-to").value;
  if (!t || !from || !to) return toast("Completá qué hiciste y el horario.");
  if (to <= from) return toast("La hora de fin tiene que ser después del inicio.");
  saveExtra({ id: xEditing ? xEditing.id : "x" + Date.now().toString(36), t, from, to, area: xArea });
  $("xdlg").classList.remove("on"); toast("Anotado.");
});
$("x-del").onclick = () => {
  const b = $("x-del"); if (!xEditing) return;
  if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Tocá de nuevo para borrar"; return }
  removeExtra(xEditing.id); $("xdlg").classList.remove("on"); toast("Borrado.");
};

/* ---------- interacción ---------- */
const findTask = id => tasksFor(viewing).find(t => t.id === id);
function go(v) {
  view = v;
  document.querySelectorAll(".tabbar button").forEach(x => x.dataset.view === v ? x.setAttribute("aria-current", "page") : x.removeAttribute("aria-current"));
  ["hoy", "cal", "mes", "ajustes"].forEach(x => $("v-" + x).hidden = x !== v);
  scrollTo(0, 0); render();
}
document.addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b || b.closest("#evdlg") || b.closest("#pick")) return;
  if (b.dataset.check) { const t = findTask(b.dataset.check); if (!t) return; const r = recFor(t); if (viewing !== me) toast("Solo podés marcar tu propia agenda."); else if (r && r.status !== "no") openSheet(t); else save(t, "hecho", hm(new Date())) }
  else if (b.dataset.open) { const t = findTask(b.dataset.open); if (t) openSheet(t) }
  else if (b.dataset.part) { part = b.dataset.part; render() }
  else if (b.dataset.area) { areaFilter = areaFilter === b.dataset.area ? null : b.dataset.area; render() }
  else if (b.dataset.q) $("dlg-time").value = b.dataset.q;
  else if (b.dataset.owner) { ownerFilter = b.dataset.owner; renderCal() }
  else if (b.dataset.cm) { calMode = b.dataset.cm; calRef = new Date(); calSel = null; renderCal() }
  else if (b.dataset.agd) { calSel = b.dataset.agd; renderAgenda() }
  else if (b.id === "ag-prev" || b.id === "ag-next") { const k = b.id === "ag-prev" ? -1 : 1, r = new Date(calRef); if (calMode === "semana") r.setDate(r.getDate() + 7 * k); else { r.setDate(1); r.setMonth(r.getMonth() + (calMode === "mes" ? 1 : 3) * k) } calRef = r; calSel = null; renderAgenda() }
  else if (b.dataset.edit) openEvent(events.find(x => x.id === b.dataset.edit));
  else if (b.dataset.view) go(b.dataset.view);
  else if (b.id === "seed") seed();
  else if (b.id === "ev-new") openEvent(null);
  else if (b.id === "alert") { part = b.dataset.part; render() }
  else if (b.id === "p-patricio" || b.id === "p-cynthia") { viewing = b.id.slice(2); render() }
  else if (b.id === "b-ok" && sel) { save(sel, "hecho", $("dlg-time").value || hm(new Date())); closeSheet() }
  else if (b.id === "b-no" && sel) { save(sel, "no", ""); closeSheet() }
  else if (b.id === "b-x" && sel) { removeRec(sel); closeSheet() }
  else if (b.id === "b-c") closeSheet();
  else if (b.id === "b-alt") { $("alt").hidden = false; b.hidden = true; $("alt-what").focus() }
  else if (b.id === "alt-save" && sel) { const w = $("alt-what").value.trim(), f = $("alt-from").value, t2 = $("alt-to").value; if (!w || !f || !t2) return toast("Completá qué hiciste y el horario."); if (t2 <= f) return toast("La hora de fin tiene que ser después del inicio."); saveOther(sel, w, f, t2, altArea); closeSheet() }
  else if (b.dataset.mode) { mode = b.dataset.mode; render() }
  else if (b.id === "x-new") openExtra(null);
  else if (b.dataset.xedit) { const date = mode === "pvr" ? (pvDate || today) : today; if (date !== today) return toast("Solo se pueden editar las anotaciones de hoy."); const x = (local[viewing].extra || []).find(v => v.id === b.dataset.xedit); if (x) openExtra(x) }
  else if (b.dataset.pv) { if ((pvDate || today) !== today) return toast("Solo se puede corregir el día de hoy."); const t = findTask(b.dataset.pv); if (t) openSheet(t) }
  else if (b.id === "pv-prev" || b.id === "pv-next") { const d = new Date((pvDate || today) + "T12:00:00"); d.setDate(d.getDate() + (b.id === "pv-prev" ? -1 : 1)); pvDate = ymd(d) > today ? today : ymd(d); render() }
  else if (b.id === "toast-x") $("toast").classList.remove("on");
});
$("dlg").addEventListener("click", e => { if (e.target.id === "dlg") closeSheet() });
document.addEventListener("keydown", e => { if (e.key === "Escape") { closeSheet(); $("evdlg").classList.remove("on"); $("xdlg").classList.remove("on") } });
new ResizeObserver(drawArc).observe($("arc"));

function tick() {
  const pp = curPart().id; now = new Date();
  if (ymd(now) !== today) { today = ymd(now); local = emptyLocal(); pvDate = null; syncPlan() }
  if (curPart().id !== pp && part === pp) part = curPart().id;
  render();
}
setInterval(tick, 30000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) tick() });
if (location.hash.slice(1) && ["hoy", "cal", "mes", "ajustes"].includes(location.hash.slice(1))) view = location.hash.slice(1);

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => { });
