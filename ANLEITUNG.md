# Fundus – Einrichtung (Stufe 1)

Fundus nutzt **dasselbe Supabase-Projekt wie die Bibliothek** (teapmymbbgoeiasygibi).
Dein Login aus der Bibliothek funktioniert deshalb auch hier.

Lokal ausprobieren ohne Einrichtung: http://localhost:8796/?demo

---

## 1. Datenbank anlegen (einmalig, ca. 2 Minuten)

1. https://supabase.com/dashboard → Projekt öffnen → links **SQL Editor**.
2. Inhalt von `supabase/schema.sql` einfügen → **Run**.
3. Unter **Authentication → Users** mit **Add user** deine Frau und deinen Sohn anlegen
   (E-Mail + Passwort, „Auto Confirm User“ anhaken). Du selbst bist schon da.
4. Im **SQL Editor** die Familie eintragen (E-Mail-Adressen anpassen):

```sql
insert into public.fundus_members (user_id, name)
select id, 'Gerhard' from auth.users where email = 'DEINE-EMAIL'
on conflict (user_id) do nothing;

insert into public.fundus_members (user_id, name)
select id, 'VORNAME' from auth.users where email = 'EMAIL-DEINER-FRAU'
on conflict (user_id) do nothing;
```

5. **Wochenplan und Einkaufsliste:** Inhalt von `supabase/wochenplan.sql` im SQL Editor einfügen → **Run**.
6. **Sicherheit:** Inhalt von `supabase/sicherheit.sql` im SQL Editor einfügen → **Run**
   (Import-Schlüssel nur für die eigene Person sichtbar, Schlüssel erneuerbar).
7. **Mehrere Seiten:** Inhalt von `supabase/mehrseitig.sql` im SQL Editor einfügen → **Run**
   (Kurzbefehl-Bilder, die innerhalb von 25 Sekunden hintereinander kommen, werden ein Rezept).
8. **Tägliches Dutzend:** Inhalt von `supabase/dutzend.sql` im SQL Editor einfügen → **Run**
   (persönliche Abhak-Liste unter „Mehr“, jede Person sieht nur ihre eigenen Häkchen).
9. **Meldungen entfernen:** Inhalt von `supabase/meldungen.sql` im SQL Editor einfügen → **Run**
   (Fehlermeldungen im Eingang lassen sich mit ✕ wegtippen).

## 2. Claude-Schlüssel hinterlegen (einmalig)

1. https://console.anthropic.com → **API Keys** → **Create Key** (Name: Fundus).
   Unter **Billing** etwas Guthaben aufladen, 5 € reichen für viele Monate.
2. Im Supabase-Dashboard: **Edge Functions → Secrets** → **Add new secret**
   - Name: `ANTHROPIC_API_KEY`
   - Wert: der kopierte Schlüssel

Den Schlüssel trägst nur du selbst ein. Er steht nie in der App.

## 3. Import-Funktion veröffentlichen (einmalig)

1. **Edge Functions → Deploy a new function → Via Editor**.
2. Name: `fundus-import`
3. Den ganzen Inhalt von `supabase/functions/fundus-import/index.ts` einfügen → **Deploy**.
4. Danach in der Funktion unter **Details/Settings** den Schalter
   **„Enforce JWT verification“ AUSschalten** → speichern.
   (Der Kurzbefehl meldet sich mit dem persönlichen Import-Schlüssel an, nicht mit dem App-Login.
   Die Funktion prüft diesen Schlüssel selbst.)

Kosten: Pro Screenshot-Import etwa 3–7 Cent (Claude Opus 5.5).

## 4. App ins Netz stellen (GitHub Pages)

Wie bei der Bibliothek: eigenes Repo `Fundus`, Pages auf `main` / Wurzelordner.
Danach am iPhone in Safari öffnen → Teilen → **Zum Home-Bildschirm**.
Das Gleiche auf iPad; am MacBook in Safari: Ablage → **Zum Dock hinzufügen**.

---

## 5. iPhone-Kurzbefehl „An Fundus senden“

Die drei Werte (Adresse, öffentlicher Projekt-Schlüssel und dein Import-Schlüssel) findest du in der App unter
**Hinzufügen → iPhone-Kurzbefehl einrichten** mit Kopieren-Knopf.

In der App **Kurzbefehle** → **+** → oben Namen **An Fundus senden** geben. Dann diese Aktionen
in dieser Reihenfolge hinzufügen:

1. **Wenn** → *Kurzbefehleingabe* → *hat keinen Wert*
   - darunter: **Bildschirmfoto aufnehmen**
   - bei **Sonst**: Variable *Kurzbefehleingabe* hineinziehen
   - **Ende**
2. **Bild konvertieren** → Eingabe *Wenn-Ergebnis*, Format **JPEG**, Qualität etwa 80 %.
3. **Bildgröße ändern** → *Konvertiertes Bild* auf Breite **1400** (Höhe automatisch).
4. **Inhalte von URL abrufen**
   - URL: die Adresse aus der App (…/functions/v1/fundus-import)
   - Methode: **POST**
   - Header 1: Schlüssel `apikey`, Wert = öffentlicher Projekt-Schlüssel (beginnt mit `sb_publishable_`)
   - Header 2: Schlüssel `x-fundus-token`, Wert = dein Import-Schlüssel
   - Anfragetext: **Formular** → Feld hinzufügen → Typ **Datei**, Schlüssel `bild`, Wert *Bild mit geänderter Größe*
5. **Wörterbuchwert abrufen** → Schlüssel `meldung` aus *Inhalte von URL*.
6. **Mitteilung anzeigen** → *Wörterbuchwert*.

Unten in den Kurzbefehl-Details (ⓘ):
- **Im Share-Sheet anzeigen** einschalten, Eingabetypen nur **Bilder**.

### Zweimal auf die Rückseite tippen

Einstellungen → **Bedienungshilfen** → **Tippen** → **Auf Rückseite tippen** →
**Doppeltippen** → Kurzbefehl **An Fundus senden** wählen.

Jetzt in Instagram beim Rezept zuerst auf „… mehr“ tippen, damit die ganze Beschreibung
sichtbar ist, dann zweimal auf die iPhone-Rückseite tippen. Nach etwa einer Minute steht
das Rezept im Eingang.

### Mehrere Screenshots auf einmal

In der Fotos-App bis zu 10 Screenshots auswählen → Teilen → **An Fundus senden**.
Bilder eines Beitrags werden automatisch zu einem Rezept zusammengeführt.
Falls dabei nur ein Bild ankommt, die Bilder in der App unter **Hinzufügen** auswählen.

### Später: Sammelalbum „Fundus“ (optional)

Kurzbefehle → **Automation** → **Tageszeit** 21:00 → **Sofort ausführen** →
Aktion **Fotos suchen** (Album ist *Fundus*, Hinzufügedatum *in den letzten 1 Tagen*, Limit 10)
und danach dieselben Schritte 2–6 wie oben.

---

## Neue Version veröffentlichen

Bei Änderungen `APP_VERSION` in `app.js`, die Zahl in `version.json` und `?v=` in `index.html`
gemeinsam hochzählen. Die App zeigt dann „Neue Version verfügbar“.

## 10. Kalorien pro Portion (v15)

Im SQL Editor `supabase/kalorien.sql` ausführen, danach die Funktion `fundus-import` neu veröffentlichen. Bestehende Rezepte unter „Mehr → Kalorien pro Portion“ nachrechnen lassen.


## 11. Cholesterin-Wirkung (v18)

Im SQL Editor `supabase/cholesterin.sql` ausführen, danach die Funktion `fundus-import` neu veröffentlichen (Reihenfolge wichtig: erst SQL, dann Funktion). Bestehende Rezepte unter „Mehr → Kalorien und Cholesterin“ berechnen lassen.
