// ============================================================
//  Fundus – Import-Funktion (Supabase Edge Function)
//
//  Nimmt 1–10 Bilder (Screenshots) entgegen, legt sie im
//  privaten Speicher ab und lässt Claude daraus Rezepte machen.
//  Die Rezepte landen mit Status „eingang“ in der Datenbank.
//
//  Aufruf:
//    POST https://<projekt>.supabase.co/functions/v1/fundus-import
//    Body: multipart/form-data, Bilder in beliebigen Feldern,
//          optional Feld "text" (Notiz oder Link)
//    Anmeldung: Kopfzeile  x-fundus-token: <Import-Schlüssel>
//           oder Kopfzeile Authorization: Bearer <Login der App>
//
//  Geheimnis, das im Dashboard gesetzt werden muss:
//    ANTHROPIC_API_KEY   (Edge Functions → Secrets)
//  SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY setzt Supabase selbst.
// ============================================================

// Die Bibliotheken werden erst beim ersten Aufruf geladen. Klappt das nicht,
// meldet die Funktion den Grund als Antwort, statt schon beim Start abzustürzen.
import type Anthropic from "npm:@anthropic-ai/sdk@1.13.0";
const SDK_ANTHROPIC = "npm:@anthropic-ai/sdk@1.13.0";
const SDK_SUPABASE = "jsr:@supabase/supabase-js@2";

const MODEL = "claude-opus-5-5";
const MAX_IMAGES = 10;
const MAX_BYTES = 5 * 1024 * 1024; // Grenze der Claude-API pro Bild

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
  let mod;
  try {
    mod = await import(SDK_SUPABASE);
  } catch (e) {
    throw new Error(`Bibliothek ${SDK_SUPABASE} lässt sich nicht laden: ${(e as Error).message}`);
  }
  _db = mod.createClient(Deno.env.get("SUPABASE_URL")!, secretKey(), { auth: { persistSession: false } });
  return _db;
}
async function claudeClient(): Promise<Anthropic> {
  if (_claude) return _claude;
  if (!Deno.env.get("ANTHROPIC_API_KEY")) throw new Error("Secret ANTHROPIC_API_KEY fehlt (Edge Functions → Secrets).");
  let mod;
  try {
    mod = await import(SDK_ANTHROPIC);
  } catch (e) {
    throw new Error(`Bibliothek ${SDK_ANTHROPIC} lässt sich nicht laden: ${(e as Error).message}`);
  }
  _claude = new mod.default();
  return _claude!;
}

function answer(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" },
  });
}

// ---------- Wer schickt das? ----------
async function whoIsSending(req: Request): Promise<string | null> {
  const db = await dbClient();
  const token = req.headers.get("x-fundus-token") ?? new URL(req.url).searchParams.get("token");
  if (token) {
    const { data } = await db.from("fundus_members").select("user_id").eq("import_token", token.trim()).maybeSingle();
    return data?.user_id ?? null;
  }
  const auth = req.headers.get("authorization") ?? "";
  const jwt = auth.replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data } = await db.auth.getUser(jwt);
  const uid = data?.user?.id;
  if (!uid) return null;
  const { data: m } = await db.from("fundus_members").select("user_id").eq("user_id", uid).maybeSingle();
  return m?.user_id ?? null;
}

// ---------- Antwortformat für Claude ----------
const CATEGORIES = ["Frühstück", "Hauptgericht", "Suppe", "Salat", "Bowl", "Beilage", "Brot & Gebäck", "Süßes", "Snack", "Sauce & Dip", "Getränk"];
const TAGS = ["schnell", "vegan", "vegetarisch", "glutenfrei", "Vorkochen", "Ofen", "One-Pot", "für Kinder", "für Gäste"];
const DOZEN = ["bohnen", "beeren", "obst", "kreuzbluetler", "blattgruen", "gemuese", "leinsamen", "nuesse", "gewuerze", "vollkorn"];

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
          "thermomix", "ampel", "daily_dozen", "health_note", "health_tip", "source_account", "flags", "duplicate_of"],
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
          ampel: { type: "string", enum: ["gruen", "gelb", "rot"] },
          daily_dozen: {
            type: "object",
            additionalProperties: false,
            required: DOZEN,
            properties: Object.fromEntries(DOZEN.map((k) => [k, int])),
          },
          health_note: str,
          health_tip: str,
          source_account: str,
          flags: { type: "array", items: str },
          duplicate_of: str,
        },
      },
    },
  },
};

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
- summary: ein appetitlicher Satz über das Gericht.`;

// ---------- Hintergrundarbeit: Claude fragen, Rezepte speichern ----------
async function processImport(importId: string, userId: string, paths: string[], images: { b64: string; type: string }[], note: string) {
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
      ampel: r.ampel,
      daily_dozen: r.daily_dozen,
      health_note: r.health_note,
      health_tip: r.health_tip,
      source_account: r.source_account || null,
      source_url: /^https?:\/\//.test(note) ? note : null,
      ai_flags: r.flags,
      images: (r.image_indices as number[]).filter((i) => i >= 0 && i < paths.length).map((i) => paths[i]),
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

  const userId = await whoIsSending(req);
  if (!userId) return answer(401, { ok: false, meldung: "Unbekannter Import-Schlüssel oder nicht angemeldet." });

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

  const { data: imp, error: impErr } = await db.from("fundus_imports")
    .insert({ user_id: userId, image_count: files.length }).select("id").single();
  if (impErr) return answer(500, { ok: false, meldung: impErr.message });
  const importId = imp.id as string;

  const paths: string[] = [];
  const images: { b64: string; type: string }[] = [];
  for (const [i, f] of files.entries()) {
    const type = ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(f.type) ? f.type : "image/jpeg";
    if (f.size > MAX_BYTES) {
      await db.from("fundus_imports").update({ status: "fehler", message: "Bild größer als 5 MB." }).eq("id", importId);
      return answer(400, { ok: false, meldung: "Ein Bild ist größer als 5 MB. Bitte verkleinern (Kurzbefehl: „Bildgröße ändern“)." });
    }
    const bytes = new Uint8Array(await f.arrayBuffer());
    const ext = type.split("/")[1].replace("jpeg", "jpg");
    const path = `imports/${importId}/${i}.${ext}`;
    const { error } = await db.storage.from("fundus").upload(path, bytes, { contentType: type, upsert: true });
    if (error) {
      await db.from("fundus_imports").update({ status: "fehler", message: error.message }).eq("id", importId);
      return answer(500, { ok: false, meldung: "Bild konnte nicht gespeichert werden: " + error.message });
    }
    paths.push(path);
    images.push({ b64: toBase64(bytes), type });
  }

  // Claude arbeitet im Hintergrund weiter; der Kurzbefehl bekommt sofort eine Antwort.
  // @ts-ignore EdgeRuntime gibt es nur in Supabase
  EdgeRuntime.waitUntil(processImport(importId, userId, paths, images, note));

  return answer(202, {
    ok: true,
    meldung: files.length === 1 ? "An Fundus gesendet ✓" : `${files.length} Bilder an Fundus gesendet ✓`,
    import_id: importId,
  });
}
