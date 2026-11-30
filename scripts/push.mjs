// Mi día: proceso de avisos. Corre cada 5 minutos en GitHub Actions.
// Lee el calendario y los checks de Firestore y manda las notificaciones que correspondan.
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import webpush from "web-push";

const TZ = "America/Argentina/Cordoba";
const PEOPLE = ["patricio", "cynthia"];
const DEF = { every: 2, atStart: true, askAfter: true, quietFrom: "21:00", quietTo: "07:00" };
const WIN_START = 20, WIN_END = 30, WIN_NUDGE = 30; // minutos de tolerancia por demoras del cron

const sa = JSON.parse(process.env.FIREBASE_SA || "{}");
if (!sa.project_id) { console.error("Falta el secreto FIREBASE_SA"); process.exit(1) }
initializeApp({ credential: cert(sa) });
const db = getFirestore();

const pad = n => String(n).padStart(2, "0");
const mins = s => { const [h, m] = String(s || "0:0").split(":").map(Number); return h * 60 + (m || 0) };
function local() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(new Date()).map(x => [x.type, x.value]));
  const dow = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[p.weekday];
  return { ymd: `${p.year}-${p.month}-${p.day}`, md: `${p.month}-${p.day}`, dow, nm: +p.hour * 60 + +p.minute };
}
function occurs(e, L) {
  if (e.active === false) return false;
  if (e.kind === "unico") return e.date === L.ymd;
  if (e.kind === "anual") return e.md === L.md;
  return Array.isArray(e.days) && e.days.includes(L.dow);
}
const quiet = (s, nm) => { const f = mins(s.quietFrom), t = mins(s.quietTo); return f > t ? (nm >= f || nm < t) : (nm >= f && nm < t) };

async function vapid() {
  const ref = db.doc("secret/vapid");
  let snap = await ref.get();
  if (!snap.exists) {
    const k = webpush.generateVAPIDKeys();
    await ref.set({ publicKey: k.publicKey, privateKey: k.privateKey, createdAt: FieldValue.serverTimestamp() });
    snap = await ref.get();
    console.log("Claves de avisos creadas.");
  }
  const { publicKey, privateKey } = snap.data();
  await db.doc("config/vapidPublic").set({ key: publicKey }, { merge: true });
  webpush.setVapidDetails("https://github.com/mi-dia", publicKey, privateKey);
}

async function main() {
  await vapid();
  const L = local();
  const [evSnap, subSnap, testSnap, logSnap, ...rest] = await Promise.all([
    db.collection("events").get(), db.collection("subs").get(), db.collection("tests").get(), db.doc(`push_log/${L.ymd}`).get(),
    ...PEOPLE.map(p => db.doc(`users/${p}`).get()), ...PEOPLE.map(p => db.doc(`dias/${L.ymd}_${p}`).get())
  ]);
  const events = evSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  const subs = subSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  const settings = {}, items = {};
  PEOPLE.forEach((p, i) => { settings[p] = { ...DEF, ...(rest[i].exists ? rest[i].data() : {}) }; const d = rest[PEOPLE.length + i]; items[p] = d.exists ? (d.data().items || {}) : {} });
  const sent = logSnap.exists ? (logSnap.data().sent || {}) : {};
  const out = []; // [persona, clave, payload]

  for (const p of PEOPLE) {
    const s = settings[p], isQuiet = quiet(s, L.nm);
    const todays = events.filter(e => (e.owner === p || e.owner === "familia") && occurs(e, L));
    const timed = todays.filter(e => e.kind !== "anual" && e.start).sort((a, b) => a.start.localeCompare(b.start));
    for (const e of todays.filter(e => e.kind === "anual")) {
      const t = Math.max(mins(s.quietTo), 8 * 60);
      if (L.nm >= t && L.nm - t <= 120) out.push([p, `${p}|bday|${e.id}`, { title: "🎂 Hoy: " + e.title, body: "No te olvides de saludar.", tag: "bday-" + e.id }]);
    }
    if (isQuiet) continue;
    for (const e of timed) {
      const marked = !!items[p][e.id];
      if (marked) continue;
      const st = mins(e.start), en = e.end ? mins(e.end) : st + 30;
      if (s.atStart && L.nm >= st && L.nm - st <= WIN_START) out.push([p, `${p}|${e.id}|s`, { title: "⏰ " + e.title, body: `Ahora: ${e.start}${e.end ? "–" + e.end : ""}`, tag: e.id }]);
      if (s.askAfter && L.nm >= en && L.nm - en <= WIN_END) out.push([p, `${p}|${e.id}|e`, { title: `¿Hiciste "${e.title}"?`, body: "Tocá para marcarlo en Mi día.", tag: e.id }]);
    }
    if (s.every > 0) {
      const base = mins(s.quietTo), step = s.every * 60;
      if (L.nm >= base + step) {
        const slot = base + Math.floor((L.nm - base) / step) * step;
        if (L.nm - slot <= WIN_NUDGE) {
          const pend = timed.filter(e => mins(e.start) <= L.nm && !items[p][e.id]);
          if (pend.length) out.push([p, `${p}|nudge|${slot}`, { title: `Tenés ${pend.length} sin marcar`, body: pend.slice(0, 3).map(e => e.title).join(" · ") + (pend.length > 3 ? "…" : ""), tag: "nudge" }]);
        }
      }
    }
  }
  for (const t of testSnap.docs) {
    const p = t.data().person;
    if (PEOPLE.includes(p)) out.push([p, `test|${t.id}`, { title: "✅ Mi día", body: "Las notificaciones funcionan en este iPhone.", tag: "test" }]);
    await t.ref.delete();
  }

  console.log("iPhones suscriptos:", PEOPLE.map(p => p + " " + subs.filter(x => x.person === p).length).join(", "));
  const newSent = {}; let ok = 0, fail = 0;
  for (const [p, key, payload] of out) {
    if (sent[key] || newSent[key]) continue;
    const targets = subs.filter(x => x.person === p && x.sub && x.sub.endpoint);
    for (const t of targets) {
      try { await webpush.sendNotification(t.sub, JSON.stringify({ ...payload, url: "./#hoy" }), { TTL: 3600, urgency: "high" }); ok++ }
      catch (err) {
        fail++;
        if (err.statusCode === 404 || err.statusCode === 410) { await db.doc(`subs/${t.id}`).delete(); console.log("Suscripción vencida borrada", t.id) }
        else console.log("Error enviando", err.statusCode, err.body || err.message);
      }
    }
    newSent[key] = Date.now();
  }
  if (Object.keys(newSent).length) await db.doc(`push_log/${L.ymd}`).set({ sent: newSent }, { merge: true });
  console.log(`${L.ymd} ${pad(Math.floor(L.nm / 60))}:${pad(L.nm % 60)} · avisos: ${Object.keys(newSent).length} · envíos ok ${ok} · fallidos ${fail}`);
}
// Reintenta una vez si Google devuelve un error pasajero
main().catch(async e => {
  console.log("Primer intento falló (" + (e.details || e.message) + "). Reintento en 8 s.");
  await new Promise(r => setTimeout(r, 8000));
  return main();
}).catch(e => { console.error(e); process.exit(1) });
