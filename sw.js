// ============================================================
//  Fundus – Schnellstart (Service Worker)
//  Hält die App-Dateien am Gerät bereit: Die App öffnet sofort und
//  auch ohne Netz. Im Hintergrund wird nach einer neuen Fassung
//  geschaut, sie gilt ab dem nächsten Öffnen.
//  Rezepte und Anmeldung laufen NICHT über diesen Speicher.
// ============================================================
const CACHE = "fundus-shell-1";           // Name muss mit „fundus-“ beginnen (gleiche Adresse wie andere Apps)
const PAGE = new URL("./", self.location).href;
const CDN = "https://cdn.jsdelivr.net/";

// Startseite frisch holen, erst alle zugehörigen Dateien sichern, dann die Seite austauschen
async function refresh() {
  const res = await fetch(PAGE, { cache: "no-cache" });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const html = await res.clone().text();
  const files = [...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="([^"]+)"/g)]
    .map((m) => new URL(m[1], PAGE).href)
    .filter((u) => u.startsWith(PAGE) || (u.startsWith(CDN) && u.endsWith(".js")));
  const cache = await caches.open(CACHE);
  await Promise.all(files.map(async (u) => {
    if (await cache.match(u)) return;
    const r = await fetch(u, { mode: "cors", credentials: "omit" });
    if (!r.ok) throw new Error(u);
    await cache.put(u, r);
  }));
  await cache.put(PAGE, res);
  const keep = new Set([PAGE, ...files]);
  for (const k of await cache.keys()) if (!keep.has(k.url)) await cache.delete(k);
}

self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(refresh()); });
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const n of await caches.keys()) if (n.startsWith("fundus-shell-") && n !== CACHE) await caches.delete(n);
  await self.clients.claim();
})()));

self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET") return;
  if (req.mode === "navigate") {
    if (![PAGE, PAGE + "index.html"].includes(url.origin + url.pathname) || url.search) return;   // nur die App selbst, nicht Demo oder Konzept
    e.respondWith(caches.open(CACHE).then((c) => c.match(PAGE)).then((hit) => hit || fetch(req)));
    e.waitUntil(refresh().catch(() => {}));
    return;
  }
  if (req.url.startsWith(PAGE) || req.url.startsWith(CDN)) {
    e.respondWith(caches.open(CACHE).then((c) => c.match(req.url)).then((hit) => hit || fetch(req)));
  }
});

// Knopf „Aktualisieren“ in der App
self.addEventListener("message", (e) => {
  if (e.data !== "refresh") return;
  e.waitUntil(refresh().catch(() => {}).then(() => e.ports[0]?.postMessage("ok")));
});
