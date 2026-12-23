// ============================================================
//  Fundus – Import-Funktion (Supabase Edge Function)
//
//  Nimmt 1–10 Bilder (Screenshots) entgegen und lässt Claude
//  daraus Rezepte machen. Die Bilder werden nicht dauerhaft gespeichert.
//  Die Rezepte landen mit Status „eingang“ in der Datenbank.
//
//  Mehrere Seiten: Bilder vom Kurzbefehl (x-fundus-token) werden
//  gesammelt. Kommt innerhalb von 25 s eine weitere Seite, gehört sie
//  zum selben Import. Erst nach 25 s Ruhe liest Claude alle Seiten
//  gemeinsam (Zwischenablage: Tabelle fundus_import_pages, danach gelöscht).
//
//  Aufruf:
//    POST https://<projekt>.supabase.co/functions/v1/fundus-import
//    Body: multipart/form-data, Bilder in beliebigen Feldern,
//          optional Feld "text" (Notiz oder Link)
//    Anmeldung: Kopfzeile  x-fundus-token: <Import-Schlüssel>
//           oder Kopfzeile Authorization: Bearer <Login der App>
//
//  Kalorien und Cholesterin-Wirkung nachrechnen (nur angemeldete App):
//    Body JSON {"action":"kcal","ids":[…]}  → schätzt kcal pro Portion
//    und die Cholesterin-Wirkung aus den Zutaten. Gespeichert werden nur
//    fehlende Werte (recipes.kcal, recipes.chol, recipes.chol_note).
//
//  Geheimnis, das im Dashboard gesetzt werden muss:
//    ANTHROPIC_API_KEY   (Edge Functions → Secrets)
//  SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY setzt Supabase selbst.
// ============================================================

// Bibliotheken fest oben importieren: Nur so packt Supabase sie beim
// Veröffentlichen mit ein (auch im Editor des Dashboards).
import Anthropic from "npm:@anthropic-ai/sdk@1.13.0";
import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const MODEL = "claude-opus-5-5";
const MAX_IMAGES = 10;
const MAX_BYTES = 5 * 1024 * 1024; // Grenze der Claude-API pro Bild
const MAX_PER_DAY = 40;             // Kostenbremse: Importe pro Person und Tag
const MAX_COLLECT_MS = 75_000;      // so lange wird höchstens gesammelt (25 s Ruhe beenden früher)

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-fundus-token, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Geheimer Datenbank-Schlüssel: ältere Projekte liefern SUPABASE_SERVICE_ROLE_KEY,
// neuere SUPABASE_SECRET_KEYS (JSON mit mehreren Schlüsseln).
function secretKey(): string {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const many = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (many) {
    try {
      const obj = JSON.parse(many);
      const first = obj.default ?? Object.values(obj)[0];
      if (first) return String(first);
    } catch { /* kein JSON */ }
  }
  throw new Error("Kein geheimer Supabase-Schlüssel in der Funktion verfügbar (SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SECRET_KEYS).");
}

// deno-lint-ignore no-explicit-any
let _db: any = null;
let _claude: Anthropic | null = null;
async function dbClient() {
  if (_db) return _db;
  _db = createClient(Deno.env.get("SUPABASE_URL")!, secretKey(), { auth: { persistSession: false } });
  return _db;
}
async function claudeClient(): Promise<Anthropic> {
  if (_claude) return _claude;
  if (!Deno.env.get("ANTHROPIC_API_KEY")) throw new Error("Secret ANTHROPIC_API_KEY fehlt (Edge Functions → Secrets).");
  _claude = new Anthropic();
  return _claude;
}

function answer(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" },
  });
}

// ---------- Wer schickt das? ----------
async function whoIsSending(req: Request): Promise<{ userId: string; viaShortcut: boolean } | null> {
  const db = await dbClient();
  // Schlüssel nur in der Kopfzeile, nie in der Adresse (die landet in Protokollen)
  const token = req.headers.get("x-fundus-token");
  if (token) {
    const { data, error } = await db.from("fundus_members").select("user_id").eq("import_token", token.trim()).maybeSingle();
    if (error) throw new Error("Datenbank: " + error.message);
    return data?.user_id ? { userId: data.user_id as string, viaShortcut: true } : null;
  }
  const auth = req.headers.get("authorization") ?? "";
  const jwt = auth.replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data } = await db.auth.getUser(jwt);
  const uid = data?.user?.id;
  if (!uid) return null;
  const { data: m, error } = await db.from("fundus_members").select("user_id").eq("user_id", uid).maybeSingle();
  if (error) throw new Error("Datenbank: " + error.message);
  return m?.user_id ? { userId: m.user_id as string, viaShortcut: false } : null;
}

// ---------- Antwortformat für Claude ----------
const CATEGORIES = ["Frühstück", "Hauptgericht", "Suppe", "Salat", "Bowl", "Beilage", "Brot & Gebäck", "Süßes", "Snack", "Sauce & Dip", "Getränk"];
const TAGS = ["schnell", "vegan", "vegetarisch", "glutenfrei", "Vorkochen", "Ofen", "One-Pot", "für Kinder", "für Gäste"];
const DOZEN = ["bohnen", "beeren", "obst", "kreuzbluetler", "blattgruen", "gemuese", "leinsamen", "nuesse", "gewuerze", "vollkorn"];

const CHOL = ["senkend", "neutral", "erhoehend"];

const str = { type: "string" };
const int = { type: "integer" };
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["recipes", "hinweis"],
  properties: {
    hinweis: { type: "string", description: "Kurz, falls kein Rezept erkennbar war; sonst leer." },
    recipes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["image_indices", "title", "summary", "category", "tags", "minutes", "servings", "ingredients", "steps",
          "thermomix", "kcal", "ampel", "daily_dozen", "health_note", "health_tip", "chol", "chol_note", "source_account", "flags", "duplicate_of"],
        properties: {
          image_indices: { type: "array", items: int },
          title: str,
          summary: str,
          category: { type: "string", enum: CATEGORIES },
          tags: { type: "array", items: { type: "string", enum: TAGS } },
          minutes: int,
          servings: int,
          ingredients: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["amount", "unit", "name", "note"],
              properties: { amount: str, unit: str, name: str, note: str },
            },
          },
          steps: { type: "array", items: str },
          thermomix: { type: "boolean" },
          kcal: { type: "integer", description: "Geschätzte Kilokalorien pro Portion" },
          ampel: { type: "string", enum: ["gruen", "gelb", "rot"] },
          daily_dozen: {
            type: "object",
            additionalProperties: false,
            required: DOZEN,
            properties: Object.fromEntries(DOZEN.map((k) => [k, int])),
          },
          health_note: str,
          health_tip: str,
          chol: { type: "string", enum: CHOL },
          chol_note: str,
          source_account: str,
          flags: { type: "array", items: str },
          duplicate_of: str,
        },
      },
    },
  },
};

const KCAL_RULES = `- kcal: Schätze die Kilokalorien für EINE Portion (Summe aller Zutaten geteilt durch servings). Nimm übliche Nährwerttabellen (z. B. 100 g rote Linsen roh ≈ 340 kcal, 1 EL Öl ≈ 120 kcal, 1 Dose Kichererbsen abgetropft ≈ 300 kcal). Wasser, Salz und Gewürze zählen nicht. „Öl zum Braten“ ohne Menge ≈ 1 EL für das ganze Rezept, „nach Geschmack“ nur eine kleine Menge. Runde auf 10.`;

const CHOL_RULES = `- chol: Wie wirkt das Gericht, regelmäßig gegessen, voraussichtlich auf den LDL-Cholesterinspiegel? Beurteile das ganze Gericht nach den Mengen pro Portion, nicht einzelne Zutaten.
  "senkend" = deutliche Mengen cholesterinsenkender Zutaten (Hülsenfrüchte, Hafer, Gerste, Leinsamen, Nüsse, Soja, viel Gemüse und Obst mit löslichen Ballaststoffen) und wenig gesättigtes Fett.
  "erhoehend" = deutliche Mengen gesättigter Fette oder Transfette (Butter, Schlagobers, Käse, fettes Fleisch, Wurst, Speck, Kokosfett, Vollfett-Kokosmilch, Palmfett, Blätterteig) oder viel Eigelb.
  "neutral" = weder noch, oder beides hebt sich ungefähr auf. Im Zweifel "neutral".
- chol_note: ein kurzer Satz (höchstens 15 Wörter), der die ausschlaggebenden Zutaten nennt. Sachlich, keine medizinischen Versprechen, keine Zahlen zur Senkung.`;

const SYSTEM = `Du bist die Rezept-Werkstatt einer Familien-App namens Fundus. Du bekommst Screenshots, meist aus Instagram, Rezept-Webseiten oder Kochbüchern, und machst daraus saubere deutsche Rezepte.

Regeln:
- Erkenne, welche Bilder zu einem Rezept gehören. Bilder eines Beitrags (z. B. Zutaten auf Bild 1, Zubereitung auf Bild 2) werden EIN Rezept. image_indices nennt die Nummern der Bilder (ab 0).
- Bilder ohne Rezept ignorierst du. Ist gar kein Rezept dabei, gib recipes leer zurück und erkläre es kurz in "hinweis".
- Schreibe alles auf Deutsch (österreichische Begriffe sind willkommen: Paradeiser, Topfen, Schlagobers sind ok). Rechne Cups, Ounces, tbsp und tsp in Gramm, Milliliter, EL und TL um.
- amount ist eine Zahl als Text ("200", "1/2", "1–2") oder leer; unit z. B. "g", "ml", "EL", "TL", "Stück", "Prise" oder leer.
- Fehlen Mengen, Zeiten oder Schritte, ergänze sie sinnvoll und vermerke das in flags, z. B. "Mengen ergänzt", "Schritte ergänzt", "Zeit geschätzt". Ist der Text abgeschnitten (z. B. "… mehr"), vermerke "Text unvollständig".
- minutes ist die Gesamtzeit, servings die Portionen (schätze 4, wenn nichts dasteht und vermerke es).
- thermomix ist true, wenn das Gericht gut im Thermomix zubereitet werden kann (Suppen, Saucen, Teige, Risotto, Dal, Aufstriche …).
- source_account ist der sichtbare Account-Name oder die Webseite, sonst leer.
- duplicate_of: Wenn das Rezept im Wesentlichen einem Titel aus der Liste vorhandener Rezepte entspricht, gib dessen id an, sonst leer.

Gesundheit nach Dr. Michael Greger (nutritionfacts.org, „How Not to Die“):
- ampel: "gruen" = überwiegend unverarbeitete pflanzliche Lebensmittel (Hülsenfrüchte, Gemüse, Obst, Vollkorn, Nüsse, Samen, Kräuter). "gelb" = deutliche Anteile verarbeiteter pflanzlicher Zutaten (Weißmehl, weißer Reis, Zucker, Öl in größerer Menge, Fleischersatz) oder unverarbeiteter tierischer (Fisch, Eier, Milch, Käse, Fleisch). "rot" = verarbeitete tierische Produkte (Wurst, Speck, Schinken) oder stark verarbeitete Lebensmittel, viel Zucker, Frittiertes.
- daily_dozen: Wie viele Daily-Dozen-Portionen enthält EINE Portion des Rezepts je Gruppe (0, 1, 2 oder 3)? Gruppen: bohnen (½ Tasse Hülsenfrüchte), beeren (½ Tasse), obst (1 Stück), kreuzbluetler (½ Tasse Brokkoli, Kohl, Rucola …), blattgruen (1 Tasse roh), gemuese (½ Tasse sonstiges Gemüse), leinsamen (1 EL gemahlen), nuesse (¼ Tasse Nüsse oder 2 EL Nussmus), gewuerze (¼ TL Kurkuma bzw. reichlich Kräuter und Gewürze), vollkorn (½ Tasse Vollkorngetreide oder Vollkornnudeln).
- health_note: ein freundlicher Satz, warum das Gericht so eingestuft ist.
- health_tip: ein konkreter, leicht umsetzbarer Tausch oder Zusatz, der das Gericht gesünder macht (z. B. Sahne durch Cashewcreme ersetzen, 1 EL Leinsamen darüberstreuen). Keine Belehrung, keine medizinischen Versprechen.
- summary: ein appetitlicher Satz über das Gericht.
${CHOL_RULES}
${KCAL_RULES}`;

// ---------- Hintergrundarbeit: Claude fragen, Rezepte speichern ----------
async function processImport(importId: string, userId: string, images: { b64: string; type: string }[], note: string) {
  const db = await dbClient();
  try {
    const { data: existing } = await db.from("recipes").select("id,title").neq("status", "verworfen")
      .order("created_at", { ascending: false }).limit(400);
    const known = (existing ?? []).map((r) => `${r.id} | ${r.title}`).join("\n") || "(noch keine)";

    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    images.forEach((img, i) => {
      content.push({ type: "text", text: `Bild ${i}:` });
      content.push({ type: "image", source: { type: "base64", media_type: img.type as "image/jpeg", data: img.b64 } });
    });
    content.push({
      type: "text",
      text: `${note ? `Notiz der Person: ${note}\n\n` : ""}Vorhandene Rezepte (id | Titel):\n${known}\n\nMach aus den Bildern Rezepte für den Fundus.`,
    });

    const response = await (await claudeClient()).beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content }],
    } as Anthropic.Beta.MessageCreateParamsNonStreaming);

    if (response.stop_reason === "refusal") throw new Error("Claude hat die Bilder abgelehnt.");
    if (response.stop_reason === "max_tokens") throw new Error("Antwort zu lang – bitte weniger Bilder auf einmal senden.");
    const text = response.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("");
    const result = JSON.parse(text) as { recipes: Record<string, any>[]; hinweis: string };

    const knownIds = new Set((existing ?? []).map((r) => r.id));
    const rows = result.recipes.map((r) => ({
      created_by: userId,
      status: "eingang",
      title: r.title,
      summary: r.summary,
      category: r.category,
      tags: r.tags,
      minutes: r.minutes || null,
      servings: r.servings || null,
      ingredients: r.ingredients,
      steps: r.steps,
      thermomix: r.thermomix,
      kcal: r.kcal > 0 ? r.kcal : null,
      ampel: r.ampel,
      daily_dozen: r.daily_dozen,
      health_note: r.health_note,
      health_tip: r.health_tip,
      chol: r.chol,
      chol_note: r.chol_note,
      source_account: r.source_account || null,
      source_url: /^https?:\/\//.test(note) ? note : null,
      ai_flags: r.flags,
      duplicate_of: knownIds.has(r.duplicate_of) ? r.duplicate_of : null,
      import_id: importId,
    }));

    if (rows.length) {
      const { error } = await db.from("recipes").insert(rows);
      if (error) throw new Error("Speichern fehlgeschlagen: " + error.message);
    }
    await db.from("fundus_imports").update({
      status: "fertig",
      recipe_count: rows.length,
      message: rows.length ? null : (result.hinweis || "Kein Rezept erkannt."),
    }).eq("id", importId);
  } catch (e) {
    console.error(e);
    await db.from("fundus_imports").update({ status: "fehler", message: String((e as Error).message ?? e) }).eq("id", importId);
  }
}

// ---------- Sammeln: warten, bis keine Seite mehr kommt ----------
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function collectAndProcess(importId: string, userId: string, note: string) {
  const db = await dbClient();
  const start = Date.now();
  try {
    // Alle 5 s fragen: 25 s Ruhe (oder 75 s vorbei)? Dann übernimmt dieser Aufruf.
    let claimed = false;
    while (!claimed) {
      await sleep(5000);
      const { data, error } = await db.rpc("fundus_claim", { p_import: importId });
      if (error) throw new Error("Datenbank: " + error.message);
      claimed = data === true;
      if (!claimed && Date.now() - start > MAX_COLLECT_MS + 30_000) throw new Error("Sammeln hat zu lange gedauert.");
    }
    const { data: pages, error } = await db.from("fundus_import_pages").select("media_type,b64")
      .eq("import_id", importId).order("id");
    if (error) throw new Error("Datenbank: " + error.message);
    await db.from("fundus_import_pages").delete().eq("import_id", importId);
    const images = (pages ?? []).map((p: { media_type: string; b64: string }) => ({ b64: p.b64, type: p.media_type }));
    if (!images.length) throw new Error("Keine Seiten gefunden.");
    await processImport(importId, userId, images, note);
  } catch (e) {
    console.error(e);
    await db.from("fundus_import_pages").delete().eq("import_id", importId);
    await db.from("fundus_imports").update({ status: "fehler", message: String((e as Error).message ?? e) }).eq("id", importId);
  }
}

// ---------- Kalorien und Cholesterin für vorhandene Rezepte nachrechnen ----------
const KCAL_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["items"],
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "kcal", "chol", "chol_note"],
        properties: { id: { type: "string" }, kcal: { type: "integer" }, chol: { type: "string", enum: CHOL }, chol_note: { type: "string" } },
      },
    },
  },
};

type Chol = { chol: string; chol_note: string };
async function estimateValues(ids: string[]): Promise<{ kcal: Record<string, number>; chol: Record<string, Chol> }> {
  const db = await dbClient();
  const { data, error } = await db.from("recipes").select("id,title,servings,ingredients,kcal,chol").in("id", ids);
  if (error) throw new Error("Datenbank: " + error.message);
  if (!data?.length) return { kcal: {}, chol: {} };
  // deno-lint-ignore no-explicit-any
  const list = data.map((r: any) => {
    const ing = (r.ingredients || []).map((i: any) => [i.amount, i.unit, i.name, i.note ? `(${i.note})` : ""].filter(Boolean).join(" ")).join("; ");
    return `id: ${r.id}\nTitel: ${r.title}\nPortionen: ${r.servings || 4}\nZutaten: ${ing || "(keine)"}`;
  }).join("\n\n");
  const response = await (await claudeClient()).beta.messages.create({
    model: MODEL,
    max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: `Du schätzt für eine Familien-Rezept-App die Kalorien pro Portion und die Wirkung auf den Cholesterinspiegel. Gib für jedes Rezept seine id, kcal, chol und chol_note zurück.\n${KCAL_RULES}\n${CHOL_RULES}`,
    output_config: { effort: "low", format: { type: "json_schema", schema: KCAL_SCHEMA } },
    messages: [{ role: "user", content: list }],
  } as Anthropic.Beta.MessageCreateParamsNonStreaming);
  if (response.stop_reason === "refusal") throw new Error("Claude hat die Anfrage abgelehnt.");
  if (response.stop_reason === "max_tokens") throw new Error("Antwort zu lang – bitte noch einmal versuchen.");
  const text = response.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("");
  const result = JSON.parse(text) as { items: ({ id: string; kcal: number } & Chol)[] };
  // deno-lint-ignore no-explicit-any
  const old = new Map<string, any>(data.map((r: any) => [r.id, r]));
  const out: { kcal: Record<string, number>; chol: Record<string, Chol> } = { kcal: {}, chol: {} };
  for (const it of result.items) {
    const r = old.get(it.id);
    if (!r) continue;
    // Vorhandene Werte bleiben stehen, nur Lücken werden gefüllt
    const patch: Record<string, unknown> = {};
    if (!r.kcal && it.kcal > 0) { patch.kcal = it.kcal; out.kcal[it.id] = it.kcal; }
    if (!r.chol) { patch.chol = it.chol; patch.chol_note = it.chol_note; out.chol[it.id] = { chol: it.chol, chol_note: it.chol_note }; }
    if (!Object.keys(patch).length) continue;
    const { error: e2 } = await db.from("recipes").update(patch).eq("id", it.id);
    if (e2) throw new Error("Speichern fehlgeschlagen: " + e2.message);
  }
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// ---------- Eingang der Anfrage ----------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return answer(405, { ok: false, meldung: "Nur POST." });
  try {
    return await handle(req);
  } catch (e) {
    console.error(e);
    return answer(500, { ok: false, meldung: "Fehler in der Import-Funktion: " + String((e as Error)?.message ?? e) });
  }
});

async function handle(req: Request): Promise<Response> {
  const db = await dbClient();

  const who = await whoIsSending(req);
  if (!who) return answer(401, { ok: false, meldung: "Unbekannter Import-Schlüssel oder nicht angemeldet." });
  const userId = who.userId;

  // Kalorien und Cholesterin nachrechnen: nur aus der App (Anmeldung), nicht per Kurzbefehl
  if ((req.headers.get("content-type") ?? "").includes("application/json")) {
    if (who.viaShortcut) return answer(403, { ok: false, meldung: "Nur aus der App möglich." });
    const body = await req.json().catch(() => ({}));
    const ids = Array.isArray(body.ids) ? body.ids.filter((x: unknown) => typeof x === "string").slice(0, 15) : [];
    if (body.action !== "kcal" || !ids.length) return answer(400, { ok: false, meldung: "Unbekannte Anfrage." });
    return answer(200, { ok: true, ...(await estimateValues(ids)) });
  }

  // Kostenbremse: Selbst ein fremder Schlüssel kann so nur begrenzt Claude-Kosten verursachen.
  const since = new Date(Date.now() - 864e5).toISOString();
  const { count } = await db.from("fundus_imports").select("id", { count: "exact", head: true })
    .eq("user_id", userId).gte("created_at", since);
  if ((count ?? 0) >= MAX_PER_DAY) {
    return answer(429, { ok: false, meldung: `Tageslimit erreicht (${MAX_PER_DAY} Importe in 24 Stunden). Bitte morgen weitermachen.` });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return answer(400, { ok: false, meldung: "Bitte Bilder als Formular (multipart) senden." });
  }
  const note = String(form.get("text") ?? "").trim().slice(0, 2000);
  const files = [...form.values()].filter((v): v is File => v instanceof File && v.size > 0);
  if (!files.length) return answer(400, { ok: false, meldung: "Kein Bild erhalten." });
  if (files.length > MAX_IMAGES) return answer(400, { ok: false, meldung: `Höchstens ${MAX_IMAGES} Bilder auf einmal.` });

  // Bilder prüfen und einlesen (nur an Claude, nicht dauerhaft gespeichert)
  const images: { b64: string; type: string }[] = [];
  for (const f of files) {
    const type = ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(f.type) ? f.type : "image/jpeg";
    if (f.size > MAX_BYTES) {
      return answer(400, { ok: false, meldung: "Ein Bild ist größer als 5 MB. Bitte verkleinern (Kurzbefehl: „Bildgröße ändern“)." });
    }
    const bytes = new Uint8Array(await f.arrayBuffer());
    images.push({ b64: toBase64(bytes), type });
  }

  // Kurzbefehl: Seiten sammeln. Weitere Seiten innerhalb von 25 s gehören zum selben Rezept.
  if (who.viaShortcut) {
    let importId = "", page = 0, isNew = false;
    for (const img of images) {
      const { data, error } = await db.rpc("fundus_add_page", { p_user: userId, p_type: img.type, p_b64: img.b64 });
      if (error) return answer(500, { ok: false, meldung: "Datenbank: " + error.message });
      const row = Array.isArray(data) ? data[0] : data;
      importId = row.out_import; page = row.out_page;
      if (row.out_new) isNew = true;
    }
    // Nur der Aufruf, der den Import begonnen hat, wartet und lässt dann Claude lesen.
    // @ts-ignore EdgeRuntime gibt es nur in Supabase
    if (isNew) EdgeRuntime.waitUntil(collectAndProcess(importId, userId, note));
    return answer(202, {
      ok: true,
      meldung: page === 1
        ? "Seite 1 an Fundus gesendet ✓ Weitere Seiten innerhalb von 25 Sekunden gehören zum selben Rezept."
        : `Seite ${page} dazugelegt ✓`,
      import_id: importId,
    });
  }

  // App: alle Bilder kommen auf einmal, Claude liest sofort.
  const { data: imp, error: impErr } = await db.from("fundus_imports")
    .insert({ user_id: userId, image_count: files.length }).select("id").single();
  if (impErr) return answer(500, { ok: false, meldung: impErr.message });
  const importId = imp.id as string;

  // Claude arbeitet im Hintergrund weiter; der Kurzbefehl bekommt sofort eine Antwort.
  // @ts-ignore EdgeRuntime gibt es nur in Supabase
  EdgeRuntime.waitUntil(processImport(importId, userId, images, note));

  return answer(202, {
    ok: true,
    meldung: files.length === 1 ? "An Fundus gesendet ✓" : `${files.length} Bilder an Fundus gesendet ✓`,
    import_id: importId,
  });
}
