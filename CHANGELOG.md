# Changelog

Development history of Below the Surface. Newest first. (Kept out of the site itself.)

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
