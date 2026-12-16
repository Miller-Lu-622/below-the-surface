# Changelog

Development history of Below the Surface. Newest first. (Kept out of the site itself.)

## v13.2 · 2026-12-16

- CI runs the whole Docker stack: a new `live` job starts `docker compose` (MongoDB, NATS, 5 services, nginx), checks every service is healthy and on NATS, and runs the live Playwright tests (`npm run test:live`, `playwright.live.config.ts`). Service logs and the report are kept when it fails. The Mac no longer needs Docker to check the live mode.

## v13.1 · 2026-12-16

- Fixed: hovering the bottom edge of a card that lifts on hover made it flicker every frame. A Playwright test now samples the lift on five card types.

## v13 · 2026-12-16

- **Content admin** at `/admin`, a structured, bilingual topic editor:
  - Hidden points, evidence and label cues stay aligned when points move; deleting a source renumbers the evidence that cites it.
  - Validation as you type with the shared schema, a live preview in either language and a change list.
  - Autosaved drafts, a warning before leaving with unsaved edits, and a note on every save.
  - History with diffs and restore; user management for admins.
- **Identity service** (`services/identity`, :4004): users, scrypt password hashes, login with lockout and identical failure answers, admin/editor roles, a last-admin guard and a CLI. It signs ES256 tokens; content verifies them against its JWKS. This replaces the shared `JWT_SECRET`, which let any service mint tokens.
- **Revisions** in the content service: every save records who, when, why and what changed. `If-Match` refuses stale saves (412), and a unique index lets only one of two racing saves win (409). Restore writes an old version as a new revision, and reseeds are recorded.
- **Sandbox** on GitHub Pages: the same editor and rules, with changes kept in the browser.
- Gateway: `/api/identity`, 10 login attempts a minute per address, identity in `/api/health`; OpenAPI updated. Compose, CI images, Prometheus and the tracing overlay include identity.
- Tests: 8 identity tests, 8 revision tests, 10 admin E2E tests (sandbox, desktop and mobile, axe), and a live-stack E2E test (`npm run test:live`).

## v12 · 2026-12-16

- **Scan a label** (`/scan`): take a photo of a pack; the text is read on the device (Tesseract.js in a Web Worker, engine and Chinese + English models served from this site, photo never uploaded) and matched to the topics and hidden points that answer that wording. The recognised text is editable, and typing works too.
- **Label cues**: 142 reviewed patterns on 28 topics (`cues` on each topic, validated by the schema); `scanLabel` / `normalizeLabel` in `@bts/shared` with unit tests.
- **Installable and offline**: web app manifest and icons; a hand-written service worker generated at build time precaches the app shell and the content snapshot, so every page and the scanner work offline.
- Redaction now lifts one character at a time, in reading order (shipped earlier the same day).
- Tests: OCR of a rendered label photo (and a check that no request leaves the site), manifest and icons, offline navigation and scanning, axe on the scanner page.

## v11 · 2026-12-16

- **Evidence round 2**: claims citing English-language official pages (FDA, CDC, EPA, NHS, ASPCA, KidsHealth NZ) were compared with those pages. 17 more points are checked (24 in all).
- Nine claims reworded to say exactly what the source says, for example: CDC asks for water labelled "distilled" or "sterile" for sinus rinsing (not a 47 °C heater threshold or a 24-hour rule, which the page doesn't give); OLE/PMD not under 3 (the EPA sets no age limit for DEET, so "from 2 months" is gone); xylitol "dangerous" with the effects ASPCA lists.
- Six points lost a source because the cited page, once read, doesn't cover them (brown-rice arsenic, aflatoxin with hepatitis B, "HEPA-type", DEET percentage, lilies, beards and respirators). They now show *source needed* until a better source is found.
- Not reachable for checking: Fire and Emergency NZ and NZ MPI (bot protection), the WHO formula guideline PDF (403). Those points stay *cited*.
- Deployment options researched and parked in [docs/deployment-plan.md](docs/deployment-plan.md).

## v10 · 2026-12-16

- **Distributed tracing** with OpenTelemetry across the gateway, the three services, MongoDB and NATS (trace context in message headers). Exported over OTLP to Jaeger; `x-trace-id` on every response and `trace_id` in every log line.
- **Prometheus metrics** on every service (`/metrics`): latency by route template, calls between services, MongoDB commands, bus events, circuit breakers, search index, degraded responses, Node.js runtime.
- **Observability overlay** for Docker Compose: Jaeger, Prometheus and a provisioned Grafana dashboard.
- Found with the first trace: snapshot requests computed the content version twice. Now once (15 → 9 MongoDB commands per snapshot).

## v9 · 2026-12-16

- **Evidence per hidden point.** Each point links to the sources that back it and says whether its claim was checked against the source's original text: *checked* (dated), *cited* or *source needed*. Sources now carry a kind (law, standard, regulator, health agency, research, industry body). Starting state: 7 checked, 94 cited, 72 need a source.
- Checks made on 2026-12-16 against official copies:
  - Environmental Protection Law (2014) Art. 57, reporters' confidentiality: gov.cn, content_2666434 → *pollution-reporting* point 6.
  - Open Government Information Regulations (2019, State Council Order 711) Arts. 29, 33, 51: gov.cn, content_5382991 → *info-requests* points 2 and 3.
  - Labour Contract Law Arts. 37, 46, 82: Jiangsu Tax Bureau copy of the law → *labor-disputes* points 1 and 5.
  - Labour Dispute Mediation and Arbitration Law Arts. 5, 27 (paras 1 and 4), 53: 12371.cn copy of the NPC text → *labor-disputes* points 3 and 4.
  - Not yet checked (official pages unavailable when tried): Civil Code Arts. 716/725/726, Consumer Protection Law Arts. 25/55, Commodity Housing Lease Measures Art. 14.
- **Prerendered pages.** Every route in both languages is rendered to HTML at build time and hydrated in the browser; per-page titles, descriptions, canonical and `hreflang` links, Open Graph tags, `Article` JSON-LD, `sitemap.xml` and `robots.txt`.
- **Real URLs.** Hash routing replaced by paths, with the language in the address (`/zh/...`). Old `#/...` and `#topic` links still work.
- **End-to-end tests** with Playwright (desktop and mobile), **axe** accessibility checks and **Lighthouse CI** in GitHub Actions; the Pages deploy runs the browser tests first.
- Accessibility fixes found by axe: search button name, keyboard access to scrolling regions, chart label contrast.

## v8 · 2026-12-15

- Warm paper palette (ivory and sand with a faint grain) instead of pure white.
- UV lamp: the claim stays readable under the beam, struck through in red, with the hidden fact lit in violet beneath it.
- New field **Rules & recourse** with five topics: reporting pollution, government information requests, consumer complaints, renting, leaving a job.
- Three new situations: pollution near home, renting a flat, when something goes wrong.
- Development changelog moved out of the page into this file.

## v7 · 2026-12-15

- Rebuilt as MERN + microservices: API gateway, content, search and progress services, a shared TypeScript package, NATS events.
- React 19 + Vite front end with live (gateway) and static (snapshot) modes; architecture page.
- Docker Compose stack, Vitest + Supertest tests, GitHub Actions CI and Pages deploy.

## v6 · 2026-12-15

- Invisible-ink redesign: UV-torch label hero, redacted hidden points that uncover as you read, Discover button and an uncovered counter; ocean design kept at /ocean/.

## v5 · 2026-12-15

- Find by situation (11 situations), by thing (Things A–Z, 117 things) and a global search palette (⌘K or /).

## v4 · 2026-12-15

- Ocean-depth redesign: full-bleed iceberg scene, depth gauge, glass cards; bright design kept at /classic/.

## v3 · 2026-12-15

- Renamed Below the Surface; bright redesign; new Pets field; 7 new topics.

## v2 · 2026-12-15

- Categories, standards index, page transitions; English default.

## v1 · 2026-12-15

- Six explainers, bilingual.
