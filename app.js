// ============================================================
//  Fundus – App-Logik
//  Ablauf: Anmelden → Rezepte laden → Fundus, Eingang, Hinzufügen.
//  Ohne Supabase-Werte in config.js (oder mit ?demo) läuft ein
//  Demo-Modus mit Beispielrezepten nur in diesem Browser.
// ============================================================
"use strict";

const APP_VERSION = 4;
const CFG = window.FUNDUS_CONFIG || {};
const DEMO = /[?&]demo\b/.test(location.search) || !CFG.supabaseUrl || !CFG.supabaseAnonKey;
const FN_URL = (CFG.supabaseUrl || "https://DEIN-PROJEKT.supabase.co") + "/functions/v1/fundus-import";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const CATEGORIES = ["Frühstück", "Hauptgericht", "Suppe", "Salat", "Bowl", "Beilage", "Brot & Gebäck", "Süßes", "Snack", "Sauce & Dip", "Getränk"];
const DOZEN = [
  ["bohnen", "Hülsen­früchte", 3], ["beeren", "Beeren", 1], ["obst", "Obst", 3], ["kreuzbluetler", "Kreuz­blütler", 1], ["blattgruen", "Blatt­grün", 2],
  ["gemuese", "Gemüse", 2], ["leinsamen", "Lein­samen", 1], ["nuesse", "Nüsse", 1], ["gewuerze", "Gewürze", 1], ["vollkorn", "Vollkorn", 3],
];
const AMPEL = { gruen: "Sehr gesund", gelb: "Mit Maß", rot: "Eher selten" };
const UNITS = ["g", "kg", "ml", "l", "EL", "TL", "Stück", "Stk", "Prise", "Prisen", "Bund", "Dose", "Dosen", "Zehe", "Zehen", "Handvoll", "Becher", "Pkg", "Packung", "Scheibe", "Scheiben", "cm"];

let sb = null;
const S = {
  me: null, members: [], recipes: [], ratings: {}, imports: [], urls: {},
  view: "fundus", q: "", cat: "Alle", filters: new Set(), files: [], token: "",
};

// ---------------- Demo-Daten ----------------
const DEMO_KEY = "fundus-demo-v1";
function demoSeed() {
  const ing = (s) => s.split(";").map((x) => { const [amount, unit, name, note = ""] = x.split("|"); return { amount, unit, name, note }; });
  const base = { tags: [], ai_flags: [], images: [], favorite: false, notes: "", duplicate_of: null, source_url: null, status: "fundus", thermomix: false };
  const now = Date.now();
  return {
    recipes: [
      { ...base, id: "d1", title: "Süßkartoffel-Linsen-Bowl mit Tahini", category: "Bowl", minutes: 35, servings: 4, ampel: "gruen", favorite: true,
        summary: "Ofensüßkartoffel, Belugalinsen und Grünkohl mit cremigem Zitronen-Tahini.", tags: ["vegan", "Vorkochen"],
        ingredients: ing("200|g|Belugalinsen;2|Stück|Süßkartoffeln;150|g|Grünkohl;1|Dose|Kichererbsen|abgetropft;3|EL|Tahini;1|Stück|Zitrone|Saft;½|Stück|Granatapfel;1|TL|Kurkuma"),
        steps: ["Ofen auf 200 °C vorheizen. Süßkartoffeln würfeln, mit Kurkuma würzen und 25 Minuten rösten.", "Linsen in der doppelten Menge Wasser 20 Minuten weich kochen.", "Grünkohl fein schneiden und mit etwas Zitronensaft weich massieren.", "Tahini mit Zitronensaft und 4 EL Wasser glatt rühren.", "Alles in Schalen anrichten, mit Granatapfelkernen bestreuen."],
        daily_dozen: { bohnen: 2, beeren: 0, obst: 1, kreuzbluetler: 1, blattgruen: 1, gemuese: 1, leinsamen: 0, nuesse: 1, gewuerze: 1, vollkorn: 0 },
        health_note: "Fast nur unverarbeitete Pflanzen, viele Ballaststoffe und reichlich Hülsenfrüchte.", health_tip: "1 EL gemahlene Leinsamen über die Bowl streuen.",
        source_account: "@greenkitchenstories", created_at: new Date(now - 864e5 * 9).toISOString() },
      { ...base, id: "d2", title: "Rotes Linsen-Dal", category: "Hauptgericht", minutes: 25, servings: 4, ampel: "gruen", thermomix: true, tags: ["vegan", "schnell", "One-Pot"],
        summary: "Wärmendes Dal mit Kokos, Ingwer und Spinat.", ingredients: ing("250|g|rote Linsen;1|Dose|Paradeiser|gehackt;200|ml|Kokosmilch|light;100|g|Blattspinat;1|Stück|Zwiebel;2|Zehen|Knoblauch;1|TL|Kurkuma;1|TL|Garam Masala"),
        steps: ["Zwiebel, Knoblauch und Ingwer im Thermomix 5 Sek./Stufe 5 zerkleinern.", "Gewürze zugeben, 2 Min./100 °C/Stufe 1 dünsten.", "Linsen, Paradeiser, Kokosmilch und 400 ml Wasser zugeben, 18 Min./100 °C/Linkslauf/Stufe 1 garen.", "Spinat unterheben, abschmecken."],
        daily_dozen: { bohnen: 2, beeren: 0, obst: 0, kreuzbluetler: 0, blattgruen: 1, gemuese: 1, leinsamen: 0, nuesse: 0, gewuerze: 1, vollkorn: 0 },
        health_note: "Hülsenfrüchte und Gewürze im Mittelpunkt, Kokosmilch in kleiner Menge.", health_tip: "Mit Naturreis statt weißem Reis servieren.",
        source_account: "Cookidoo", created_at: new Date(now - 864e5 * 6).toISOString() },
      { ...base, id: "d3", title: "Overnight Oats mit Beeren", category: "Frühstück", minutes: 5, servings: 2, ampel: "gruen", tags: ["schnell", "vegan", "für Kinder"],
        summary: "Haferflocken über Nacht eingeweicht, mit Beeren und Walnüssen.", ingredients: ing("100|g|Haferflocken|Vollkorn;300|ml|Hafermilch;200|g|Heidelbeeren|TK geht auch;2|EL|Leinsamen|gemahlen;30|g|Walnüsse;1|Prise|Zimt"),
        steps: ["Haferflocken, Leinsamen, Zimt und Hafermilch verrühren und über Nacht kühl stellen.", "Morgens mit Beeren und gehackten Walnüssen servieren."],
        daily_dozen: { bohnen: 0, beeren: 2, obst: 0, kreuzbluetler: 0, blattgruen: 0, gemuese: 0, leinsamen: 1, nuesse: 1, gewuerze: 1, vollkorn: 2 },
        health_note: "Ein Daily-Dozen-Frühstück: Vollkorn, Beeren, Leinsamen und Nüsse.", health_tip: "Eine geriebene Karotte unterrühren macht daraus Carrot-Cake-Oats.",
        source_account: "@nutritionfacts.org", created_at: new Date(now - 864e5 * 3).toISOString() },
      { ...base, id: "d4", title: "Focaccia mit Oliven", category: "Brot & Gebäck", minutes: 150, servings: 8, ampel: "gelb", thermomix: true, tags: ["für Gäste", "Ofen"],
        summary: "Fluffiges Blech-Brot mit Oliven und Rosmarin.", ingredients: ing("500|g|Weizenmehl|Type 700;350|ml|Wasser;7|g|Trockenhefe;60|ml|Olivenöl;100|g|Oliven;2|Zweige|Rosmarin;1|TL|Salz"),
        steps: ["Teig im Thermomix 2 Min./Teigstufe kneten.", "2 Stunden gehen lassen.", "Aufs Blech drücken, Mulden formen, belegen.", "Bei 220 °C 20 Minuten backen."],
        daily_dozen: { bohnen: 0, beeren: 0, obst: 0, kreuzbluetler: 0, blattgruen: 0, gemuese: 0, leinsamen: 0, nuesse: 0, gewuerze: 1, vollkorn: 0 },
        health_note: "Weißmehl und reichlich Öl machen es zu einem Genussgericht.", health_tip: "Die Hälfte des Mehls durch Vollkorn-Dinkelmehl ersetzen.",
        source_account: "@ottolenghi", created_at: new Date(now - 864e5 * 1).toISOString() },
      { ...base, id: "d5", status: "eingang", title: "Brokkoli-Pasta mit Cashewcreme", category: "Hauptgericht", minutes: 20, servings: 4, ampel: "gruen", thermomix: true, tags: ["schnell", "vegan", "für Kinder"],
        summary: "Cremige Vollkornpasta mit Brokkoli, ganz ohne Sahne.", ai_flags: ["Mengen ergänzt"],
        ingredients: ing("400|g|Vollkornnudeln;1|Stück|Brokkoli;80|g|Cashews|eingeweicht;2|EL|Hefeflocken;1|Zehe|Knoblauch;1|Stück|Zitrone|Saft"),
        steps: ["Nudeln kochen, in den letzten 4 Minuten die Brokkoliröschen mitgaren.", "Cashews mit 200 ml Wasser, Hefeflocken, Knoblauch und Zitronensaft im Thermomix 1 Min./Stufe 10 pürieren.", "Alles vermengen."],
        daily_dozen: { bohnen: 0, beeren: 0, obst: 0, kreuzbluetler: 1, blattgruen: 0, gemuese: 0, leinsamen: 0, nuesse: 1, gewuerze: 0, vollkorn: 2 },
        health_note: "Vollkorn, Kreuzblütler und Nüsse statt Sahne.", health_tip: "Eine Handvoll Rucola darüber bringt Blattgrün dazu.",
        source_account: "@biancazapatka", created_at: new Date(now - 36e5).toISOString() },
      { ...base, id: "d6", status: "eingang", title: "Linsen-Bolognese", category: "Hauptgericht", minutes: 40, servings: 4, ampel: "gruen", thermomix: true, tags: ["vegan", "für Kinder", "Vorkochen"],
        summary: "Herzhafte Bolognese mit Linsen und viel Gemüse.", ai_flags: ["Text unvollständig"], duplicate_of: null,
        ingredients: ing("200|g|Tellerlinsen;1|Stück|Karotte;1|Stück|Zwiebel;1|Stange|Sellerie;500|g|passierte Paradeiser"),
        steps: ["Gemüse im Thermomix zerkleinern und andünsten.", "Linsen und Paradeiser zugeben, 25 Minuten köcheln."],
        daily_dozen: { bohnen: 2, beeren: 0, obst: 0, kreuzbluetler: 0, blattgruen: 0, gemuese: 2, leinsamen: 0, nuesse: 0, gewuerze: 1, vollkorn: 0 },
        health_note: "Hülsenfrüchte und Gemüse ersetzen das Faschierte.", health_tip: "Mit Vollkornspaghetti servieren.",
        source_account: "@deliciouslyella", created_at: new Date(now - 6e5).toISOString() },
    ],
    ratings: { d1: { me: 5, frau: 5, sohn: 4 }, d2: { me: 4, frau: 5 }, d3: { frau: 4 }, d4: { me: 5, sohn: 5 } },
  };
}
function demoLoad() { try { return JSON.parse(localStorage.getItem(DEMO_KEY)) || demoSeed(); } catch { return demoSeed(); } }
function demoSave() { try { localStorage.setItem(DEMO_KEY, JSON.stringify({ recipes: S.recipes, ratings: S.ratings })); } catch {} }

// ---------------- Daten-Schicht ----------------
const api = {
  async load() {
    if (DEMO) {
      const d = demoLoad();
      S.recipes = d.recipes; S.ratings = d.ratings; S.imports = [];
      S.me = { user_id: "me", name: "Du" };
      S.members = [{ user_id: "me", name: "Du" }, { user_id: "frau", name: "Partnerin" }, { user_id: "sohn", name: "Sohn" }];
      S.token = "demo-schluessel";
      return;
    }
    const uid = (await sb.auth.getUser()).data.user?.id;
    const [m, r, rt, im] = await Promise.all([
      sb.from("fundus_members").select("user_id,name,import_token"),
      sb.from("recipes").select("*").neq("status", "verworfen").order("created_at", { ascending: false }),
      sb.from("recipe_ratings").select("recipe_id,user_id,stars"),
      sb.from("fundus_imports").select("*").gte("created_at", new Date(Date.now() - 864e5 * 2).toISOString()).order("created_at", { ascending: false }),
    ]);
    if (m.error) throw m.error;
    S.members = m.data || [];
    const meRow = S.members.find((x) => x.user_id === uid);
    if (!meRow) throw new Error("Dieses Konto ist noch nicht als Familienmitglied eingetragen (Tabelle fundus_members).");
    S.me = meRow; S.token = meRow.import_token || "";
    S.recipes = r.data || [];
    S.ratings = {};
    for (const x of rt.data || []) (S.ratings[x.recipe_id] ||= {})[x.user_id] = x.stars;
    S.imports = im.data || [];
    await api.signUrls(S.recipes.flatMap((x) => x.images.slice(0, 1)));
  },
  async signUrls(paths) {
    if (DEMO) return;
    const need = [...new Set(paths)].filter((p) => p && !S.urls[p]);
    if (!need.length) return;
    const { data } = await sb.storage.from("fundus").createSignedUrls(need, 60 * 60 * 6);
    for (const x of data || []) if (x.signedUrl) S.urls[x.path] = x.signedUrl;
  },
  async update(id, patch) {
    const r = S.recipes.find((x) => x.id === id);
    Object.assign(r, patch);
    if (DEMO) return demoSave();
    const { error } = await sb.from("recipes").update(patch).eq("id", id);
    if (error) throw error;
  },
  async remove(id) {
    S.recipes = S.recipes.filter((x) => x.id !== id);
    if (DEMO) return demoSave();
    const { error } = await sb.from("recipes").update({ status: "verworfen" }).eq("id", id);
    if (error) throw error;
  },
  async rate(id, stars) {
    const mine = S.me.user_id;
    (S.ratings[id] ||= {})[mine] = stars;
    if (DEMO) return demoSave();
    const { error } = await sb.from("recipe_ratings").upsert({ recipe_id: id, user_id: mine, stars, updated_at: new Date().toISOString() });
    if (error) throw error;
  },
  async refreshImports() {
    if (DEMO) return false;
    const before = S.imports.filter((x) => x.status === "laeuft").length;
    const { data } = await sb.from("fundus_imports").select("*").gte("created_at", new Date(Date.now() - 864e5 * 2).toISOString()).order("created_at", { ascending: false });
    S.imports = data || [];
    const now = S.imports.filter((x) => x.status === "laeuft").length;
    return now !== before;
  },
  async send(blobs, note) {
    if (DEMO) throw new Error("Im Demo-Modus werden keine Bilder gesendet.");
    const fd = new FormData();
    blobs.forEach((b, i) => fd.append("bild" + i, b, `bild${i}.jpg`));
    if (note) fd.append("text", note);
    const { data } = await sb.auth.getSession();
    let res;
    try {
      res = await fetch(FN_URL, { method: "POST", body: fd, headers: { Authorization: "Bearer " + data.session.access_token, apikey: CFG.supabaseAnonKey } });
    } catch {
      // Safari meldet hier nur „Load failed“: Funktion fehlt, ist falsch benannt oder das Netz ist weg
      throw new Error("Die Import-Funktion „fundus-import“ antwortet nicht. Sie fehlt, ist anders benannt oder stürzt beim Start ab. Die Ursache steht im Supabase-Dashboard unter Edge Functions → fundus-import → Logs.");
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.ok) throw new Error(body.meldung || `Fehler ${res.status}`);
    return body;
  },
};

// ---------------- Hilfen ----------------
function toast(text, ms = 2600) {
  const t = $("#toast"); t.textContent = text; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), ms);
}
function avgStars(id) {
  const v = Object.values(S.ratings[id] || {});
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
}
const isFav = (r) => r.favorite || avgStars(r.id) >= 4.5;
const starText = (a) => (a ? "★ " + a.toFixed(1).replace(".", ",") : "");
const minutesText = (m) => (!m ? "" : m < 60 ? `${m} Min` : `${Math.floor(m / 60)} Std ${m % 60 ? (m % 60) + " Min" : ""}`.trim());
const dozenCount = (r) => DOZEN.filter(([k]) => (r.daily_dozen?.[k] || 0) > 0).length;

// Platzhalterbild: Teller mit Farben passend zur Kategorie
function plate(r) {
  const pal = { "Frühstück": ["#f4c95d", "#6a4c93", "#e76f51"], "Suppe": ["#e9a23b", "#c1440e", "#6a994e"], "Salat": ["#6a994e", "#a7c957", "#bc4749"],
    "Bowl": ["#e2782b", "#2f6b34", "#6b2a6e"], "Süßes": ["#c4123f", "#f2b134", "#7b4b2a"], "Brot & Gebäck": ["#d4a373", "#6b8e23", "#3a2f2a"] }[r.category] || ["#2f6b34", "#e2782b", "#c4123f"];
  let s = [...String(r.id)].reduce((a, c) => a + c.charCodeAt(0), 7), dots = "";
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 18; i++) {
    const a = rnd() * 6.28, d = 6 + rnd() * 40;
    dots += `<circle cx="${(100 + Math.cos(a) * d).toFixed(1)}" cy="${(75 + Math.sin(a) * d * 0.8).toFixed(1)}" r="${(5 + rnd() * 9).toFixed(1)}" fill="${pal[i % 3]}" opacity=".92"/>`;
  }
  return `<svg viewBox="0 0 200 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="200" height="150" fill="#e6d8c2"/><ellipse cx="104" cy="80" rx="70" ry="58" fill="#000" opacity=".12"/><ellipse cx="100" cy="75" rx="70" ry="58" fill="#faf6ef"/><ellipse cx="100" cy="75" rx="56" ry="46" fill="#efe7da"/>${dots}</svg>`;
}
// Bild-Platz: Foto (falls vorhanden) wird von applyImgs als Hintergrund gesetzt, sonst Teller-Zeichnung
function picHtml(r, cls = "pic", idx = 0, extra = "") {
  const path = r.images?.[idx] || "";
  return `<div class="${cls}" data-img="${esc(path)}">${S.urls[path] ? "" : plate(r)}${extra}</div>`;
}
function applyImgs(root) {
  $$("[data-img]", root).forEach((el) => {
    const u = S.urls[el.dataset.img];
    if (u) el.style.backgroundImage = `url("${u.replace(/"/g, "%22")}")`;
  });
}

// Mengen umrechnen: "1/2", "1,5", "1–2", "½"
function parseAmount(a) {
  const t = String(a || "").trim().replace(",", ".").replace("½", ".5").replace("¼", ".25").replace("¾", ".75");
  const range = t.split(/\s*[–-]\s*/);
  const one = (x) => { if (/^\d+\/\d+$/.test(x)) { const [p, q] = x.split("/"); return p / q; } const n = parseFloat(x); return isNaN(n) ? null : n; };
  const vals = range.map(one);
  return vals.every((v) => v !== null) ? vals : null;
}
function fmtNum(n) {
  if (n >= 10) return String(Math.round(n));
  const fr = { 0.25: "¼", 0.5: "½", 0.75: "¾" }, whole = Math.floor(n), rest = Math.round((n - whole) * 4) / 4;
  if (fr[rest]) return (whole ? whole + " " : "") + fr[rest];
  return String(Math.round(n * 10) / 10).replace(".", ",");
}
function scaleAmount(a, f) {
  if (f === 1) return a;
  const v = parseAmount(a);
  return v ? v.map((x) => fmtNum(x * f)).join("–") : a;
}
function ingToLine(i) { return [i.amount, i.unit, i.name].filter(Boolean).join(" ") + (i.note ? ` (${i.note})` : ""); }
function lineToIng(line) {
  let s = line.trim(), note = "";
  const m = s.match(/\(([^)]*)\)\s*$/); if (m) { note = m[1]; s = s.slice(0, m.index).trim(); }
  const am = s.match(/^([\d.,/½¼¾]+(?:\s*[–-]\s*[\d.,/½¼¾]+)?)\s+(.*)$/);
  let amount = "", unit = "", rest = s;
  if (am) { amount = am[1]; rest = am[2]; }
  const u = rest.split(/\s+/)[0];
  if (amount && UNITS.includes(u)) { unit = u; rest = rest.slice(u.length).trim(); }
  return { amount, unit, name: rest, note };
}

// ---------------- Ansichten ----------------
function show(view) {
  S.view = view;
  $$(".view").forEach((v) => (v.hidden = v.id !== "v-" + view));
  $$("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.v === view));
  $("#view-title").textContent = { fundus: "Fundus", eingang: "Eingang", neu: "Hinzufügen", mehr: "Mehr" }[view];
  render();
  window.scrollTo(0, 0);
}
function render() {
  const inbox = S.recipes.filter((r) => r.status === "eingang");
  const running = S.imports.filter((x) => x.status === "laeuft").length;
  const badge = $("#inbox-badge"); badge.hidden = !(inbox.length + running); badge.textContent = inbox.length + running;
  if (S.view === "fundus") renderFundus();
  if (S.view === "eingang") renderInbox(inbox);
  if (S.view === "neu") renderNew();
  if (S.view === "mehr") renderMore();
}

function renderFundus() {
  const all = S.recipes.filter((r) => r.status === "fundus");
  const cats = CATEGORIES.filter((c) => all.some((r) => r.category === c));
  $("#cat-chips").innerHTML = ["Alle", ...cats].map((c) => `<button class="chip ${S.cat === c ? "on" : ""}" data-cat="${esc(c)}">${esc(c)}</button>`).join("");
  const F = [["fav", "♥ Lieblinge"], ["tm", "Thermomix"], ["quick", "bis 30 Min"], ["green", "Grüne Ampel"], ["new", "Noch nicht bewertet"]];
  $("#filter-chips").innerHTML = F.map(([k, l]) => `<button class="chip ${S.filters.has(k) ? "on" : ""}" data-f="${k}">${l}</button>`).join("");
  const q = S.q.toLowerCase().trim();
  const list = all.filter((r) => {
    if (S.cat !== "Alle" && r.category !== S.cat) return false;
    if (S.filters.has("fav") && !isFav(r)) return false;
    if (S.filters.has("tm") && !r.thermomix) return false;
    if (S.filters.has("quick") && !(r.minutes && r.minutes <= 30)) return false;
    if (S.filters.has("green") && r.ampel !== "gruen") return false;
    if (S.filters.has("new") && Object.keys(S.ratings[r.id] || {}).length) return false;
    if (!q) return true;
    const hay = [r.title, r.summary, r.category, r.source_account, ...(r.tags || []), ...(r.ingredients || []).map((i) => i.name)].join(" ").toLowerCase();
    return q.split(/\s+/).every((w) => hay.includes(w));
  });
  $("#count").textContent = `${list.length} von ${all.length} Rezepten`;
  $("#list").innerHTML = list.length ? list.map((r) => `
    <button class="rc" data-open="${esc(r.id)}">
      ${picHtml(r, "pic", 0, isFav(r) ? '<span class="heart">♥</span>' : "")}
      <div class="t"><h3>${esc(r.title)}</h3>
        <div class="meta"><span><span class="amp ${esc(r.ampel)}"></span>${esc(r.category || "")}</span>${r.minutes ? `<span>${minutesText(r.minutes)}</span>` : ""}${avgStars(r.id) ? `<span class="stars">${starText(avgStars(r.id))}</span>` : ""}</div>
      </div>
    </button>`).join("")
    : `<div class="empty"><h3>${all.length ? "Nichts gefunden" : "Noch keine Rezepte"}</h3><p>${all.length ? "Probiere einen anderen Suchbegriff oder Filter." : "Schick deine ersten Screenshots über „Hinzufügen“ oder den iPhone-Kurzbefehl."}</p></div>`;
  applyImgs($("#list"));
}

function renderInbox(inbox) {
  $("#imports").innerHTML = S.imports.filter((x) => x.status !== "fertig" || (x.recipe_count === 0 && x.message)).slice(0, 5).map((x) =>
    x.status === "laeuft"
      ? `<div class="imp"><span class="spin"></span><span>${x.image_count === 1 ? "1 Bild" : x.image_count + " Bilder"} werden gelesen …</span></div>`
      : `<div class="imp err"><span>⚠︎</span><span>${esc(x.message || "Import fehlgeschlagen.")}</span></div>`).join("");
  $("#inbox").innerHTML = inbox.length ? inbox.map((r) => {
    const dup = r.duplicate_of && S.recipes.find((x) => x.id === r.duplicate_of);
    return `<div class="swipe" data-id="${esc(r.id)}">
      <div class="under"><span class="l">Verwerfen</span><span class="r">Übernehmen</span></div>
      <div class="ic" data-open="${esc(r.id)}">
        ${picHtml(r)}
        <div><h3><span class="amp ${esc(r.ampel)}"></span>${esc(r.title)}</h3>
          <div class="meta">${esc(r.category || "")}${r.minutes ? " · " + minutesText(r.minutes) : ""}${r.source_account ? " · " + esc(r.source_account) : ""}</div>
          <p class="sum">${esc(r.summary || "")}</p>
          ${dup ? `<span class="flag dup">Ähnlich wie „${esc(dup.title)}“</span>` : ""}${(r.ai_flags || []).map((f) => `<span class="flag">${esc(f)}</span>`).join("")}
        </div>
        <div class="acts"><button class="btn small warn" data-act="drop">Verwerfen</button><button class="btn small" data-act="keep">Übernehmen</button></div>
      </div></div>`;
  }).join("") : (S.imports.some((x) => x.status === "laeuft") ? "" : `<div class="empty"><h3>Eingang ist leer</h3><p>Neue Rezepte aus Screenshots erscheinen hier zur Kontrolle.</p></div>`);
  $$("#inbox .swipe").forEach(bindSwipe);
  applyImgs($("#inbox"));
}

function bindSwipe(wrap) {
  const card = $(".ic", wrap); let x0 = null, y0 = 0, dx = 0, moved = false;
  card.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) return; x0 = e.clientX; y0 = e.clientY; dx = 0; moved = false; card.style.transition = "none"; });
  card.addEventListener("pointermove", (e) => {
    if (x0 === null) return; dx = e.clientX - x0;
    if (!moved && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(e.clientY - y0)) { moved = true; card.setPointerCapture(e.pointerId); }
    if (moved) card.style.transform = `translateX(${dx}px) rotate(${dx / 40}deg)`;
  });
  const end = () => {
    if (x0 === null) return; x0 = null; card.style.transition = "";
    if (moved && Math.abs(dx) > 110) { card.style.transform = `translateX(${dx > 0 ? 120 : -120}%)`; setTimeout(() => decide(wrap.dataset.id, dx > 0), 180); }
    else card.style.transform = "";
    if (moved) card.dataset.justSwiped = "1";
  };
  card.addEventListener("pointerup", end); card.addEventListener("pointercancel", end);
}
async function decide(id, keep) {
  try {
    if (keep) { await api.update(id, { status: "fundus" }); toast("In den Fundus übernommen"); }
    else { await api.remove(id); toast("Verworfen"); }
  } catch (e) { toast("Fehler: " + e.message); }
  render();
}

function renderNew() {
  $("#fn-url").textContent = FN_URL;
  $("#my-token").textContent = S.token || "–";
  $("#pub-key").textContent = CFG.supabaseAnonKey || "–";
  $("#preview").innerHTML = S.files.map((f, i) => `<div data-i="${i}"><button aria-label="Bild entfernen" data-rm="${i}">✕</button></div>`).join("");
  $$("#preview div").forEach((d) => (d.style.backgroundImage = `url("${S.files[d.dataset.i].url}")`));
  $("#send").disabled = !S.files.length;
  $("#send").textContent = S.files.length > 1 ? `${S.files.length} Bilder an Fundus senden` : "An Fundus senden";
}

function renderMore() {
  $("#me-name").textContent = S.me?.name || "–";
  $("#members").textContent = "Familie: " + S.members.map((m) => m.name).join(", ");
  $("#app-version").textContent = "App-Version " + APP_VERSION + (DEMO ? " · Demo-Modus" : "");
}

// ---------------- Rezept-Ansicht ----------------
let D = { id: null, portions: 4, edit: false };
async function openRecipe(id, push = true) {
  const r = S.recipes.find((x) => x.id === id); if (!r) return;
  D = { id, portions: r.servings || 4, edit: false };
  await api.signUrls(r.images || []);
  renderDetail();
  $("#detail").hidden = false; $("#detail").scrollTop = 0;
  document.body.style.overflow = "hidden";
  if (push) history.pushState({ recipe: id }, "", "#rezept");
}
function closeRecipe(fromPop = false) {
  $("#detail").hidden = true; document.body.style.overflow = "";
  if (!fromPop && history.state?.recipe) history.back();
  render();
}
function renderDetail() {
  const r = S.recipes.find((x) => x.id === D.id); if (!r) return closeRecipe();
  const el = $("#detail");
  if (D.edit) return renderEdit(r, el);
  const f = r.servings ? D.portions / r.servings : 1;
  const mine = S.ratings[r.id]?.[S.me.user_id] || 0;
  const others = S.members.filter((m) => m.user_id !== S.me.user_id && S.ratings[r.id]?.[m.user_id]).map((m) => `${m.name} ${"★".repeat(S.ratings[r.id][m.user_id])}`);
  const imgs = (r.images || []).length ? r.images.map((_, i) => picHtml(r, "pic", i)).join("") : picHtml(r);
  el.innerHTML = `
    <div class="d-top"><button class="btn alt small" data-close>‹ Zurück</button><button class="btn alt small" data-edit>Bearbeiten</button></div>
    <div class="d-wrap">
      <div class="gallery ${(r.images || []).length > 1 ? "multi" : ""}">${imgs}</div>
      <h2>${esc(r.title)}</h2>
      <p class="d-sum">${esc(r.summary || "")}</p>
      <div class="tags">${esc(r.category) ? `<span class="tag">${esc(r.category)}</span>` : ""}${r.thermomix ? '<span class="tag tm">Thermomix</span>' : ""}${(r.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>
      ${r.status === "eingang" ? `<div class="d-acts"><button class="btn warn" data-drop>Verwerfen</button><button class="btn" data-keep>In den Fundus übernehmen</button></div>` : ""}
      <div class="facts">
        <div><b>${minutesText(r.minutes) || "–"}</b><span>Gesamtzeit</span></div>
        <div><div class="portions"><button data-p="-1" aria-label="weniger Portionen">−</button><b>${D.portions}</b><button data-p="1" aria-label="mehr Portionen">+</button></div><span>Portionen</span></div>
        <div><b>${dozenCount(r)}/10</b><span>Daily-Dozen-Gruppen</span></div>
      </div>
      ${r.ampel ? `<div class="health ${esc(r.ampel)}">
        <h3>${AMPEL[r.ampel] || ""}</h3>
        <p>${esc(r.health_note || "")}</p>
        <div class="dz">${DOZEN.map(([k, l, max]) => { const n = Math.min(r.daily_dozen?.[k] || 0, max); return `<div><i>${Array.from({ length: max }, (_, j) => `<u class="${j < n ? "f" : ""}"></u>`).join("")}</i>${l}</div>`; }).join("")}</div>
        ${r.health_tip ? `<div class="tip"><b>Tipp:</b> ${esc(r.health_tip)}</div>` : ""}
      </div>` : ""}
      <h3 class="sec">Zutaten</h3>
      <ul class="ing">${(r.ingredients || []).map((i) => `<li><span class="q">${esc([scaleAmount(i.amount, f), i.unit].filter(Boolean).join(" "))}</span><span class="n">${esc(i.name)}${i.note ? ` <small>${esc(i.note)}</small>` : ""}</span></li>`).join("")}</ul>
      <h3 class="sec">Zubereitung</h3>
      <ol class="steps">${(r.steps || []).map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
      ${r.notes ? `<h3 class="sec">Unsere Notizen</h3><p>${esc(r.notes)}</p>` : ""}
      <h3 class="sec">Deine Bewertung</h3>
      <div class="rate">${[1, 2, 3, 4, 5].map((n) => `<button data-star="${n}" class="${n <= mine ? "on" : ""}" aria-label="${n} Sterne">★</button>`).join("")}</div>
      ${others.length ? `<p class="who">${esc(others.join(" · "))}</p>` : ""}
      <div class="d-acts"><button class="btn alt fav ${r.favorite ? "on" : ""}" data-fav>${r.favorite ? "♥ Familienliebling" : "♡ Als Familienliebling markieren"}</button></div>
      ${(r.ai_flags || []).length ? `<p class="src">Hinweise vom Import: ${esc(r.ai_flags.join(", "))}</p>` : ""}
      <p class="src">${r.source_account ? "Quelle: " + esc(r.source_account) : ""}${r.source_url ? ` · <a href="${esc(r.source_url)}" target="_blank" rel="noopener">Beitrag öffnen</a>` : ""}</p>
    </div>`;
  applyImgs(el);
}
function renderEdit(r, el) {
  el.innerHTML = `
    <div class="d-top"><button class="btn alt small" data-cancel>Abbrechen</button><button class="btn small" data-save>Sichern</button></div>
    <div class="d-wrap edit">
      <label for="e-title">Titel</label><input id="e-title" value="${esc(r.title)}">
      <label for="e-sum">Kurzbeschreibung</label><input id="e-sum" value="${esc(r.summary || "")}">
      <div class="two">
        <div><label for="e-cat">Kategorie</label><select id="e-cat">${CATEGORIES.map((c) => `<option ${c === r.category ? "selected" : ""}>${c}</option>`).join("")}</select></div>
        <div><label for="e-min">Minuten</label><input id="e-min" type="number" inputmode="numeric" value="${esc(r.minutes || "")}"></div>
        <div><label for="e-srv">Portionen</label><input id="e-srv" type="number" inputmode="numeric" value="${esc(r.servings || "")}"></div>
      </div>
      <label><input id="e-tm" type="checkbox" style="width:auto" ${r.thermomix ? "checked" : ""}> Mit Thermomix</label>
      <label for="e-amp">Ampel</label><select id="e-amp">${Object.entries(AMPEL).map(([k, l]) => `<option value="${k}" ${k === r.ampel ? "selected" : ""}>${k[0].toUpperCase() + k.slice(1)}: ${l}</option>`).join("")}</select>
      <label for="e-ing">Zutaten (eine pro Zeile, z. B. „200 g Linsen (gekocht)“)</label><textarea id="e-ing">${esc((r.ingredients || []).map(ingToLine).join("\n"))}</textarea>
      <label for="e-steps">Zubereitung (ein Schritt pro Zeile)</label><textarea id="e-steps" style="min-height:200px">${esc((r.steps || []).join("\n"))}</textarea>
      <label for="e-tags">Merkmale (mit Komma getrennt)</label><input id="e-tags" value="${esc((r.tags || []).join(", "))}">
      <label for="e-notes">Unsere Notizen</label><textarea id="e-notes" style="min-height:90px">${esc(r.notes || "")}</textarea>
      <div class="d-acts"><button class="btn warn" data-del>Rezept löschen</button></div>
    </div>`;
}
async function saveEdit() {
  const v = (id) => $("#" + id).value.trim();
  const patch = {
    title: v("e-title") || "Ohne Titel", summary: v("e-sum"), category: v("e-cat"),
    minutes: parseInt(v("e-min")) || null, servings: parseInt(v("e-srv")) || null, thermomix: $("#e-tm").checked, ampel: v("e-amp"),
    ingredients: v("e-ing").split("\n").filter((l) => l.trim()).map(lineToIng),
    steps: v("e-steps").split("\n").map((s) => s.trim()).filter(Boolean),
    tags: v("e-tags").split(",").map((s) => s.trim()).filter(Boolean), notes: v("e-notes"),
  };
  try { await api.update(D.id, patch); D.edit = false; D.portions = patch.servings || D.portions; renderDetail(); toast("Gesichert"); }
  catch (e) { toast("Fehler: " + e.message); }
}

// ---------------- Bilder hinzufügen ----------------
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob(res, "image/jpeg", 0.85));
}
async function addFiles(list) {
  const imgs = [...list].filter((f) => f.type.startsWith("image/"));
  for (const f of imgs) {
    if (S.files.length >= 10) { toast("Höchstens 10 Bilder auf einmal"); break; }
    try { const blob = await shrink(f); S.files.push({ blob, url: URL.createObjectURL(blob) }); }
    catch { toast("Ein Bild konnte nicht gelesen werden"); }
  }
  renderNew();
}
async function sendFiles() {
  const btn = $("#send"), msg = $("#send-msg");
  btn.disabled = true; msg.className = "msg"; msg.textContent = "Wird gesendet …";
  try {
    const r = await api.send(S.files.map((f) => f.blob), $("#note").value.trim());
    S.files.forEach((f) => URL.revokeObjectURL(f.url)); S.files = []; $("#note").value = "";
    msg.textContent = r.meldung + " Claude liest die Bilder jetzt, das dauert etwa eine Minute.";
    await api.refreshImports(); render(); poll();
  } catch (e) { msg.className = "msg err"; msg.textContent = e.message; btn.disabled = false; }
}

// Solange Importe laufen, alle 5 Sekunden nachsehen
async function poll() {
  clearTimeout(poll.t);
  if (DEMO || !S.me) return;
  const changed = await api.refreshImports().catch(() => false);
  if (changed) { await api.load().catch(() => {}); if (S.recipes.some((r) => r.status === "eingang")) toast("Neue Rezepte im Eingang"); }
  render();
  if (S.imports.some((x) => x.status === "laeuft")) poll.t = setTimeout(poll, 5000);
}

// ---------------- Ereignisse ----------------
document.addEventListener("click", async (e) => {
  const t = e.target.closest("button,[data-open]"); if (!t) return;
  if (t.dataset.v) return show(t.dataset.v);
  if (t.dataset.cat) { S.cat = t.dataset.cat; return renderFundus(); }
  if (t.dataset.f) { S.filters.has(t.dataset.f) ? S.filters.delete(t.dataset.f) : S.filters.add(t.dataset.f); return renderFundus(); }
  if (t.dataset.act) { const id = t.closest(".swipe").dataset.id; return decide(id, t.dataset.act === "keep"); }
  if (t.dataset.open) { if (t.dataset.justSwiped) { delete t.dataset.justSwiped; return; } return openRecipe(t.dataset.open); }
  if (t.dataset.rm !== undefined) { const [f] = S.files.splice(+t.dataset.rm, 1); URL.revokeObjectURL(f.url); return renderNew(); }
  if (t.dataset.copy) {
    try { await navigator.clipboard.writeText($("#" + t.dataset.copy).textContent); toast("Kopiert"); } catch { toast("Kopieren nicht möglich, bitte markieren"); }
    return;
  }
  // Rezept-Ansicht
  const r = S.recipes.find((x) => x.id === D.id);
  if (t.hasAttribute("data-close")) return closeRecipe();
  if (t.hasAttribute("data-edit")) { D.edit = true; return renderDetail(); }
  if (t.hasAttribute("data-cancel")) { D.edit = false; return renderDetail(); }
  if (t.hasAttribute("data-save")) return saveEdit();
  if (t.dataset.p) { D.portions = Math.max(1, Math.min(24, D.portions + +t.dataset.p)); return renderDetail(); }
  if (t.dataset.star) { try { await api.rate(D.id, +t.dataset.star); } catch (err) { toast("Fehler: " + err.message); } return renderDetail(); }
  if (t.hasAttribute("data-fav")) { try { await api.update(D.id, { favorite: !r.favorite }); } catch (err) { toast("Fehler: " + err.message); } return renderDetail(); }
  if (t.hasAttribute("data-keep")) { await decide(D.id, true); return closeRecipe(); }
  if (t.hasAttribute("data-drop")) { await decide(D.id, false); return closeRecipe(); }
  if (t.hasAttribute("data-del")) {
    if (t.dataset.sure) { await api.remove(D.id); toast("Rezept gelöscht"); return closeRecipe(); }
    t.dataset.sure = "1"; t.textContent = "Wirklich löschen? Nochmals tippen";
  }
});
window.addEventListener("popstate", () => { if (!$("#detail").hidden) closeRecipe(true); });
$("#q").addEventListener("input", (e) => { S.q = e.target.value; renderFundus(); });
$("#files").addEventListener("change", (e) => { addFiles(e.target.files); e.target.value = ""; });
$("#send").addEventListener("click", sendFiles);
const drop = $("#drop");
["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", (e) => addFiles(e.dataTransfer.files));
document.addEventListener("paste", (e) => { if (S.view === "neu" && e.clipboardData?.files?.length) addFiles(e.clipboardData.files); });
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible" && S.me && !DEMO) { await api.load().catch(() => {}); render(); poll(); }
});
$("#logout").addEventListener("click", async () => { if (DEMO) { try { localStorage.removeItem(DEMO_KEY); } catch {} location.reload(); return; } await sb.auth.signOut(); location.reload(); });

// ---------------- Start ----------------
async function startApp() {
  $("#login").hidden = true; $("#app").hidden = false; $("#demo-badge").hidden = !DEMO;
  try { await api.load(); }
  catch (e) { $("#app").hidden = true; $("#login").hidden = false; $("#login-msg").className = "msg err"; $("#login-msg").textContent = e.message; return; }
  show("fundus"); poll();
}
async function boot() {
  if (DEMO) return startApp();
  sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  const { data } = await sb.auth.getSession();
  if (data.session) return startApp();
  $("#login").hidden = false;
}
$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("#login-msg"); msg.className = "msg"; msg.textContent = "Anmelden …";
  const { error } = await sb.auth.signInWithPassword({ email: $("#login-email").value.trim(), password: $("#login-pw").value });
  if (error) { msg.className = "msg err"; msg.textContent = "Anmeldung fehlgeschlagen. E-Mail oder Passwort prüfen."; return; }
  msg.textContent = ""; startApp();
});

// Neue Version? version.json vergleichen und Aktualisieren anbieten
async function checkVersion() {
  try {
    const r = await fetch("version.json?t=" + Date.now(), { cache: "no-store" });
    const v = +(await r.text());
    if (v > APP_VERSION && !$(".update-bar")) {
      const bar = document.createElement("div"); bar.className = "update-bar";
      bar.innerHTML = `<span>Neue Version verfügbar</span><button class="btn small">Aktualisieren</button>`;
      bar.querySelector("button").onclick = () => location.reload();
      document.body.append(bar);
    }
  } catch {}
}
boot(); checkVersion();
