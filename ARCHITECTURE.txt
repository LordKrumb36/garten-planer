# GartenPlaner: Architektur & Workflows (Stand: Dezember 2026)

Dieses Dokument beschreibt die interne Dateistruktur, die System-Architektur sowie die Kern-Workflows der **GartenPlaner**-Webanwendung.

- **Live-App (Vercel):** https://garten-planer-blond.vercel.app
- **Repository:** https://github.com/LordKrumb36/garten-planer

---

## 📂 1. App-Struktur (Dateisystem)

Das Projekt basiert auf **React (TypeScript)**, gebündelt mit **Vite**, gestylt mit **CSS** und deployt über **GitHub & Vercel**.

```
garten-planer/
├── public/
│   ├── images/                        # 54 optimierte WebP-Gartenfotos (image1.webp - image54.webp)
│   ├── 2024_Aussaatkalender-Bingenheimer-Saatgut.pdf
│   └── Mischkulturen.pdf
├── src/
│   ├── seeds/                         # JSON-Dateien für 77 gepflegte Pflanzensorten (inkl. Okt-2026-Bestellung)
│   │   ├── initial_seeds.json
│   │   ├── lauch.json
│   │   ├── zucchini.json
│   │   └── ...
│   ├── utils/
│   │   ├── beds.ts                    # Saisons laden/speichern, Abgleich mit dem veröffentlichten Plan, Umbenennungen
│   │   ├── cloud.ts                   # Online-Speicher (Supabase): Pläne laden, speichern, mit den Dateien zusammenführen
│   │   ├── useCloudSync.ts            # Abgleich zwischen Geräten: wann geladen und gespeichert wird
│   │   ├── rotation.ts                # Fruchtfolge: Pflanzenfamilien, Anbaupausen, Warnungen je Beet
│   │   └── companion.ts               # Pflanzenfamilien- & Synonym-basierte Mischkultur-Prüfung
│   ├── App.css                        # Styling (Garten-Farbpalette, Filter, 3-Spalten-Spotlight, Timeline, Lightbox)
│   ├── App.tsx                        # Hauptkomponente (State-Management, Filter, UI-Rendering, Modals)
│   ├── beds_data.json                 # Beetpläne je Saison: { "2026": [...], "2027": [...] } (je 13 Freilandbeete + Gewächshaus)
│   ├── data.ts                        # Lädt & sortiert dynamisch alle seeds/*.json-Dateien alphabetisch
│   ├── documentation_data.json        # Chronologisches Tagebuch 2026 (23. Feb. - 18. Okt. 2026, 54 Fotos)
│   └── main.tsx                       # React-Einstiegspunkt
├── supabase/
│   ├── setup.sql                      # Tabelle & Zugriffsregeln, einmal im Supabase-SQL-Editor ausführen
│   └── login.sql                      # Nur für später: Ändern erst nach Anmeldung
├── .env.example                       # Vorlage für die Supabase-Zugangswerte (.env wird nicht hochgeladen)
├── index.html                         # HTML-Grundgerüst
├── package.json                       # npm-Abhängigkeiten & Build-Skripte
├── tsconfig.json                      # TypeScript-Konfiguration
├── vite.config.ts                     # Vite-Konfiguration & Custom API-Server-Plugins (nur Dev-Modus)
└── watcher.js                         # Hintergrund-Watcher für fehlende Saatgut-Daten
```

---

## 🔄 2. Die 5 Kern-Workflows

```mermaid
graph TD
    A["Gärtner im Browser-UI"] -->|Beete anlegen, benennen & sortieren| B["Beet-Planer & Familien-Mischkultur-Prüfung"]
    A -->|Speichert lokal im Browser| C["localStorage + optional beds_data.json (Dev)"]
    C -->|Git Commit & Push| D["GitHub / Vercel Live Deployment"]

    E["Garten 2026.docx"] -->|Extraktion & WebP-Optimierung| F["Foto-Tagebuch & Timeline (54 Fotos)"]
    F -->|Sortierung, Sprungleiste & Lightbox| A

    A -->|Fehlendes Saatgut / neue Bestellung| G["src/seeds/*.json & pending_research.log"]
    G -->|Recherche via Web & PDF| H["Saatgut-Datenbank (77 Sorten)"]
    H -->|Kalender, Filter & 3-Spalten-Spotlight| A
```

### A. Planungs-, Filter- & Mischkultur-Workflow
* **Ziel:** Zusammenstellung von Beeten mit optimalen Pflanzenkombinationen zur Ertragssteigerung und Schädlingsabwehr.
* **Mischkultur-Logik (`src/utils/companion.ts`):** Für jede Reihe in einem Beet werden alle Nachbarschaften über Pflanzenfamilien und Synonyme ausgewertet (z. B. `Kohlarten` ↔ Spitzkohl/Wirsing/Rotkohl/Brokkoli/Kohlrabi/Pak Choi, `Möhren` ↔ Karotten, `Lauch` ↔ Porree, `Bohnen` ↔ Busch-/Stangen-/Dicke-/Feuerbohne/Edamame).
  * Zusammengesetzte Namen, die eine andere Pflanze enthalten, stehen in `COMPOUND_ALIASES` (`Knoblauch`/`Schnittlauch`/`Bärlauch` ≠ `Lauch`, `Salatgurke` ≠ `Salat`).
  * `goodNeighbors` färben den Hintergrund grün ein und listen alle guten Partner im Tooltip.
  * `badNeighbors` lösen eine rote Warnung mit allen Konflikten (und ggf. guten Partnern) aus.
* **Saisons:** Über die Jahresauswahl hat jedes Jahr einen eigenen Beetplan. „+ Jahr“ legt die nächste Saison mit denselben Beeten ohne Pflanzen an. Beete behalten über alle Jahre dieselbe `id`, darüber läuft der Fruchtfolge-Vergleich. Voreingestellt ist das aktuelle Jahr, ab November das folgende. Filter wie „Nur meine Beete“ beziehen sich auf die gewählte Saison.
* **Fruchtfolge (`src/utils/rotation.ts`):** Stand dieselbe Pflanzenfamilie innerhalb der Anbaupause schon im Beet, erscheint eine orange Warnung mit Jahr und Vorgänger; die Pflanzauswahl trennt passende und gesperrte Sorten. Pausen: 3 Jahre, Kreuzblütler 4, Erbsen 6 (Quelle: Landwirtschaftskammer Schleswig-Holstein, „Fruchtfolge im Garten“), Lauchgewächse 4 (eigene Saatgut-Daten). Mehrjährige Pflanzen (z. B. Artischocke) dürfen stehen bleiben. Neue Pflanzenarten bei Bedarf in `FAMILIES` ergänzen.
* **Übersicht & Filter:**
  * Am Handy (bis 768 px) springt eine mitlaufende Leiste direkt zu **Jetzt**, **Kalender** und **Beete**.
  * Das **Monats-Spotlight** zeigt 3 Karten (**Voranzucht**, **Aussaat/Pflanzung**, **Ernte**) mit Umschalter **„Nur meine Beete“**.
  * Der **Anbaukalender** ist alphabetisch sortiert und filterbar nach **Kategorie** (`Gemüse`, `Kräuter`, `Salat`, `Blumen`), **Zehrer-Klasse** (`Stark-/Mittel-/Schwachzehrer`), Suche (Name/Herkunft) und **„In meinen Beeten“**.
  * Die Beete stehen wie im Garten **untereinander**: Beet 1 oben bis Beet 13, darunter das Gewächshaus. Am PC ist jedes Beet ein breiter Streifen mit den Pflanzen nebeneinander; die Pfeile verschieben ein Beet nach oben oder unten.
  * Über Beet 1 steht der **Gartenüberblick**: vier Fotos vom 20. Juni 2026 mit den Beeten 1–11 von links nach rechts (`OVERVIEW_PHOTOS` in `src/utils/beds.ts`, kleine Fassungen als `public/covers/ueberblick-*.webp`). Ein Klick vergrößert sie.
  * Jedes Beet zeigt ein **Vorschaubild**: das zugeschnittene Bild aus `public/covers/` (Feld `cover` in `src/beds_data.json`), sonst das neueste Foto. Hat eine Saison noch keine Fotos, erscheint die Vorschau des letzten Jahres mit Jahreszahl. Ein Klick öffnet die Galerie; Fotos früherer Jahre sind dort nur zum Ansehen.
  * Beetnamen (inkl. **Gewächshaus**) sind direkt inline editierbar; ein Klick auf eine Beet-Reihe öffnet direkt das Pflanzen-Detail-Modal.

### B. Foto-Tagebuch- & Timeline-Workflow
* **Ziel:** Visualisierung des Wachstumsfortschritts über die gesamte Saison 2026 hinweg (23. Februar – 18. Oktober 2026).
* **Logik:** Text und 54 Bilddateien wurden aus `Garten 2026.docx` extrahiert, EXIF-korrigiert und als optimierte WebP-Dateien (`public/images/image1.webp` – `image54.webp`) gespeichert.
* **Zuordnung zu Beeten:** 41 der 54 Fotos stehen in `src/beds_data.json` (Saison 2026, `images`) chronologisch bei allen Beeten, die darauf gut zu sehen sind; ein Foto kann zu mehreren Beeten gehören. Vom Rasen aus liegen die Beete von links (1) nach rechts (13). Die Zählung im Tagebuch-Text vom 3. April („Beet 1 Spitzkohl …“) beginnt erst bei Beet 3. Nicht zugeordnet sind Blühstreifen, Kübel, Ernte und Nahaufnahmen ohne erkennbares Beet.
* **Navigation:** Die Timeline bietet einen **Sortier-Umschalter** (*Neueste zuerst* / *Älteste zuerst*), eine **Datums-Sprungleiste** sowie ein **Lightbox-Modal** mit Klick- und Tastaturnavigation (`←`, `→`, `Esc`).

### C. Sicherungs- & Deployment-Workflow
* **Ziel:** Zuverlässige lokale Persistenz im Browser und sauberes Deployment auf Vercel.
* **Ablauf:**
  1. Nur echte Änderungen an Beeten werden je Saison im `localStorage` gesichert (2026: `garden-beds-v2`, danach `garden-beds-v2-<Jahr>`), zusammen mit dem Plan, auf dem sie beruhen (Endung `-base`). Ohne eigene Änderungen folgt jeder Browser automatisch dem Online-Plan (siehe Online-Abgleich), sonst dem veröffentlichten `src/beds_data.json`. Hat sich der veröffentlichte Plan seit den eigenen Änderungen geändert, fragt ein Hinweis, welcher Stand gelten soll; über **Zurücksetzen** lässt sich jederzeit der GitHub-Stand (`src/beds_data.json`) wiederherstellen.
  2. Im lokalen Entwicklungsmodus (`npm run dev`) stehen zusätzlich **Planung sichern** (schreibt `src/beds_data.json`), **Synchronisieren** und **Asset wählen** zur Verfügung. Auf der Live-App (Vercel) werden diese Dev-only-Buttons automatisch ausgeblendet; neu angelegtes Saatgut wird online im `localStorage` (`garden-custom-seeds-v1`) gespeichert. Wird eine Sorte umbenannt, ziehen die Beete mit; online merkt sich `replaces` die ersetzte Original-Sorte.
  3. Die Dev-API findet Sorten über ihren Namen statt über den Dateinamen (auch in `initial_seeds.json`), passt beim Umbenennen `src/beds_data.json` an und lehnt doppelte Namen ab.
  4. Nach lokalen Datei-Updates löst `git push` den automatischen Vercel-Build aus.

### D. Online-Abgleich (Supabase)
* **Ziel:** Änderungen am Beetplan kommen auf allen Geräten an. Der Gartenplaner hat dafür ein eigenes Supabase-Projekt (getrennt von der Weinapp).
* **Einrichtung:** `supabase/setup.sql` ausführen, dann `VITE_SUPABASE_URL` und `VITE_SUPABASE_ANON_KEY` bei Vercel und lokal in `.env` eintragen. Ohne diese Werte läuft die App wie vorher, nur mit `localStorage`.
* **Zugriff:** Vorläufig ohne Anmeldung: Jeder mit dem Link darf den Plan lesen und ändern. Eine Anmeldung ist vorbereitet, die Schritte stehen in `supabase/login.sql`.
* **Ablauf:**
  1. Die App lädt die Pläne beim Start und immer, wenn sie wieder in den Vordergrund kommt. Änderungen speichert sie nach etwa einer Sekunde (Tabelle `bed_plans`, eine Zeile je Saison).
  2. Liegt eine Saison online, gilt dieser Plan vor `src/beds_data.json`. Pflanzen dann in der App ändern, nicht in der Datei. Neue Fotos und Vorschaubilder aus der Datei kommen weiterhin dazu.
  3. Haben zwei Geräte gleichzeitig geändert, wird nichts überschrieben: Ein Hinweis fragt, welcher Stand gelten soll.
  4. Ist Supabase pausiert oder nicht erreichbar, läuft die App mit dem letzten bekannten Stand (`garden-cloud-v1` im `localStorage`) weiter und holt das Speichern nach.
  5. **Planung sichern** (Dev-Modus) schreibt den aktuellen Stand als Sicherung in `src/beds_data.json`.
* **Noch nicht abgeglichen:** eigene oder umbenannte Sorten und neue Fotos.

### E. KI-Recherche- & Saatgut-Workflow
* **Ziel:** Pflege eines vollständigen, dublettenfreien Saatgut-Katalogs (inkl. direkter Übernahme neuer Bingenheimer-Bestellungen).
* **Ablauf:**
  1. Neue Bestellungen (z. B. `.eml` oder PDF) oder fehlende Daten (`pending_research.log`) werden recherchiert (Web + `gartentipp313.pdf` / Bingenheimer Aussaatkalender).
  2. Jede Sorte wird mit `category`, `nutrientConsumption`, `origin`, `instructions`, `calendar` (`V`/`D`/`P`/`E`) sowie `goodNeighbors`/`badNeighbors` als JSON in `src/seeds/` abgelegt und automatisch von `src/data.ts` alphabetisch eingebunden.

---

## 🛠️ 3. Wichtige Terminal-Befehle

| Befehl | Beschreibung |
| :--- | :--- |
| `npm run dev` | Startet den lokalen Vite-Entwicklungsserver inkl. lokaler Speicher-API unter `http://localhost:5173/`. |
| `npm run build` | Prüft TypeScript (`tsc`) und kompiliert das Projekt in statische Dateien im Ordner `dist/`. |
| `node watcher.js` | Startet das Hintergrund-Monitoring für fehlende Saatgut-Daten. |
| `git push` | Lädt den aktuellen Stand der App, Saatgut-Daten, Planung und Fotos auf GitHub hoch (triggert Vercel-Deploy). |
