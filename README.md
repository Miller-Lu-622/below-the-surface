# Below the Surface · 水面之下

**What every industry knows and rarely says.** A bilingual (English / 中文) field guide to the hidden information behind everyday things and everyday systems: the standards and marks, approval tiers, unseen contaminants and usage traps, and the channels, deadlines and framing that decide whether a report, complaint or dispute goes anywhere. It is built as a **MERN application split into microservices**.

**Live (static build):** https://miller-lu-622.github.io/below-the-surface/ · **Architecture page:** [`/architecture`](https://miller-lu-622.github.io/below-the-surface/architecture/) · **中文:** [`/zh/`](https://miller-lu-622.github.io/below-the-surface/zh/)

![Below the Surface](docs/screenshot.png)

## Scan a label

[`/scan`](https://miller-lu-622.github.io/below-the-surface/zh/scan/) reads a photo of a pack's back label **on your phone** (Tesseract.js in a Web Worker; the photo is never uploaded) and matches the wording against each topic's label cues: "食品级 / PP / 可微波" leads to *only #5 PP suits heat*, "UMF / MGO" to *Mānuka numbers aren't interchangeable*. You can also type or fix the text. The site installs to the home screen and works offline, scanner included, once the reader has been downloaded (~9 MB, once).

## Architecture

```mermaid
flowchart TB
  web["React SPA<br/>Vite · React Router · TanStack Query"] --> gw
  gw["API gateway :4000<br/>reverse proxy · rate limits · BFF composition · circuit breakers"]
  gw --> content["content :4001<br/>Express · Mongoose"]
  gw --> search["search :4002<br/>in-memory MiniSearch index"]
  gw --> progress["progress :4003<br/>Express · Mongoose"]
  content --> m1[("MongoDB<br/>bts_content")]
  progress --> m2[("MongoDB<br/>bts_progress")]
  content -- "content.topic.* / content.reseeded" --> bus{{NATS}}
  bus -- rebuild index --> search
  bus -- invalidate cache --> gw
```

| Service | Owns | Highlights |
|---|---|---|
| **gateway** | nothing (stateless) | One public origin; `http-proxy-middleware` per service; `x-request-id` propagation; CORS; per-IP rate limits (stricter for writes); **BFF endpoints** `/api/discover` and `/api/insights/top` that compose content + progress; **circuit breakers**, timeouts and retries; **graceful degradation** when progress is down; aggregated `/api/health`; OpenAPI 3.1 + Swagger UI at `/api/docs` |
| **content** | fields, topics, situations (MongoDB) | Aggregation pipelines (`$unwind`, `$lookup`) for Things A–Z and the standards index; **pinyin collation** for Chinese sorting; content version as **ETag** (`304 Not Modified`); JWT-guarded writes (`editor` / `admin`) validated by zod; publishes domain events |
| **search** | its own read model (in memory) | No database: builds en + zh indexes from the content snapshot, **rebuilds on events** (debounced, atomic swap), conditional polling as a safety net; Chinese word segmentation via `Intl.Segmenter` plus single-character recall; fuzzy English matching |
| **progress** | anonymous reading progress (MongoDB) | Random UUID per browser, no personal data; idempotent `$addToSet` batches; most-uncovered ranking by aggregation; TTL index; `DELETE` to forget a visitor |

**Shared code (`packages/shared`)**: zod schemas are the single source of truth for the API, the seed and the web app. The domain logic and the search engine are **isomorphic**: the services run them, and the static GitHub Pages build runs the same code in the browser on an exported snapshot. Server helpers provide the service scaffold (helmet, pino structured logs, health/readiness, error mapping, graceful shutdown), the NATS bus with an in-memory fallback, `fetchJson` with timeout, retry and breaker, and JWT auth.

**Two deployment modes, one front end**

- **Live:** `VITE_API_URL=/api`; every view calls the gateway, and progress syncs to the progress service.
- **Static:** no `VITE_API_URL`; the app loads `data/snapshot.json` and runs `catalog()`, `thingsOf()`, `SearchEngine` etc. in the browser. This is what GitHub Pages serves.

**Prerendered, then hydrated.** The Pages build renders every route in both languages to HTML at build time (122 pages), using the same React tree and route loaders as the browser (`apps/web/src/entry-server.tsx`, `apps/web/scripts/prerender.ts`). Each page ships its own title, description, canonical URL, `hreflang` alternates, Open Graph tags and, for topics, `Article` JSON-LD with its citations, plus a `sitemap.xml`. Pages read fine with JavaScript off; with it on, React hydrates the HTML. The language is part of the address (`/topics/x`, `/zh/topics/x`), and links from the old hash-routed versions (`#/topics/x`, `#nasal-rinse`) are upgraded on load.

**Evidence, point by point.** Every hidden point records which of the topic's sources back it and whether the claim has been **checked against the original text** of that source, and when. The page shows one of three marks: *checked* (with the date), *cited* (a source is given, not yet compared line by line), or *source needed*. The schema refuses a "checked" mark without a source and source numbers that don't exist. Current state: 24 checked, 72 cited, 77 need a source; the [CHANGELOG](CHANGELOG.md) lists the official pages each check was made against.

More detail and the design decisions are in [docs/architecture.md](docs/architecture.md).

## Run it

**Everything in Docker** (MongoDB, NATS, 4 services, nginx):

```bash
docker compose -f infra/docker-compose.yml up --build
```

The web app is at http://localhost:8080, the API docs at http://localhost:8080/api/docs/ and health at http://localhost:8080/api/health.

**Local development** (Node 22+, a local `mongod`):

```bash
npm install
cp .env.example .env
npm run seed
npm run dev
```

This runs content, search, progress, gateway and Vite (http://localhost:5173) with hot reload. Without `NATS_URL` the services fall back to an in-process bus and log a warning.

**Static mode only:** `npm run dev:static`.

## Observe it

Add the observability overlay to get traces, metrics and a dashboard:

```bash
docker compose -f infra/docker-compose.yml -f infra/docker-compose.observability.yml up --build
```

| | |
|---|---|
| **Jaeger** http://localhost:16686 | OpenTelemetry traces. One trace follows a request through the gateway, the services and MongoDB, and across NATS: a content write shows the `PUT`, its MongoDB commands, the `publish` and both consumers (gateway cache, search), then search pulling the new snapshot ~250 ms later. Every API response carries `x-trace-id`, and every log line written inside a request carries `trace_id`. |
| **Prometheus** http://localhost:9090 | `/metrics` on every service: request latency by route template, calls between services by outcome, MongoDB command timings, events published/consumed, circuit-breaker state, search index size and rebuild time, degraded responses, Node.js runtime metrics. |
| **Grafana** http://localhost:3000 | A provisioned dashboard over all of the above (local only: anonymous admin, no login). |

![A content write traced through the gateway, the content service, MongoDB, NATS and the search service](docs/jaeger-trace.png)

![Grafana dashboard: traffic, latency by route, calls between services, MongoDB, events, breakers](docs/grafana.png)

Tracing already paid for itself: the first trace of a content write showed each snapshot request running the version query batch twice. It now runs once (15 → 9 MongoDB commands per snapshot).

## Try the API

```bash
curl localhost:8080/api/health
curl "localhost:8080/api/search?q=大米&lang=zh"
curl "localhost:8080/api/content/standards?lang=en&q=uv400"
curl -i localhost:8080/api/content/catalog            # note the ETag; resend with If-None-Match → 304
V=$(uuidgen | tr A-Z a-z)
curl -XPOST localhost:8080/api/progress/visitors/$V/seen -H 'content-type: application/json' -d '{"keys":["nasal-rinse:0"]}'
curl "localhost:8080/api/discover?visitor=$V"
# writes need a token: JWT_SECRET=... npm run token -w services/content -- editor me
```

## Tests and CI

```bash
npm test          # Vitest + Supertest; starts a throwaway mongod if MONGO_URL is unset
npm run typecheck
npm run build:pages && npm run e2e   # Playwright + axe on the Pages build, desktop and mobile
npm run lighthouse                   # Lighthouse CI on the same build
```

The tests cover:
- **Contract checks:** the seed must pass the shared schemas, and the MongoDB aggregations must match the reference implementation.
- **Auth:** 401, 403 and 400 paths.
- **Events:** a write publishes an event and bumps the ETag.
- **Search:** typo tolerance, plus Chinese segmentation and single-character matches.
- **Gateway:** composition, cache invalidation on events, degraded mode, 502 on an unreachable service, and the circuit breaker state machine.
- **Evidence:** every point has a record, refs point at real sources, nothing is "checked" without a source.
- **Label scanning:** normalisation of OCR output, cue matching and ranking against the real seed, highlight merging.
- **End to end (Playwright, against the Pages build as served):** prerendered HTML and metadata, reading with JavaScript off, hydration with zero console errors, language switching, old hash links, 404s, in-browser Chinese search, evidence links, progress across pages, no sideways overflow on mobile, real OCR of a rendered label photo (with a check that nothing leaves the site), the web app manifest, and offline use through the service worker.
- **Accessibility:** axe-core WCAG 2.1 AA on every page type in both languages; no serious or critical violations allowed.
- **Lighthouse CI** (median of 3, mobile): accessibility ≥ 95, SEO ≥ 95, best practices ≥ 90 are enforced. Current medians: performance 93–95, accessibility 98–100, best practices 100, SEO 100.

GitHub Actions run four jobs:
- Typecheck, tests (against a MongoDB service container) and build.
- End-to-end: Pages build, Playwright, axe and Lighthouse CI, with reports kept as artifacts.
- Docker image builds for every service.
- A Pages deploy of the static build, which ships only if its browser tests pass.

## Project structure

```
apps/web/            React 19 app, prerendered at build time (scripts/prerender.ts, which also writes the service worker); public/ holds earlier designs
e2e/                 Playwright end-to-end and axe accessibility tests
services/gateway/    API gateway + BFF + OpenAPI
services/content/    content service (MongoDB), seed and token CLIs
services/search/     search service (in-memory index, event-driven rebuilds)
services/progress/   progress service (MongoDB)
packages/shared/     zod schemas, domain logic, search engine, server toolkit
data/seed/           content as JSON (source of truth for seeding)
infra/               Dockerfiles, docker-compose, nginx
scripts/             static export, Pages-like static server, test MongoDB, one-off data migrations
```

## Adding content

1. Edit `data/seed/topics.json`. Each topic needs `en` and `zh`, `things` for the A–Z index, `sources` (with a `kind`) and one `evidence` record per hidden point: `refs` to the sources that back it, and `checked` only once the claim has been compared with the source's original text. Optional `cues` let the label scanner find the topic: label wording as a regular expression plus the hidden point it should surface (see `scripts/data/cues.py`).
2. Add the topic to any matching situation in `situations.json`.
3. Run `npm test`, which validates the schemas and the references between files.
4. Run `npm run seed`.

In a running stack, `PUT /api/content/topics/:id` with an editor token does the same at runtime, and the search index and caches update via events.

## Design history

Every redesign keeps the previous one:
- [/v6/](https://miller-lu-622.github.io/below-the-surface/v6/): the single-file vanilla JS version this app was ported from (tag `v6-static`).
- [/ocean/](https://miller-lu-622.github.io/below-the-surface/ocean/) (tag `v5-ocean`).
- [/classic/](https://miller-lu-622.github.io/below-the-surface/classic/) (tag `v3-bright`).

---

For general education; not a substitute for a doctor, pharmacist or testing lab. Standards change; the latest official text prevails.
