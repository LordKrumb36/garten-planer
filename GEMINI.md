The Garten-Planer app is a specialized tool for managing garden beds, seed data, and seasonal photo documentation, featuring a React/TypeScript frontend (Vite) deployed on Vercel (`https://garten-planer-blond.vercel.app`).

## Application Workflow
1. **Seed Management:** Individual seeds (77 deduplicated varieties, including the Oct 2026 Bingenheimer order) are stored in `src/seeds/` as JSON files and dynamically aggregated and sorted alphabetically (`de`) by `src/data.ts`. Data includes `name`, `category` (`Gemüse`, `Kräuter`, `Salat`, `Blumen`), `nutrientConsumption` (`Starkzehrer`, `Mittelzehrer`, `Schwachzehrer`), `origin` (e.g., Bingenheimer Saatgut), `instructions`, `calendar`, and companion planting info.
2. **Bed Planning & Companion Checking:** Beds (13 outdoor beds + `Gewächshaus`) are planned per season: `src/beds_data.json` maps years to bed lists (`{ "2026": [...], "2027": [...] }`), and a bed keeps its `id` across years. The season picker defaults to the current year, from November on the next one; `+ <year>` adds an empty season. Beds follow the published `src/beds_data.json` unless the user made local edits. `src/utils/beds.ts` stores only real edits per season in `localStorage` (`garden-beds-v2` for 2026, `garden-beds-v2-<year>` afterwards) plus the published plan they are based on (suffix `-base`); if the published plan changed since, a notice asks which version to use. One-click reset returns to the published plan. Bed names are inline-editable and beds can be reordered with up/down arrows. Beds are always listed top to bottom as in the real garden (Beet 1–13, then `Gewächshaus`), on desktop as full-width strips with plants side by side; do not turn this back into a multi-column grid. Clicking a row's plant opens its detail modal. Real-time companion planting evaluation lives in `src/utils/companion.ts`, using plant-family and synonym matching (`Kohlarten`, `Bohnen`, `Möhren`/`Karotten`, `Lauch`/`Porree`, etc.) and reporting all good/bad pairings. Compound names that contain another plant (`Knoblauch`, `Schnittlauch`, `Salatgurke`) are separated via `COMPOUND_ALIASES`. Crop rotation lives in `src/utils/rotation.ts`: it warns when the same plant family grew in the bed within its break (3 years, crucifers and alliums 4, peas 6; perennials may stay). Add new plant types to `FAMILIES` there.
3. **Jungpflanzen-Support:** The system supports both seeds and young plants. For young plants (e.g., from Dehner), the calendar starts directly with the planting phase (`P`), skipping `V` and `D`.
4. **Foto-Dokumentation 2026:** Integrates historical plant growth notes and 54 EXIF-corrected WebP photos (`public/images/image1.webp`–`image54.webp`, Feb 23 – Oct 18, 2026) extracted from `Garten 2026.docx` into `src/documentation_data.json`. 41 photos are linked to every bed clearly visible in them via `images` in `src/beds_data.json` (season 2026, chronological). The April 3 diary text counts beds from Beet 3 ("Beet 1 Spitzkohl" = Beet 3). Includes newest/oldest sort toggle, date jump bar, and a lightbox modal with click and keyboard navigation (`ArrowLeft`, `ArrowRight`, `Escape`).
5. **UI/UX:** The React frontend provides a 3-column monthly spotlight (`Voranzucht`, `Aussaat / Pflanzung`, `Ernte`) with a "Nur meine Beete" toggle, a filterable seasonal calendar (category, nutrient class, search, and "In meinen Beeten" chips), a bed planner with gallery modals, and a responsive mobile layout with sticky calendar columns. Local-only dev server actions (`/api/*`) are automatically hidden in production (`!import.meta.env.DEV`), while adding custom seeds in production persists to `localStorage` (`garden-custom-seeds-v1`). Renaming a seed also renames it in the beds (`replaces` marks the built-in seed a local rename stands in for). The dev API looks seeds up by name across all files (incl. `initial_seeds.json`), never by guessed filename. On phones (≤768px) a sticky jump bar links to `Jetzt`, `Kalender`, and `Beete`.
6. **Calendar Logic:**
   - **V**: Voranzucht (Indoor/Greenhouse)
   - **D**: Direktsaat (Direct sowing in bed, no prior Voranzucht)
   - **P**: Pflanzung (Transplanting to bed after Voranzucht)
   - **E**: Ernte (Harvest)
7. **Resources:** The UI provides direct access to the official Bingenheimer seed calendar and companion planting guides (`Mischkulturen.pdf`).
8. **Automatic Research:** `watcher.js` identifies seeds with missing `instructions` and logs them to `pending_research.log`.
9. **Agent Mandate:** Scan for "pending" seeds or newly provided order files (`.eml` / `.pdf`), perform research (via `gartentipp313.pdf` & web search), and update `src/seeds/*.json` with `instructions`, `nutrientConsumption`, `calendar`, `goodNeighbors`, `badNeighbors`, and `origin`. **If `origin` is specified, it MUST be included in the web search query for higher precision.** Otherwise, a general search is performed.
10. **Documentation Maintenance (Mandatory):** After any meaningful code, data, photo, or workflow update, ALWAYS update `ARCHITECTURE.md`, `ARCHITECTURE.txt` (identical mirror), and `GEMINI.md` in the same session so counts, file trees, workflows, and features stay current.

## Main Commands

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the Vite development server (UI + local `/api/*` endpoints) inside `garten-planer`. |
| `node watcher.js` | Start the seed watcher (background monitoring) inside `garten-planer`. |
| `npm run build` | Type-check (`tsc`) and compile the React application for production inside `garten-planer`. |
| `npm run preview` | Preview the production build locally inside `garten-planer`. |
| `git push` | Push changes (including seed/bed/photo updates) to GitHub/Vercel. |

---
*Note: Always check `pending_research.log` inside `garten-planer` for seeds requiring data enrichment.*
