// ============================================================
//  Fundus – App-Logik
//  Ablauf: Anmelden → Rezepte laden → Fundus, Eingang, Hinzufügen.
//  Ohne Supabase-Werte in config.js (oder mit ?demo) läuft ein
//  Demo-Modus mit Beispielrezepten nur in diesem Browser.
// ============================================================
"use strict";

const APP_VERSION = 19;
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
// Persönliches Tägliches Dutzend (nach Dr. Greger): Schlüssel, Name, Symbol, Portionen pro Tag, Portionsgröße
const DD = [
  ["bohnen", "Hülsenfrüchte", "🫘", 3, "½ Tasse (ca. 130 g) gekochte Bohnen, Linsen, Kichererbsen oder Erbsen · ¼ Tasse Hummus · ca. 85 g Tofu oder Tempeh"],
  ["beeren", "Beeren", "🫐", 1, "½ Tasse (ca. 75 g) frisch oder tiefgekühlt · ¼ Tasse getrocknet"],
  ["obst", "Anderes Obst", "🍎", 3, "1 mittelgroßes Stück · 1 Tasse geschnitten · ¼ Tasse getrocknet"],
  ["kreuzbluetler", "Kreuzblütler-Gemüse", "🥦", 1, "½ Tasse gehackt (Brokkoli, Karfiol, Kohl, Kohlsprossen, Rucola, Kresse …) · 1 EL Kren"],
  ["blattgruen", "Blattgemüse", "🥬", 2, "1 Tasse roh (Spinat, Mangold, Salat …) · ½ Tasse gekocht"],
  ["gemuese", "Anderes Gemüse", "🥕", 2, "½ Tasse roh oder gekocht (Karotten, Paradeiser, Paprika, Pilze …) · ¼ Tasse getrocknete Pilze"],
  ["leinsamen", "Leinsamen", "🌾", 1, "1 EL frisch gemahlen, z. B. übers Müsli oder in den Smoothie"],
  ["nuesse", "Nüsse und Saaten", "🌰", 1, "¼ Tasse (ca. 30 g) Nüsse oder Samen · 2 EL Nuss- oder Samenmus"],
  ["gewuerze", "Gewürze", "🧂", 1, "¼ TL Kurkuma, dazu reichlich andere Kräuter und Gewürze nach Geschmack"],
  ["vollkorn", "Vollkorn", "🍞", 3, "½ Tasse gekochtes Getreide oder Vollkornnudeln · 1 Scheibe Vollkornbrot · 1 Tasse Flocken"],
  ["getraenke", "Getränke", "💧", 5, "1 großes Glas (ca. 350 ml) Wasser, Tee oder Kaffee"],
  ["bewegung", "Bewegung", "🏃", 1, "90 Minuten mäßige Bewegung (z. B. zügiges Gehen) oder 40 Minuten intensive"],
];
const DD_EXTRA = [["b12", "Vitamin B12", "💊", 1, "Bei pflanzlicher Ernährung wichtig. Dosis bitte mit Arzt oder Ärztin abklären."]];
const DD_TOTAL = DD.reduce((a, x) => a + x[3], 0);
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const AMPEL = { gruen: "Sehr gesund", gelb: "Mit Maß", rot: "Eher selten" };
const CHOL = { senkend: ["↓", "Cholesterinsenkend"], neutral: ["→", "Cholesterinneutral"], erhoehend: ["↑", "Cholesterinerhöhend"] };
const UNITS = ["g", "kg", "ml", "l", "EL", "TL", "Stück", "Stk", "Prise", "Prisen", "Bund", "Dose", "Dosen", "Zehe", "Zehen", "Handvoll", "Becher", "Pkg", "Packung", "Scheibe", "Scheiben", "cm"];

let sb = null;
const S = {
  me: null, members: [], recipes: [], ratings: {}, imports: [], plan: [], shop: {},
  dz: {}, dzDay: 0, dzInfo: "",
  weekTab: "plan", view: "fundus", q: "", cat: "Alle", filters: new Set(), files: [], token: "",
};

// ---------------- Demo-Daten ----------------
const DEMO_KEY = "fundus-demo-v1";
function demoSeed() {
  const ing = (s) => s.split(";").map((x) => { const [amount, unit, name, note = ""] = x.split("|"); return { amount, unit, name, note }; });
  const base = { tags: [], ai_flags: [], images: [], favorite: false, notes: "", duplicate_of: null, source_url: null, status: "fundus", thermomix: false };
  const now = Date.now();
  return {
    recipes: [
      { ...base, id: "d1", kcal: 520, chol: "senkend", chol_note: "Linsen, Kichererbsen und Tahini bringen lösliche Ballaststoffe und gute Fette.", title: "Süßkartoffel-Linsen-Bowl mit Tahini", category: "Bowl", minutes: 35, servings: 4, ampel: "gruen", favorite: true,
        summary: "Ofensüßkartoffel, Belugalinsen und Grünkohl mit cremigem Zitronen-Tahini.", tags: ["vegan", "Vorkochen"],
        ingredients: ing("200|g|Belugalinsen;2|Stück|Süßkartoffeln;150|g|Grünkohl;1|Dose|Kichererbsen|abgetropft;3|EL|Tahini;1|Stück|Zitrone|Saft;½|Stück|Granatapfel;1|TL|Kurkuma"),
        steps: ["Ofen auf 200 °C vorheizen. Süßkartoffeln würfeln, mit Kurkuma würzen und 25 Minuten rösten.", "Linsen in der doppelten Menge Wasser 20 Minuten weich kochen.", "Grünkohl fein schneiden und mit etwas Zitronensaft weich massieren.", "Tahini mit Zitronensaft und 4 EL Wasser glatt rühren.", "Alles in Schalen anrichten, mit Granatapfelkernen bestreuen."],
        daily_dozen: { bohnen: 2, beeren: 0, obst: 1, kreuzbluetler: 1, blattgruen: 1, gemuese: 1, leinsamen: 0, nuesse: 1, gewuerze: 1, vollkorn: 0 },
        health_note: "Fast nur unverarbeitete Pflanzen, viele Ballaststoffe und reichlich Hülsenfrüchte.", health_tip: "1 EL gemahlene Leinsamen über die Bowl streuen.",
        source_account: "@greenkitchenstories", created_at: new Date(now - 864e5 * 9).toISOString() },
      { ...base, id: "d2", kcal: 380, chol: "neutral", chol_note: "Linsen wirken günstig, die Kokosmilch bringt etwas gesättigtes Fett.", title: "Rotes Linsen-Dal", category: "Hauptgericht", minutes: 25, servings: 4, ampel: "gruen", thermomix: true, tags: ["vegan", "schnell", "One-Pot"],
        summary: "Wärmendes Dal mit Kokos, Ingwer und Spinat.", ingredients: ing("250|g|rote Linsen;1|Dose|Paradeiser|gehackt;200|ml|Kokosmilch|light;100|g|Blattspinat;1|Stück|Zwiebel;2|Zehen|Knoblauch;1|TL|Kurkuma;1|TL|Garam Masala"),
        steps: ["Zwiebel, Knoblauch und Ingwer im Thermomix 5 Sek./Stufe 5 zerkleinern.", "Gewürze zugeben, 2 Min./100 °C/Stufe 1 dünsten.", "Linsen, Paradeiser, Kokosmilch und 400 ml Wasser zugeben, 18 Min./100 °C/Linkslauf/Stufe 1 garen.", "Spinat unterheben, abschmecken."],
        daily_dozen: { bohnen: 2, beeren: 0, obst: 0, kreuzbluetler: 0, blattgruen: 1, gemuese: 1, leinsamen: 0, nuesse: 0, gewuerze: 1, vollkorn: 0 },
        health_note: "Hülsenfrüchte und Gewürze im Mittelpunkt, Kokosmilch in kleiner Menge.", health_tip: "Mit Naturreis statt weißem Reis servieren.",
        source_account: "Cookidoo", created_at: new Date(now - 864e5 * 6).toISOString() },
      { ...base, id: "d3", kcal: 340, chol: "senkend", chol_note: "Hafer, Leinsamen und Walnüsse gelten als besonders günstig.", title: "Overnight Oats mit Beeren", category: "Frühstück", minutes: 5, servings: 2, ampel: "gruen", tags: ["schnell", "vegan", "für Kinder"],
        summary: "Haferflocken über Nacht eingeweicht, mit Beeren und Walnüssen.", ingredients: ing("100|g|Haferflocken|Vollkorn;300|ml|Hafermilch;200|g|Heidelbeeren|TK geht auch;2|EL|Leinsamen|gemahlen;30|g|Walnüsse;1|Prise|Zimt"),
        steps: ["Haferflocken, Leinsamen, Zimt und Hafermilch verrühren und über Nacht kühl stellen.", "Morgens mit Beeren und gehackten Walnüssen servieren."],
        daily_dozen: { bohnen: 0, beeren: 2, obst: 0, kreuzbluetler: 0, blattgruen: 0, gemuese: 0, leinsamen: 1, nuesse: 1, gewuerze: 1, vollkorn: 2 },
        health_note: "Ein Daily-Dozen-Frühstück: Vollkorn, Beeren, Leinsamen und Nüsse.", health_tip: "Eine geriebene Karotte unterrühren macht daraus Carrot-Cake-Oats.",
        source_account: "@nutritionfacts.org", created_at: new Date(now - 864e5 * 3).toISOString() },
      { ...base, id: "d4", kcal: 290, chol: "neutral", chol_note: "Olivenöl statt Butter, aber kaum Ballaststoffe.", title: "Focaccia mit Oliven", category: "Brot & Gebäck", minutes: 150, servings: 8, ampel: "gelb", thermomix: true, tags: ["für Gäste", "Ofen"],
        summary: "Fluffiges Blech-Brot mit Oliven und Rosmarin.", ingredients: ing("500|g|Weizenmehl|Type 700;350|ml|Wasser;7|g|Trockenhefe;60|ml|Olivenöl;100|g|Oliven;2|Zweige|Rosmarin;1|TL|Salz"),
        steps: ["Teig im Thermomix 2 Min./Teigstufe kneten.", "2 Stunden gehen lassen.", "Aufs Blech drücken, Mulden formen, belegen.", "Bei 220 °C 20 Minuten backen."],
        daily_dozen: { bohnen: 0, beeren: 0, obst: 0, kreuzbluetler: 0, blattgruen: 0, gemuese: 0, leinsamen: 0, nuesse: 0, gewuerze: 1, vollkorn: 0 },
        health_note: "Weißmehl und reichlich Öl machen es zu einem Genussgericht.", health_tip: "Die Hälfte des Mehls durch Vollkorn-Dinkelmehl ersetzen.",
        source_account: "@ottolenghi", created_at: new Date(now - 864e5 * 1).toISOString() },
      { ...base, id: "d5", kcal: 560, chol: "senkend", chol_note: "Vollkorn, Brokkoli und Cashews statt Schlagobers.", status: "eingang", title: "Brokkoli-Pasta mit Cashewcreme", category: "Hauptgericht", minutes: 20, servings: 4, ampel: "gruen", thermomix: true, tags: ["schnell", "vegan", "für Kinder"],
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
function demoSave() { try { localStorage.setItem(DEMO_KEY, JSON.stringify({ recipes: S.recipes, ratings: S.ratings, plan: S.plan, shop: S.shop, dz: S.dz })); } catch {} }
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

// ---------------- Verbindung und Schnellstart ----------------
// Die Supabase-Bibliothek lädt nebenbei. Bis dahin zeigt die App schon den gespeicherten Stand.
const sbReady = DEMO ? Promise.resolve() : new Promise((ok, no) => {
  if (window.supabase) return ok();
  const el = $("#sb-lib"), fail = () => no(new Error("Keine Verbindung zum Server"));
  el.addEventListener("load", ok); el.addEventListener("error", fail); setTimeout(fail, 20000);
}).then(() => { sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } }); });
sbReady.catch(() => {});

// Letzter Stand am Gerät (ohne Import-Schlüssel), wird beim Abmelden gelöscht
const CACHE_KEY = "fundus-stand-v1";
const CACHED = ["me", "members", "recipes", "ratings", "imports", "plan", "shop", "dz"];
function storedUid() {
  try { return JSON.parse(localStorage.getItem(`sb-${new URL(CFG.supabaseUrl).hostname.split(".")[0]}-auth-token`))?.user?.id || null; } catch { return null; }
}
function cacheLoad(uid) {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY));
    if (!c || c.me?.user_id !== uid) return false;
    for (const k of CACHED) if (c[k]) S[k] = c[k];
    return true;
  } catch { return false; }
}
function cacheClear() { clearTimeout(cacheSave.t); try { localStorage.removeItem(CACHE_KEY); } catch {} }
function cacheNow() {
  clearTimeout(cacheSave.t); cacheSave.t = 0;
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(CACHED.map((k) => [k, S[k]])))); } catch {}
}
function cacheSave() { if (DEMO || !S.me) return; clearTimeout(cacheSave.t); cacheSave.t = setTimeout(cacheNow, 400); }
window.addEventListener("pagehide", () => { if (cacheSave.t) cacheNow(); });

// Änderungen gehen der Reihe nach an den Server; die Anzeige wartet nicht darauf
const W = { chain: Promise.resolve(), pending: 0, count: 0 };
function push(job) {
  W.pending++; W.count++;
  const p = W.chain.then(async () => {
    await sbReady;
    const { data, error } = await job();
    if (error) throw error;
    return data;
  }).finally(() => { W.pending--; W.count++; });
  W.chain = p.then(cacheSave, () => {});
  return p;
}

// ---------------- Daten-Schicht ----------------
const api = {
  async load() {
    if (DEMO) {
      const d = demoLoad();
      S.recipes = d.recipes; S.ratings = d.ratings; S.imports = []; S.plan = d.plan || []; S.shop = d.shop || {}; S.dz = d.dz || {};
      S.me = { user_id: "me", name: "Du" };
      S.members = [{ user_id: "me", name: "Du" }, { user_id: "frau", name: "Partnerin" }, { user_id: "sohn", name: "Sohn" }];
      S.token = "demo-schluessel";
      return;
    }
    await sbReady;
    const uid = (await sb.auth.getSession()).data.session?.user?.id;
    if (!uid) throw new Error("Keine Verbindung zum Server");
    const since = new Date(Date.now() - 864e5 * 62);
    for (let i = 0; i < 4; i++) {
      await W.chain;                 // erst eigene Änderungen fertig speichern
      const before = W.count;
      const [m, r, rt, im, wp, si, tk, dz] = await Promise.all([
        sb.from("fundus_members").select("user_id,name"),
        sb.from("recipes").select("*").neq("status", "verworfen").order("created_at", { ascending: false }),
        sb.from("recipe_ratings").select("recipe_id,user_id,stars"),
        sb.from("fundus_imports").select("*").gte("created_at", new Date(Date.now() - 864e5 * 2).toISOString()).order("created_at", { ascending: false }),
        sb.from("week_plan").select("*").order("created_at"),
        sb.from("shopping_items").select("*"),
        S.token ? { data: S.token } : sb.rpc("fundus_my_token"),
        sb.from("daily_dozen_log").select("day,counts").eq("user_id", uid).gte("day", dayKey(since)),
      ]);
      if (m.error) throw m.error;
      if (r.error) throw r.error;
      const meRow = (m.data || []).find((x) => x.user_id === uid);
      if (!meRow) throw Object.assign(new Error("Dieses Konto ist noch nicht als Familienmitglied eingetragen (Tabelle fundus_members)."), { noMember: true });
      if (W.count !== before) continue;   // währenddessen wurde etwas geändert: nochmals laden statt überschreiben
      S.members = m.data; S.me = meRow; S.recipes = r.data || [];
      if (!tk.error) S.token = tk.data || "";
      if (!rt.error) { S.ratings = {}; for (const x of rt.data || []) (S.ratings[x.recipe_id] ||= {})[x.user_id] = x.stars; }
      if (!im.error) S.imports = im.data || [];
      if (!wp.error) S.plan = wp.data || [];
      if (!si.error) S.shop = Object.fromEntries((si.data || []).map((x) => [x.key, x]));
      if (!dz.error) S.dz = Object.fromEntries((dz.data || []).map((x) => [x.day, x.counts || {}]));
      cacheSave();
      return;
    }
  },
  // ---- Tägliches Dutzend (nur die eigenen Häkchen) ----
  async dzSet(day, counts) {
    S.dz[day] = counts;
    if (DEMO) return demoSave();
    await push(() => sb.from("daily_dozen_log").upsert({ user_id: S.me.user_id, day, counts, updated_at: new Date().toISOString() }));
  },
  // ---- Wochenplan ----
  async planAdd(recipe_id, portions) {
    const row = { id: newId(), recipe_id, portions, day: null, done: false, created_at: new Date().toISOString() };
    if (DEMO) { S.plan.push(row); return demoSave(); }
    S.plan.push(row);
    await push(() => sb.from("week_plan").insert({ id: row.id, recipe_id, portions }));
  },
  async planUpdate(id, patch) {
    Object.assign(S.plan.find((x) => x.id === id) || {}, patch);
    if (DEMO) return demoSave();
    await push(() => sb.from("week_plan").update(patch).eq("id", id));
  },
  async planRemove(id) {
    S.plan = S.plan.filter((x) => x.id !== id);
    if (DEMO) return demoSave();
    await push(() => sb.from("week_plan").delete().eq("id", id));
  },
  async planClear() {
    S.plan = []; S.shop = {};
    if (DEMO) return demoSave();
    await Promise.all([
      push(() => sb.from("week_plan").delete().not("id", "is", null)),
      push(() => sb.from("shopping_items").delete().neq("key", "")),
    ]);
  },
  // ---- Einkaufsliste ----
  async shopSet(key, patch) {
    const row = { ...(S.shop[key] || { key, manual: false, label: null, checked: false }), ...patch, updated_at: new Date().toISOString() };
    S.shop[key] = row;
    if (DEMO) return demoSave();
    await push(() => sb.from("shopping_items").upsert(row));
  },
  async shopRemove(key) {
    delete S.shop[key];
    if (DEMO) return demoSave();
    await push(() => sb.from("shopping_items").delete().eq("key", key));
  },
  async newToken() {
    if (DEMO) return "demo-" + newId().slice(0, 8);
    const { data, error } = await sb.rpc("fundus_new_token");
    if (error) throw error;
    return data;
  },
  async update(id, patch) {
    const r = S.recipes.find((x) => x.id === id);
    Object.assign(r, patch);
    if (DEMO) return demoSave();
    await push(() => sb.from("recipes").update(patch).eq("id", id));
  },
  async remove(id) {
    S.recipes = S.recipes.filter((x) => x.id !== id);
    if (DEMO) return demoSave();
    await push(() => sb.from("recipes").update({ status: "verworfen" }).eq("id", id));
  },
  async rate(id, stars) {
    const mine = S.me.user_id;
    (S.ratings[id] ||= {})[mine] = stars;
    if (DEMO) return demoSave();
    await push(() => sb.from("recipe_ratings").upsert({ recipe_id: id, user_id: mine, stars, updated_at: new Date().toISOString() }));
  },
  async dismissImport(id) {
    S.imports = S.imports.filter((x) => x.id !== id);
    if (DEMO) return;
    await push(() => sb.rpc("fundus_dismiss_import", { p_import: id }));
  },
  async refreshImports() {
    if (DEMO) return false;
    const before = S.imports.filter(busy).length;
    await sbReady;
    const { data, error } = await sb.from("fundus_imports").select("*").gte("created_at", new Date(Date.now() - 864e5 * 2).toISOString()).order("created_at", { ascending: false });
    if (error) throw error;
    S.imports = data || [];
    const now = S.imports.filter(busy).length;
    return now !== before;
  },
  // ---- Kalorien und Cholesterin-Wirkung von Claude schätzen lassen (höchstens 15 Rezepte pro Aufruf) ----
  async kcal(ids) {
    let res = {}, chol = {};
    if (DEMO) {
      await new Promise((r) => setTimeout(r, 600));
      for (const id of ids) { res[id] = 400 + Math.round(Math.random() * 20) * 10; chol[id] = { chol: "senkend", chol_note: "Hülsenfrüchte und Gemüse liefern lösliche Ballaststoffe." }; }
    } else {
      const { data } = await sb.auth.getSession();
      const r = await fetch(FN_URL, {
        method: "POST", body: JSON.stringify({ action: "kcal", ids }),
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + data.session.access_token, apikey: CFG.supabaseAnonKey },
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok || !body.ok) throw new Error(body.meldung || `Fehler ${r.status}`);
      res = body.kcal || {}; chol = body.chol || {};
    }
    for (const [id, k] of Object.entries(res)) { const x = S.recipes.find((y) => y.id === id); if (x) x.kcal = k; }
    for (const [id, c] of Object.entries(chol)) { const x = S.recipes.find((y) => y.id === id); if (x) Object.assign(x, c); }
    W.count++;
    DEMO ? demoSave() : cacheSave();
    return new Set([...Object.keys(res), ...Object.keys(chol)]).size;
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

// ---------------- Einbandfarben ----------------
// Jedes Rezept ist ein Buch im Fundus. Die Farben des Einbands kommen aus seinen Zutaten:
// Helligkeit immer ≤ 0,55 (OKLCH), damit weiße Schrift überall mindestens 4,5:1 Kontrast hat.
const INK = [
  [/matcha|grüntee|edamame|avocado|limette/, ".51 .115 132"],
  [/heidelbeer|brombeer|melanzani|aubergine|zwetschk|pflaume|powidl|holunder/, ".42 .12 300"],
  [/rote bete|rote rübe|rotkraut|blaukraut|weihnachtskraut|granatapfel|radicchio|rotwein/, ".44 .14 350"],
  [/tomate|paradeis|paprika|chili|erdbeer|himbeer|kirsch|shakshuka|harissa|gochujang/, ".51 .165 28"],
  [/süßkartoffel|karotte|möhre|kürbis|marille|aprikose|orange|mango|rote linse|rotes linsen/, ".55 .135 50"],
  [/thunfisch|sardine|makrele|forelle|kabeljau|muschel|miso|nori|alge/, ".45 .085 235"],
  [/lachs|garnele|shrimp/, ".54 .13 35"],
  [/spinat|grünkohl|mangold|brokkoli|broccoli|rosenkohl|kohlsprosse|wirsing|pak ?choi|rucola|salat|erbse|zucchini|gurke|lauch|spargel|basilikum|petersilie|salbei|rosmarin|kraut/, ".45 .10 152"],
  [/zitrone|ingwer|kurkuma|curry|mais|mchadi|honig|safran|ananas|banane|eierlikör|senf/, ".55 .108 88"],
  [/kidneybohne|lobio|rote bohne/, ".43 .115 18"],
  [/linse|kichererbse|bohne|hummus|falafel/, ".53 .10 66"],
  [/kakao|schoko|kaffee|espresso|haselnuss|walnuss|nuss|maroni|zimt/, ".41 .07 45"],
  [/rind|steak|faschiert|hackfleisch|beef|bulgogi|tafelspitz|lamm|wild|speck/, ".43 .11 25"],
  [/pilz|champignon|shiitake|seitling|trüffel/, ".44 .045 65"],
  [/schwein|schinken|schnitzel|truthahn|pute|huhn|hähnchen|hendl|chicken/, ".51 .10 42"],
  [/hafer|dinkel|vollkorn|roggen|brot|müsli|sesam|tahin|cashew|mandel/, ".49 .075 72"],
  [/oliven(?!öl)|kapern/, ".45 .07 118"],
  [/kartoffel|erdäpfel|gnocchi|nudel|pasta|topfen|käse|butter|obers|sahne|vanille/, ".53 .088 78"],
];
const INK_CAT = { "Frühstück": ".52 .11 60", "Hauptgericht": ".47 .12 30", "Suppe": ".53 .13 45", "Salat": ".46 .11 145", "Bowl": ".47 .09 170", "Beilage": ".48 .09 115",
  "Brot & Gebäck": ".49 .08 65", "Süßes": ".46 .13 355", "Snack": ".51 .11 80", "Sauce & Dip": ".48 .14 32", "Getränk": ".47 .09 200" };
const inkCache = new Map();
function cover(r) {
  const names = (r.ingredients || []).map((i) => i.name).join("|"), key = r.title + "¦" + names + r.category;
  if (inkCache.has(key)) return inkCache.get(key);
  const title = String(r.title || "").toLowerCase(), found = [];
  const add = (text) => {
    INK.map(([re, c]) => [text.search(re), c]).filter(([p]) => p >= 0).sort((a, b) => a[0] - b[0]).forEach(([, c]) => { if (!found.includes(c)) found.push(c); });
  };
  add(title);                                                         // Titel prägt den Einband …
  (r.ingredients || []).forEach((i) => found.length < 3 && add(String(i.name || "").toLowerCase()));  // … dann die Zutaten der Reihe nach
  const base = INK_CAT[r.category] || ".44 .10 150";
  if (!found.length) found.push(base);
  while (found.length < 3) { const [l, c, h] = found[0].split(" ").map(Number); found.push(`${(l - 0.05).toFixed(2)} ${c} ${(h + (found.length === 1 ? 24 : 336)) % 360}`); }
  // Nebenfarben höchstens 60° vom Grundton entfernt, sonst wird der Verlauf grau und schmutzig
  const h0 = +found[0].split(" ")[2];
  for (const i of [1, 2]) {
    const [l, c, h] = found[i].split(" ").map(Number), d = ((h - h0 + 540) % 360) - 180;
    found[i] = `${l} ${c} ${Math.round(h0 + Math.max(-60, Math.min(60, d)) + 360) % 360}`;
  }
  const css = `--a:oklch(${found[0]});--b:oklch(${found[1]});--c:oklch(${found[2]})`;
  inkCache.set(key, css); return css;
}
const shortTime = (m) => (m >= 60 && m % 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")} Std` : minutesText(m));
const thumb = (r) => `<span class="cv mini" style="${cover(r)}" aria-hidden="true"></span>`;

// Einband wächst zur Rezeptseite (View Transitions, wo verfügbar)
function morph(from, update, to) {
  if (!from || !document.startViewTransition || document.hidden || matchMedia("(prefers-reduced-motion:reduce)").matches) return update();
  let el = null;
  from.style.viewTransitionName = "einband";
  const vt = document.startViewTransition(() => {
    from.style.viewTransitionName = ""; update();
    el = to(); if (el) el.style.viewTransitionName = "einband";
  });
  vt.ready.catch(() => {});
  vt.finished.catch(() => {}).then(() => { if (el) el.style.viewTransitionName = ""; });
}

// ---------------- Hilfen ----------------
// Nur neu zeichnen, wenn sich wirklich etwas geändert hat (kein Flackern, Eingaben bleiben stehen)
function setHTML(el, html) {
  if (el._html === html) return false;
  el.innerHTML = html; el._html = html; return true;
}
function toast(text, ms = 2600) {
  const t = $("#toast"); t.textContent = text; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), ms);
}
function avgStars(id) {
  const v = Object.values(S.ratings[id] || {});
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
}
const isFav = (r) => r.favorite || avgStars(r.id) >= 4.5;
const minutesText = (m) => (!m ? "" : m < 60 ? `${m} Min` : `${Math.floor(m / 60)} Std ${m % 60 ? (m % 60) + " Min" : ""}`.trim());
const dozenCount = (r) => DOZEN.filter(([k]) => (r.daily_dozen?.[k] || 0) > 0).length;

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
  const title = { fundus: "Fundus", woche: "Woche", eingang: "Eingang", neu: "Hinzufügen", mehr: "Mehr" }[view];
  $("#view-title").textContent = title; $("#mini-title").textContent = title;
  $("#view-date").textContent = new Date().toLocaleDateString("de-AT", { weekday: "long", day: "numeric", month: "long" });
  render();
  window.scrollTo(0, 0);
}
// Import in Arbeit: sammelt noch Seiten oder wird gerade gelesen
const busy = (x) => x.status === "sammelt" || x.status === "laeuft";

function render() {
  const inbox = S.recipes.filter((r) => r.status === "eingang");
  const running = S.imports.filter(busy).length;
  const badge = $("#inbox-badge"); badge.hidden = !(inbox.length + running); badge.textContent = inbox.length + running;
  if (S.view === "fundus") renderFundus();
  if (S.view === "woche") renderWeek();
  if (S.view === "eingang") renderInbox(inbox);
  if (S.view === "neu") renderNew();
  if (S.view === "mehr") renderMore();
}

function renderFundus() {
  const all = S.recipes.filter((r) => r.status === "fundus");
  const cats = CATEGORIES.filter((c) => all.some((r) => r.category === c));
  setHTML($("#cat-chips"), ["Alle", ...cats].map((c) => `<button class="chip ${S.cat === c ? "on" : ""}" aria-pressed="${S.cat === c}" data-cat="${esc(c)}">${esc(c)}</button>`).join(""));
  const F = [["fav", "♥ Lieblinge"], ["tm", "Thermomix"], ["quick", "bis 30 Min"], ["green", "Grüne Ampel"], ["chol", "Cholesterinsenkend"], ["new", "Noch nicht bewertet"]];
  setHTML($("#filter-chips"), F.map(([k, l]) => `<button class="chip ${S.filters.has(k) ? "on" : ""}" aria-pressed="${S.filters.has(k)}" data-f="${k}">${l}</button>`).join(""));
  const q = S.q.toLowerCase().trim();
  const list = all.filter((r) => {
    if (S.cat !== "Alle" && r.category !== S.cat) return false;
    if (S.filters.has("fav") && !isFav(r)) return false;
    if (S.filters.has("tm") && !r.thermomix) return false;
    if (S.filters.has("quick") && !(r.minutes && r.minutes <= 30)) return false;
    if (S.filters.has("green") && r.ampel !== "gruen") return false;
    if (S.filters.has("chol") && r.chol !== "senkend") return false;
    if (S.filters.has("new") && Object.keys(S.ratings[r.id] || {}).length) return false;
    if (!q) return true;
    const hay = [r.title, r.summary, r.category, r.source_account, ...(r.tags || []), ...(r.ingredients || []).map((i) => i.name)].join(" ").toLowerCase();
    return q.split(/\s+/).every((w) => hay.includes(w));
  });
  const pure = S.cat === "Alle" && !S.filters.size && !q;
  $("#count").textContent = pure ? `${all.length} Rezepte` : `${list.length} von ${all.length} Rezepten`;
  const feat = pure && all.length > 3 ? todaysPick(all) : null;
  setHTML($("#feature"), feat ? `<button class="cv rc feat" data-open="${esc(feat.r.id)}" style="${cover(feat.r)}">
      <span class="eye"><span class="cat">${feat.label}</span></span>
      <h3>${esc(feat.r.title)}</h3>
      ${feat.r.summary ? `<p class="sum">${esc(feat.r.summary)}</p>` : ""}
      <span class="foot"><span>${[feat.r.category, shortTime(feat.r.minutes), feat.r.kcal ? feat.r.kcal + " kcal" : ""].filter(Boolean).map(esc).join(" · ")}</span></span>
    </button>` : "");
  setHTML($("#list"), list.length ? list.map((r) => {
    const st = avgStars(r.id), facts = [shortTime(r.minutes), r.kcal ? `${r.kcal} kcal` : ""].filter(Boolean).join(" · ");
    return `<button class="cv rc" data-open="${esc(r.id)}" style="${cover(r)}">
      ${planned(r.id) ? `<i class="ribbon" aria-hidden="true"></i>` : ""}
      <span class="eye"><span class="amp ${esc(r.ampel)}" role="img" aria-label="${esc(AMPEL[r.ampel] || "")}"></span><span class="cat">${esc(r.category || "")}</span></span>
      <h3>${esc(r.title)}</h3>
      ${planned(r.id) ? `<span class="inplan">Diese Woche</span>` : ""}
      <span class="foot"><span>${facts}</span>${st || isFav(r) ? `<span class="stars">${isFav(r) ? '<span class="heart" role="img" aria-label="Familienliebling">♥</span> ' : ""}${st ? `<i aria-hidden="true">★</i> ${st.toFixed(1).replace(".", ",")}` : ""}</span>` : ""}</span>
    </button>`;
  }).join("")
    : `<div class="empty"><h3>${all.length ? "Nichts gefunden" : "Noch keine Rezepte"}</h3><p>${all.length ? "Probiere einen anderen Suchbegriff oder Filter." : "Schick deine ersten Screenshots über „Hinzufügen“ oder den iPhone-Kurzbefehl."}</p></div>`);
}

// Heute geplantes Gericht, sonst jeden Tag eine andere Idee (bevorzugt grüne Ampel, nicht schon im Plan)
function todaysPick(all) {
  const d = new Date(), day = ((d.getDay() + 6) % 7) + 1;
  const e = S.plan.find((x) => x.day === day && !x.done && all.some((r) => r.id === x.recipe_id));
  if (e) return { r: all.find((r) => r.id === e.recipe_id), label: "Heute auf dem Tisch" };
  const meals = all.filter((r) => ["Hauptgericht", "Bowl", "Suppe", "Salat"].includes(r.category) && !planned(r.id)), green = meals.filter((r) => r.ampel === "gruen");
  const pool = (green.length > 2 ? green : meals.length ? meals : all).map((r) => r.id).sort();
  const n = Math.floor((d - d.getTimezoneOffset() * 6e4) / 864e5);
  return { r: all.find((r) => r.id === pool[n % pool.length]), label: "Idee für heute" };
}

function renderInbox(inbox) {
  $("#imports").innerHTML = S.imports.filter((x) => x.status !== "fertig" || (x.recipe_count === 0 && x.message)).slice(0, 5).map((x) =>
    x.status === "sammelt"
      ? `<div class="imp"><span class="spin"></span><span>${x.image_count === 1 ? "1 Seite" : x.image_count + " Seiten"} erhalten, warte kurz auf weitere …</span></div>`
    : x.status === "laeuft"
      ? `<div class="imp"><span class="spin"></span><span>${x.image_count === 1 ? "1 Bild" : x.image_count + " Bilder"} werden gelesen …</span></div>`
      : `<div class="imp err"><span>⚠︎</span><span class="m">${esc(x.message || "Import fehlgeschlagen.")}</span><button class="impx" data-impx="${esc(x.id)}" aria-label="Meldung entfernen">✕</button></div>`).join("");
  const changed = setHTML($("#inbox"), inbox.length ? inbox.map((r) => {
    const dup = r.duplicate_of && S.recipes.find((x) => x.id === r.duplicate_of);
    return `<div class="swipe" data-id="${esc(r.id)}">
      <div class="under"><span class="l">Verwerfen</span><span class="r">Übernehmen</span></div>
      <div class="ic" data-open="${esc(r.id)}">
        ${thumb(r)}<div><h3><span class="amp ${esc(r.ampel)}"></span>${esc(r.title)}</h3>
          <div class="meta">${esc(r.category || "")}${r.minutes ? " · " + minutesText(r.minutes) : ""}${r.source_account ? " · " + esc(r.source_account) : ""}</div>
          <p class="sum">${esc(r.summary || "")}</p>
          ${dup ? `<span class="flag dup">Ähnlich wie „${esc(dup.title)}“</span>` : ""}${(r.ai_flags || []).map((f) => `<span class="flag">${esc(f)}</span>`).join("")}
        </div>
        <div class="acts"><button class="btn small warn" data-act="drop">Verwerfen</button><button class="btn small" data-act="keep">Übernehmen</button></div>
      </div></div>`;
  }).join("") : (S.imports.some(busy) ? "" : `<div class="empty"><h3>Eingang ist leer</h3><p>Neue Rezepte aus Screenshots erscheinen hier zur Kontrolle.</p></div>`));
  if (changed) $$("#inbox .swipe").forEach(bindSwipe);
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
function decide(id, keep) {
  return safe(() => (keep ? api.update(id, { status: "fundus" }) : api.remove(id)),
    () => { toast(keep ? "In den Fundus übernommen" : "Verworfen"); render(); });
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

function renderDozen() {
  const d = new Date(); d.setDate(d.getDate() + S.dzDay);
  const key = dayKey(d), c = S.dz[key] || {};
  const sum = DD.reduce((a, [k, , , max]) => a + Math.min(c[k] || 0, max), 0);
  const label = S.dzDay === 0 ? "Heute" : S.dzDay === -1 ? "Gestern"
    : d.toLocaleDateString("de-AT", { weekday: "short", day: "numeric", month: "numeric" });
  const row = ([k, name, ic, max, info]) => {
    const n = Math.min(c[k] || 0, max);
    return `<li class="${n >= max ? "full" : ""}">
      <span class="dd-ic" aria-hidden="true">${ic}</span>
      <button class="dd-name" data-ddinfo="${k}" aria-expanded="${S.dzInfo === k}">${esc(name)}<span class="i" aria-hidden="true">i</span></button>
      <span class="dd-box">${Array.from({ length: max }, (_, i) => `<button class="dd-c ${i < n ? "on" : ""}" data-dd="${k}" data-i="${i}" aria-pressed="${i < n}" aria-label="${esc(name)} Portion ${i + 1}"></button>`).join("")}</span>
      ${S.dzInfo === k ? `<p class="dd-info">${esc(info)}</p>` : ""}
    </li>`;
  };
  $("#dozen").innerHTML = `
    <div class="dd-head">
      <button class="nav" data-ddday="-1" aria-label="Tag zurück">‹</button>
      <div><div class="ring" role="progressbar" aria-label="Portionen" aria-valuemin="0" aria-valuemax="${DD_TOTAL}" aria-valuenow="${sum}" style="--p:${(sum / DD_TOTAL) * 100}%"><b>${sum}</b><small>von ${DD_TOTAL}</small></div><b>${esc(label)}</b></div>
      <button class="nav" data-ddday="1" aria-label="Tag vor" ${S.dzDay >= 0 ? "disabled" : ""}>›</button>
    </div>
    <ul class="dd">${DD.map(row).join("")}</ul>
    <h3 class="wday">Nahrungsergänzung</h3>
    <ul class="dd">${DD_EXTRA.map(row).join("")}</ul>
    <p class="hint">Antippen hakt eine Portion ab, nochmal antippen nimmt sie zurück. Auf den Namen tippen zeigt, was eine Portion ist. Deine Häkchen sieht nur du.</p>`;
}

// ---------------- Kalorien und Cholesterin ----------------
// Fehlt die Datenbankspalte noch, ist r.chol undefined: dann nichts anzeigen oder anfordern.
const cholMissing = (r) => (DEMO ? !r.chol : r.chol === null);
const kcalMissing = () => S.recipes.filter((r) => (!r.kcal || cholMissing(r)) && (r.ingredients || []).length);
function renderKcalBox() {
  const n = kcalMissing().length, busyNow = !!S.kcalBusy;
  $("#kcal-box").innerHTML = `<h3>Kalorien und Cholesterin</h3>
    <p>Claude schätzt beim Einlesen die Kalorien pro Portion und ob ein Gericht den Cholesterinspiegel eher senkt oder erhöht. Nach dem Bearbeiten der Zutaten wird neu gerechnet.</p>
    ${busyNow ? `<p><b>Rechne … ${S.kcalBusy}</b></p>`
      : n ? `<button class="btn" data-kcalall>Für ${n} ${n === 1 ? "Rezept" : "Rezepte"} berechnen</button>`
      : `<p class="hint">Alle Rezepte sind berechnet.</p>`}
    <p class="hint">Kalorien nach üblichen Nährwerttabellen, bei ungenauen Mengen etwa ±15 %. Die Cholesterin-Angabe ist eine Einschätzung nach den Zutaten und ersetzt keinen ärztlichen Rat.</p>`;
}
async function kcalAll() {
  if (S.kcalBusy) return;
  const ids = kcalMissing().map((r) => r.id);
  let done = 0;
  try {
    for (let i = 0; i < ids.length; i += 10) {
      S.kcalBusy = `${Math.min(i + 10, ids.length)} von ${ids.length}`; renderKcalBox();
      done += await api.kcal(ids.slice(i, i + 10));
    }
    toast(`${done} ${done === 1 ? "Rezept" : "Rezepte"} berechnet`);
  } catch (e) { toast("Fehler: " + e.message, 5000); }
  S.kcalBusy = ""; renderKcalBox(); render();
}

function renderMore() {
  renderDozen();
  $("#me-name").textContent = S.me?.name || "–";
  $("#members").textContent = "Familie: " + S.members.map((m) => m.name).join(", ");
  renderKcalBox();
  $("#app-version").textContent = "App-Version " + APP_VERSION + (DEMO ? " · Demo-Modus" : "");
}

// ---------------- Woche: Plan und Einkaufsliste ----------------
const DAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
const UNIT_SAME = { Stk: "Stück", Dosen: "Dose", Prisen: "Prise", Zehen: "Zehe", Scheiben: "Scheibe", Packung: "Pkg", Packungen: "Pkg" };
const SKIP = /^(wasser|heißes wasser|kaltes wasser|warmes wasser)$/i;
const planned = (id) => S.plan.find((e) => e.recipe_id === id && !e.done);

// Zutaten aller noch nicht gekochten Gerichte zusammenzählen
// ---- Supermarkt-Abteilungen, in der Reihenfolge eines typischen Rundgangs ----
const AISLES = [
  ["obst", "Obst & Gemüse"], ["brot", "Brot & Gebäck"], ["kuehl", "Kühlregal"], ["fleisch", "Fleisch & Fisch"],
  ["trocken", "Nudeln, Reis & Hülsenfrüchte"], ["dose", "Konserven & Saucen"], ["backen", "Backen, Öl & Gewürze"],
  ["frueh", "Frühstück & Aufstriche"], ["nuss", "Nüsse, Samen & Trockenobst"], ["tk", "Tiefkühl"],
  ["getraenk", "Getränke"], ["sonst", "Sonstiges"],
];
// Zuordnung über Stichworte. Die Reihenfolge der Regeln ist wichtig:
// z. B. „Kokosmilch“ ist Konserve, nicht Kühlregal; „Paprikapulver“ ist Gewürz, nicht Gemüse.
const AISLE_RULES = [
  ["tk", /\btk\b|tiefgekühlt|tiefkühl|gefroren/],
  ["obst", /zuckerschote|grüne bohne|fisolen|frühlingszwiebel|jungzwiebel|chilischote|paprikaschote|zitronensaft|limettensaft|zitronenschale/],
  ["dose", /kokosmilch|kokoscreme|passiert|tomatenmark|paradeisermark|pizzatomaten|gehackte (tomaten|paradeiser)|in der dose|aus der dose|sojasauce|sojasoße|tamari|senf|ketchup|pesto|currypaste|kapern|oliven(?!öl)|essiggurk|cornichon|sriracha|tahin/],
  ["fleisch", /huhn|hähnchen|hendl|pute|truthahn|rind|kalb|schwein|faschiert|hackfleisch|speck|schinken|wurst|salami|lachs|thunfisch|fisch|garnele|shrimp|forelle|kabeljau|dorsch/],
  ["frueh", /haferflocken|dinkelflocken|müsli|granola|cornflakes|ahornsirup|agavendicksaft|agavensirup|dattelsirup|reissirup|honig|marmelade|konfitüre|nussmus|mandelmus|cashewmus|erdnussbutter|erdnussmus/],
  ["kuehl", /milch|joghurt|jogurt|topfen|quark|käse|parmesan|feta|mozzarella|burrata|ricotta|butter|schlagobers|obers|sahne|rahm|crème|creme fra|skyr|margarine|tofu|tempeh|seitan|hummus|(^|\s)(ei|eier|eigelb|eiklar)(\s|$)/],
  ["backen", /mehl|stärke|zucker|hefe|backpulver|natron|vanille|kakao|schokolade|kuvertüre|salz|pfeffer|gewürz|curry|kurkuma|kreuzkümmel|kümmel|pulver|zimt|muskat|chiliflocken|oregano|thymian|majoran|lorbeer|kardamom|nelke|garam|ras el|za.?atar|sumach|cayenne|piment|öl\b|öl$|essig|brühe|suppenwürze|suppenwürfel|fond\b|agar|gelatine|getrocknet.*(rosmarin|basilikum|petersilie)/],
  ["nuss", /nuss|nüsse|mandel|cashew|pinien|kern|sesam|leinsamen|chia|hanfsamen|samen|rosinen|sultaninen|datteln|cranberr|getrocknete|kokosraspel|kokosflocken/],
  ["trocken", /nudel|pasta|spaghetti|penne|fusilli|farfalle|lasagne|tagliatelle|gnocchi|reis|risotto|quinoa|couscous|bulgur|hirse|buchweizen|polenta|grieß|gries|linsen|bohnen|kichererbsen|spalterbsen|graupen|rollgerste/],
  ["brot", /brot|semmel|weckerl|gebäck|baguette|toast|wrap|tortilla|pita|fladen|brösel|blätterteig|pizzateig/],
  ["obst", /apfel|äpfel|birne|banane|beere|zitrone|limette|orange|mandarine|grapefruit|mango|ananas|kiwi|traube|pfirsich|marille|aprikose|zwetschk|pflaume|kirsch|melone|granatapfel|feige|avocado|tomate|paradeiser|gurke|paprika|zucchini|melanzani|aubergine|karotte|möhre|sellerie|lauch|porree|zwiebel|schalotte|knoblauch|ingwer|kartoffel|erdäpfel|kürbis|brokkoli|broccoli|karfiol|blumenkohl|kohl|kraut|kohlsprossen|spinat|mangold|salat|rucola|vogerl|feldsalat|kresse|radieschen|rettich|rübe|rote bete|pastinake|fenchel|spargel|pilz|champignon|seitling|shiitake|chili|petersilie|koriander|basilikum|schnittlauch|minze|dill|rosmarin|kren|meerrettich|mais|erbsen|edamame|sprossen|pak ?choi|artischocke|rhabarber|kräuter|jungzwiebel/],
  ["getraenk", /saft|wein|bier|mineral|sprudel|\btee\b|kaffee|limo/],
];
function aisleOf(name, unit = "") {
  const n = String(name || "").toLowerCase();
  if (/^dosen?$/i.test(unit) && !/tk/.test(n)) return "dose";
  for (const [k, re] of AISLE_RULES) if (re.test(n)) return k;
  return "sonst";
}

function shoppingList() {
  const map = new Map();
  for (const e of S.plan) {
    if (e.done) continue;
    const r = S.recipes.find((x) => x.id === e.recipe_id); if (!r) continue;
    const f = r.servings ? e.portions / r.servings : 1;
    for (const i of r.ingredients || []) {
      const name = String(i.name || "").trim(); if (!name || SKIP.test(name)) continue;
      const unit = UNIT_SAME[i.unit] || i.unit || "";
      const key = "z:" + name.toLowerCase() + "|" + unit.toLowerCase();
      const it = map.get(key) || { key, name, unit, sum: 0, hasNum: false, other: [], from: new Set() };
      const v = parseAmount(i.amount);
      if (v) { it.sum += v[v.length - 1] * f; it.hasNum = true; }
      else if (i.amount) it.other.push(i.amount);
      it.from.add(r.title);
      map.set(key, it);
    }
  }
  const items = [...map.values()].map((it) => {
    let n = it.sum, u = it.unit;
    if (u === "g" && n >= 1000) { n /= 1000; u = "kg"; }
    if (u === "ml" && n >= 1000) { n /= 1000; u = "l"; }
    const qty = [it.hasNum ? fmtNum(n) : "", u, ...it.other].filter(Boolean).join(" ");
    return { key: it.key, name: it.name, qty, from: [...it.from].join(", "), checked: !!S.shop[it.key]?.checked, aisle: aisleOf(it.name, it.unit) };
  });
  for (const x of Object.values(S.shop)) if (x.manual) items.push({ key: x.key, name: x.label, qty: "", from: "selbst ergänzt", checked: x.checked, manual: true, aisle: aisleOf(x.label) });
  return items.sort((a, b) => a.name.localeCompare(b.name, "de"));
}

function renderWeek() {
  const open = S.plan.filter((e) => !e.done).length;
  const list = shoppingList(), todo = list.filter((x) => !x.checked).length;
  setHTML($("#week-seg"), `<button data-wt="plan" class="${S.weekTab === "plan" ? "on" : ""}">Wochenplan${open ? ` <small>${open}</small>` : ""}</button><button data-wt="liste" class="${S.weekTab === "liste" ? "on" : ""}">Einkaufsliste${todo ? ` <small>${todo}</small>` : ""}</button>`);
  S.weekTab === "plan" ? renderPlan() : renderShop(list);
}

function renderPlan() {
  const el = $("#week");
  const rows = S.plan.map((e) => ({ e, r: S.recipes.find((x) => x.id === e.recipe_id) })).filter((x) => x.r);
  if (!rows.length) {
    setHTML(el, `<div class="empty"><h3>Noch nichts geplant</h3><p>Such im Fundus ein Rezept, öffne es und tippe auf „Zum Wochenplan“.</p><button class="btn" data-v="fundus">Rezept suchen</button></div>`);
    return;
  }
  const groups = [...DAYS.map((d, i) => [d, i + 1]), ["Noch ohne Tag", null]];
  const today = ((new Date().getDay() + 6) % 7) + 1;
  const strip = `<div class="strip">${DAYS.map((d, i) => {
    const g = rows.filter((x) => x.e.day === i + 1), x = g[0];
    return `<div class="${i + 1 === today ? "now" : ""}"><span aria-hidden="true">${d.slice(0, 2)}</span>${x
      ? `<button class="cv mini ${x.e.done ? "done" : ""}" data-open="${esc(x.r.id)}" style="${cover(x.r)}" aria-label="${d}: ${esc(x.r.title)}">${g.length > 1 ? `<b>${g.length}</b>` : ""}</button>` : `<i class="slot" aria-hidden="true"></i>`}</div>`;
  }).join("")}</div>`;
  setHTML(el, strip + groups.map(([label, day]) => {
    const g = rows.filter((x) => (x.e.day ?? null) === day);
    if (!g.length) return "";
    return `<h3 class="wday">${label}${day === today ? " <em>Heute</em>" : ""}</h3>` + g.map(({ e, r }) => `
      <div class="wk ${e.done ? "done" : ""}">
        <button class="wk-t" data-open="${esc(r.id)}">${thumb(r)}<span><span class="amp ${esc(r.ampel)}"></span>${esc(r.title)}<small>${[r.category, minutesText(r.minutes), r.kcal ? `${r.kcal} kcal` : ""].filter(Boolean).map(esc).join(" · ")}</small></span></button>
        <div class="wk-row">
          <select data-day="${esc(e.id)}" aria-label="Tag für ${esc(r.title)}"><option value="">Tag …</option>${DAYS.map((d, i) => `<option value="${i + 1}" ${e.day === i + 1 ? "selected" : ""}>${d}</option>`).join("")}</select>
          <div class="portions sm"><button data-wp="-1" data-e="${esc(e.id)}" aria-label="weniger Portionen">−</button><b>${e.portions}</b><button data-wp="1" data-e="${esc(e.id)}" aria-label="mehr Portionen">+</button></div>
          <button class="btn small alt ${e.done ? "on" : ""}" data-wdone="${esc(e.id)}">${e.done ? "✓ Gekocht" : "Gekocht"}</button>
          <button class="btn small warn x" data-wrm="${esc(e.id)}" aria-label="${esc(r.title)} aus dem Plan nehmen">✕</button>
        </div>
      </div>`).join("");
  }).join("") + `<p class="hint">Portionen bestimmen die Mengen auf der Einkaufsliste. Gekochte Gerichte zählen dort nicht mehr mit.</p>
    <div class="d-acts"><button class="btn quiet" data-wclear>Woche neu beginnen</button></div>`);
}

function renderShop(list) {
  const el = $("#week");
  const todo = list.filter((x) => !x.checked), done = list.filter((x) => x.checked);
  const li = (x) => `<li class="${x.checked ? "ok" : ""}"><button class="chk" data-sk="${esc(x.key)}" aria-pressed="${x.checked}" aria-label="${esc(x.name)} abhaken"></button>
    <span class="si"><b>${esc(x.name)}</b>${x.qty ? ` <span class="q">${esc(x.qty)}</span>` : ""}<small>${esc(x.from)}</small></span>
    ${x.manual ? `<button class="btn small warn x" data-srm="${esc(x.key)}" aria-label="${esc(x.name)} löschen">✕</button>` : ""}</li>`;
  setHTML(el, `
    <form id="shop-add" class="shop-add"><input id="shop-new" placeholder="Eintrag ergänzen, z. B. Hafermilch" autocomplete="off"><button class="btn" type="submit">Dazu</button></form>
    ${list.length ? "" : `<div class="empty"><h3>Liste ist leer</h3><p>Die Zutaten der geplanten Gerichte erscheinen hier automatisch.</p></div>`}
    ${AISLES.map(([k, label]) => { const g = todo.filter((x) => x.aisle === k); return g.length ? `<h3 class="wday">${esc(label)}</h3><ul class="shop">${g.map(li).join("")}</ul>` : ""; }).join("")}
    ${done.length ? `<h3 class="wday">Erledigt (${done.length})</h3><ul class="shop">${done.map(li).join("")}</ul>` : ""}
    ${list.length ? `<div class="d-acts"><button class="btn" data-share>Liste teilen</button>${done.length ? `<button class="btn alt" data-sreset>Häkchen zurücksetzen</button>` : ""}</div>
    <p class="hint">„Liste teilen“ schickt die offenen Einträge z. B. in Erinnerungen oder Nachrichten.</p>` : ""}`);
}

async function shareList() {
  const items = shoppingList().filter((x) => !x.checked);
  const text = "Einkaufsliste\n" + AISLES.map(([k, label]) => {
    const g = items.filter((x) => x.aisle === k);
    return g.length ? "\n" + label + "\n" + g.map((x) => "• " + [x.qty, x.name].filter(Boolean).join(" ")).join("\n") : "";
  }).join("\n").trimEnd();
  try {
    if (navigator.share) await navigator.share({ title: "Einkaufsliste", text });
    else { await navigator.clipboard.writeText(text); toast("Liste kopiert"); }
  } catch (e) { if (e.name !== "AbortError") toast("Teilen nicht möglich"); }
}

// ---------------- Rezept-Ansicht ----------------
let D = { id: null, portions: 4, edit: false };
function openRecipe(id, push = true, from = null) {
  const r = S.recipes.find((x) => x.id === id); if (!r) return;
  D = { id, portions: r.servings || 4, edit: false };
  morph(from, () => {
    renderDetail();
    $("#detail").hidden = false; $("#detail").scrollTop = 0; $("#detail").classList.remove("scrolled");
    document.body.style.overflow = "hidden";
  }, () => $(".hero"));
  if (push) history.pushState({ recipe: id }, "", "#rezept");
}
let closing = false;
function closeRecipe(fromPop = false, animate = false) {
  if (closing) return;
  closing = true;
  const id = D.id, hero = animate && $("#detail").scrollTop < 200 ? $(".hero") : null;
  morph(hero, () => { $("#detail").hidden = true; document.body.style.overflow = ""; closing = false; render(); },
    () => $$(`#v-${S.view} .cv[data-open="${CSS.escape(id)}"]`).find((c) => { const b = c.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight; }));
  if (!fromPop && history.state?.recipe) history.back();
}
function renderDetail() {
  const r = S.recipes.find((x) => x.id === D.id); if (!r) return closeRecipe();
  const el = $("#detail");
  if (D.edit) return renderEdit(r, el);
  const f = r.servings ? D.portions / r.servings : 1;
  const mine = S.ratings[r.id]?.[S.me.user_id] || 0;
  const others = S.members.filter((m) => m.user_id !== S.me.user_id && S.ratings[r.id]?.[m.user_id]).map((m) => `${m.name} ${"★".repeat(S.ratings[r.id][m.user_id])}`);
  el.innerHTML = `
    <div class="d-top over"><button class="nav back" data-close>Zurück</button><span class="d-title" aria-hidden="true">${esc(r.title)}</span><button class="nav" data-edit>Bearbeiten</button></div>
    <header class="hero cv" style="${cover(r)}"><div>
      <h2>${esc(r.title)}</h2>
      ${r.summary ? `<p class="d-sum">${esc(r.summary)}</p>` : ""}
      <div class="tags">${esc(r.category) ? `<span class="tag">${esc(r.category)}</span>` : ""}${r.thermomix ? '<span class="tag tm">Thermomix</span>' : ""}${(r.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>
    </div></header>
    <div class="d-wrap">
      <div class="facts">
        <div><b>${minutesText(r.minutes) || "–"}</b><span>Gesamtzeit</span></div>
        <div><div class="portions"><button data-p="-1" aria-label="weniger Portionen">−</button><b>${D.portions}</b><button data-p="1" aria-label="mehr Portionen">+</button></div><span>Portionen</span></div>
        <div>${r.kcal ? `<b>≈ ${r.kcal}</b>` : `<button class="kc-go" data-kcal1>berechnen</button>`}<span>kcal pro Portion</span></div>
        <div><b>${dozenCount(r)}/10</b><span>Daily-Dozen-Gruppen</span></div>
      </div>
      ${r.status === "eingang" ? `<div class="d-acts"><button class="btn warn" data-drop>Verwerfen</button><button class="btn" data-keep>In den Fundus übernehmen</button></div>`
        : planned(r.id) ? `<div class="d-acts"><button class="btn alt plan-on" data-plan>✓ Im Plan · ${planned(r.id).portions} Portionen</button><button class="btn alt go" data-v="woche" data-close>Woche ›</button></div>`
        : `<div class="d-acts"><button class="btn" data-plan>＋ Zum Wochenplan · ${D.portions} Portionen</button></div>`}
      ${r.ampel ? `<div class="health ${esc(r.ampel)}">
        <h3><span class="amp ${esc(r.ampel)}"></span>${AMPEL[r.ampel] || ""}</h3>
        <p>${esc(r.health_note || "")}</p>
        ${CHOL[r.chol] ? `<div class="chol ${esc(r.chol)}"><i aria-hidden="true">${CHOL[r.chol][0]}</i><div><b>${CHOL[r.chol][1]}</b>${r.chol_note ? `<span>${esc(r.chol_note)}</span>` : ""}</div></div>`
          : cholMissing(r) ? `<button class="chol" data-kcal1><i aria-hidden="true">?</i><div><b>Cholesterin-Wirkung einschätzen</b></div></button>` : ""}
        <div class="dz">${DOZEN.map(([k, l, max]) => { const n = Math.min(r.daily_dozen?.[k] || 0, max); return `<div><i>${Array.from({ length: max }, (_, j) => `<u class="${j < n ? "f" : ""}"></u>`).join("")}</i>${l}</div>`; }).join("")}</div>
        ${r.health_tip ? `<div class="tip"><b>Tipp:</b> ${esc(r.health_tip)}</div>` : ""}
      </div>` : ""}
      <div class="cook"><div>
      <h3 class="sec">Zutaten</h3>
      <ul class="ing">${(r.ingredients || []).map((i) => `<li><span class="q">${esc([scaleAmount(i.amount, f), i.unit].filter(Boolean).join(" "))}</span><span class="n">${esc(i.name)}${i.note ? ` <small>${esc(i.note)}</small>` : ""}</span></li>`).join("")}</ul>
      </div><div>
      <h3 class="sec">Zubereitung</h3>
      <ol class="steps">${(r.steps || []).map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
      </div></div>
      ${r.notes ? `<h3 class="sec">Unsere Notizen</h3><p>${esc(r.notes)}</p>` : ""}
      <h3 class="sec">Deine Bewertung</h3>
      <div class="rate">${[1, 2, 3, 4, 5].map((n) => `<button data-star="${n}" class="${n <= mine ? "on" : ""}" aria-label="${n} Sterne">★</button>`).join("")}</div>
      ${others.length ? `<p class="who">${esc(others.join(" · "))}</p>` : ""}
      <div class="d-acts"><button class="btn alt fav ${r.favorite ? "on" : ""}" data-fav>${r.favorite ? "♥ Familienliebling" : "♡ Als Familienliebling markieren"}</button></div>
      ${(r.ai_flags || []).length ? `<p class="src">Hinweise vom Import: ${esc(r.ai_flags.join(", "))}</p>` : ""}
      <p class="src">${r.source_account ? "Quelle: " + esc(r.source_account) : ""}${/^https?:\/\//i.test(r.source_url || "") ? ` · <a href="${esc(r.source_url)}" target="_blank" rel="noopener">Beitrag öffnen</a>` : ""}</p>
    </div>`;
}
function renderEdit(r, el) {
  el.innerHTML = `
    <div class="d-top"><button class="nav" data-cancel>Abbrechen</button><span class="d-title" aria-hidden="true">Bearbeiten</span><button class="nav strong done" data-save>Fertig</button></div>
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
  const r = S.recipes.find((x) => x.id === D.id);
  const recalc = JSON.stringify(r.ingredients || []) !== JSON.stringify(patch.ingredients) || (r.servings || null) !== patch.servings;
  if (recalc) { patch.kcal = null; if (r.chol !== undefined) { patch.chol = null; patch.chol_note = null; } }
  try { await api.update(D.id, patch); D.edit = false; D.portions = patch.servings || D.portions; renderDetail(); toast("Gesichert"); }
  catch (e) { return toast("Fehler: " + e.message); }
  if (recalc && patch.ingredients.length) { const id = D.id; api.kcal([id]).then(() => { if (D?.id === id && !D.edit) renderDetail(); render(); }).catch(() => {}); }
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
    await api.refreshImports().catch(() => {}); render(); watch();
  } catch (e) { msg.className = "msg err"; msg.textContent = e.message; btn.disabled = false; }
}

// Großer Titel wie in iOS: beim Scrollen erscheint er klein in der Leiste, darunter verschwimmt der Inhalt
function onScrollBar() { document.body.classList.toggle("scrolled", window.scrollY > 44); }
window.addEventListener("scroll", onScrollBar, { passive: true });
document.addEventListener("scroll", (e) => {
  if (e.target.id === "detail") e.target.classList.toggle("scrolled", e.target.scrollTop > 70);
}, { passive: true, capture: true });

// Solange Importe laufen, alle 5 Sekunden nachsehen
function watch() {
  clearTimeout(poll.t);
  if (!DEMO && S.me && S.imports.some(busy)) poll.t = setTimeout(poll, 5000);
}
async function poll() {
  const changed = await api.refreshImports().catch(() => false);
  if (changed) { await api.load().catch(() => {}); if (S.recipes.some((r) => r.status === "eingang")) toast("Neue Rezepte im Eingang"); }
  render(); watch();
}

// ---------------- Ereignisse ----------------
document.addEventListener("click", async (e) => {
  const t = e.target.closest("button,[data-open]"); if (!t) return;
  if (!t.isConnected) return;
  if (t.dataset.v) { if (t.hasAttribute("data-close")) closeRecipe(); return show(t.dataset.v); }
  if (t.dataset.impx) return safe(() => api.dismissImport(t.dataset.impx), render);
  // Tägliches Dutzend
  if (t.hasAttribute("data-kcalall")) return kcalAll();
  if (t.dataset.ddday) { S.dzDay = Math.min(0, Math.max(-60, S.dzDay + +t.dataset.ddday)); S.dzInfo = ""; return renderDozen(); }
  if (t.dataset.ddinfo) { S.dzInfo = S.dzInfo === t.dataset.ddinfo ? "" : t.dataset.ddinfo; return renderDozen(); }
  if (t.dataset.dd) {
    const d = new Date(); d.setDate(d.getDate() + S.dzDay);
    const key = dayKey(d), k = t.dataset.dd, i = +t.dataset.i;
    const c = { ...(S.dz[key] || {}) };
    c[k] = (c[k] || 0) > i ? i : i + 1;   // Kästchen füllen bis hierher, oder bis hierher zurücknehmen
    if (!c[k]) delete c[k];
    if (navigator.vibrate) navigator.vibrate(8);
    return safe(() => api.dzSet(key, c), renderDozen);
  }
  // Woche
  if (t.dataset.wt) { S.weekTab = t.dataset.wt; return renderWeek(); }
  if (t.dataset.wp) { const e = S.plan.find((x) => x.id === t.dataset.e); return safe(() => api.planUpdate(e.id, { portions: Math.max(1, Math.min(24, e.portions + +t.dataset.wp)) }), renderWeek); }
  if (t.dataset.wdone) { const e = S.plan.find((x) => x.id === t.dataset.wdone); return safe(() => api.planUpdate(e.id, { done: !e.done }), renderWeek); }
  if (t.dataset.wrm) return safe(() => api.planRemove(t.dataset.wrm), () => { toast("Aus dem Wochenplan genommen"); renderWeek(); });
  if (t.hasAttribute("data-wclear")) {
    if (t.dataset.sure) return safe(() => api.planClear(), () => { toast("Neue Woche, alles leer"); renderWeek(); });
    t.dataset.sure = "1"; t.textContent = "Plan und Liste leeren? Nochmals tippen"; return;
  }
  if (t.dataset.sk) { const k = t.dataset.sk; return safe(() => api.shopSet(k, { checked: !S.shop[k]?.checked }), renderWeek); }
  if (t.dataset.srm) return safe(() => api.shopRemove(t.dataset.srm), renderWeek);
  if (t.hasAttribute("data-sreset")) return safe(() => Promise.all(shoppingList().filter((i) => i.checked).map((x) => api.shopSet(x.key, { checked: false }))), renderWeek);
  if (t.hasAttribute("data-share")) return shareList();
  if (t.dataset.cat) { S.cat = t.dataset.cat; return renderFundus(); }
  if (t.dataset.f) { S.filters.has(t.dataset.f) ? S.filters.delete(t.dataset.f) : S.filters.add(t.dataset.f); return renderFundus(); }
  if (t.dataset.act) { const id = t.closest(".swipe").dataset.id; return decide(id, t.dataset.act === "keep"); }
  if (t.dataset.open) { if (t.dataset.justSwiped) { delete t.dataset.justSwiped; return; } return openRecipe(t.dataset.open, true, t.matches(".cv") ? t : $(".cv", t)); }
  if (t.dataset.rm !== undefined) { const [f] = S.files.splice(+t.dataset.rm, 1); URL.revokeObjectURL(f.url); return renderNew(); }
  if (t.hasAttribute("data-newtoken")) {
    if (t.dataset.sure !== "1") { t.dataset.sure = "1"; t.textContent = "Wirklich erneuern?"; return; }
    try { S.token = await api.newToken(); renderNew(); toast("Neuer Schlüssel – bitte im Kurzbefehl eintragen"); }
    catch (e) { toast("Fehler: " + e.message); }
    t.dataset.sure = ""; t.textContent = "Schlüssel erneuern";
    return;
  }
  if (t.dataset.copy) {
    try { await navigator.clipboard.writeText($("#" + t.dataset.copy).textContent); toast("Kopiert"); } catch { toast("Kopieren nicht möglich, bitte markieren"); }
    return;
  }
  // Rezept-Ansicht
  const r = S.recipes.find((x) => x.id === D.id);
  if (t.hasAttribute("data-close")) return closeRecipe(false, true);
  if (t.hasAttribute("data-edit")) { D.edit = true; return renderDetail(); }
  if (t.hasAttribute("data-cancel")) { D.edit = false; return renderDetail(); }
  if (t.hasAttribute("data-save")) return saveEdit();
  if (t.dataset.p) { D.portions = Math.max(1, Math.min(24, D.portions + +t.dataset.p)); return renderDetail(); }
  if (t.dataset.star) return safe(() => api.rate(D.id, +t.dataset.star), renderDetail);
  if (t.hasAttribute("data-kcal1")) {
    t.disabled = true; (t.querySelector("b") || t).textContent = "rechne …";
    try { await api.kcal([D.id]); } catch (err) { toast("Fehler: " + err.message, 5000); }
    return renderDetail();
  }
  if (t.hasAttribute("data-fav")) return safe(() => api.update(D.id, { favorite: !r.favorite }), renderDetail);
  if (t.hasAttribute("data-plan")) {
    const p = planned(D.id);
    return safe(() => (p ? api.planRemove(p.id) : api.planAdd(D.id, D.portions)), () => { toast(p ? "Aus dem Wochenplan genommen" : "Zum Wochenplan hinzugefügt"); renderDetail(); });
  }
  if (t.hasAttribute("data-keep")) { decide(D.id, true); return closeRecipe(); }
  if (t.hasAttribute("data-drop")) { decide(D.id, false); return closeRecipe(); }
  if (t.hasAttribute("data-del")) {
    if (t.dataset.sure) { const id = D.id; return safe(() => api.remove(id), () => { toast("Rezept gelöscht"); closeRecipe(); }); }
    t.dataset.sure = "1"; t.textContent = "Wirklich löschen? Nochmals tippen";
  }
});
// Sofort anzeigen, im Hintergrund speichern. Klappt das Speichern nicht: melden und echten Stand laden.
async function safe(job, after) {
  const p = job();
  after && after();
  try { await p; }
  catch (err) {
    toast("Nicht gespeichert: " + (err.message || err), 5000);
    await api.load().catch(() => {});
    $("#inbox")._html = null;
    render();
    if (!$("#detail").hidden && !D.edit) renderDetail();
  }
}
document.addEventListener("change", (e) => {
  const d = e.target.closest("[data-day]");
  if (d) safe(() => api.planUpdate(d.dataset.day, { day: d.value ? +d.value : null }), renderWeek);
});
document.addEventListener("submit", (e) => {
  if (e.target.id !== "shop-add") return;
  e.preventDefault();
  const v = $("#shop-new").value.trim(); if (!v) return;
  safe(() => api.shopSet("x:" + newId(), { label: v, manual: true, checked: false }), () => { renderWeek(); $("#shop-new")?.focus(); });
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
  if (document.visibilityState === "visible" && S.me && !DEMO) { await api.load().catch(() => {}); render(); watch(); }
});
$("#logout").addEventListener("click", async () => { if (DEMO) { try { localStorage.removeItem(DEMO_KEY); } catch {} location.reload(); return; } cacheClear(); S.me = null; await sbReady.catch(() => {}); await sb?.auth.signOut(); cacheClear(); location.reload(); });

// ---------------- Start ----------------
function reveal() { $("#login").hidden = true; $("#app").hidden = false; $("#demo-badge").hidden = !DEMO; }
function showLogin(msg = "") {
  $("#app").hidden = true; $("#login").hidden = false;
  $("#login-msg").className = "msg err"; $("#login-msg").textContent = msg;
}
function skeleton() { reveal(); $("#list")._html = null; $("#list").innerHTML = '<div class="rc skel" aria-hidden="true"><i></i><i></i><i></i></div>'.repeat(6); }
const OFFLINE = "Keine Verbindung. Du siehst den zuletzt geladenen Stand.";

async function startApp(cached = false) {
  if (!cached && !DEMO) skeleton();
  try { await api.load(); }
  catch (e) {
    if (cached && !e.noMember) { toast(OFFLINE, 4000); return watch(); }
    cacheClear(); S.me = null; return showLogin(e.message);
  }
  reveal();
  cached ? render() : show("fundus");
  watch();
}
async function boot() {
  if (DEMO) return startApp();
  // Bereits angemeldet? Dann sofort den gespeicherten Stand zeigen und im Hintergrund auffrischen.
  const uid = storedUid(), cached = !!uid && cacheLoad(uid);
  if (cached) { reveal(); show("fundus"); } else if (uid) skeleton();
  try { await sbReady; } catch (e) { return cached ? toast(OFFLINE, 4000) : showLogin(e.message); }
  const { data } = await sb.auth.getSession();
  if (data.session) return startApp(cached);
  if (cached && storedUid()) return toast(OFFLINE, 4000);
  cacheClear(); S.me = null; showLogin();
}
$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("#login-msg"); msg.className = "msg"; msg.textContent = "Anmelden …";
  try { await sbReady; } catch (err) { msg.className = "msg err"; msg.textContent = err.message; return; }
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
      bar.querySelector("button").onclick = async (ev) => {
        ev.target.disabled = true; ev.target.textContent = "Lädt …";
        const sw = navigator.serviceWorker?.controller;
        if (sw) await new Promise((ok) => { const c = new MessageChannel(); c.port1.onmessage = ok; sw.postMessage("refresh", [c.port2]); setTimeout(ok, 8000); });
        location.reload();
      };
      document.body.append(bar);
    }
  } catch {}
}
boot(); checkVersion();
if (!DEMO && "serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
