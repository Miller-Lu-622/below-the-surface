# Architecture notes

## Boundaries

The site has three kinds of data with different owners, change rates and consistency needs. Each kind gets its own service.

| Data | Owner | Store | Writes | Reads |
|---|---|---|---|---|
| Fields, topics, situations | content | MongoDB `bts_content` | rare, by editors | constant, cacheable |
| Search index | search | process memory | derived only | every keystroke |
| Reading progress | progress | MongoDB `bts_progress` | frequent, tiny, per visitor | per visitor + aggregates |

Services never read another service's database. Search gets content through the content API's `/snapshot`. The gateway composes content and progress over HTTP.

## Decisions

**1. A gateway as the single public origin.** The browser sees one origin (`/api`), so CORS is configured in one place and cookies are never needed. Rate limits, request ids and API docs also live in one place. The gateway also hosts **backend-for-frontend** endpoints (`/discover`, `/insights/top`) so the UI makes one call instead of orchestrating two services.

**2. Events for derived data; HTTP for queries.** Content writes publish `content.topic.upserted`, `content.topic.deleted` and `content.reseeded` on NATS.
- The search service reacts by rebuilding its index: it debounces bursts of events, fetches the snapshot with `If-None-Match`, and swaps the index atomically.
- The gateway drops its hidden-point cache.

This is eventual consistency: a search can lag a write by a few hundred milliseconds. That's acceptable for this content. Missed events, for example a restart or the bus being down, are covered by a cheap conditional poll every 5 minutes.

**3. Search keeps no database.** The whole corpus is about 1,000 documents per language, so an in-memory MiniSearch index answers in about 1 ms and rebuilds in milliseconds. Persisting it would add a failure mode without benefit. If the corpus grows, this service is the seam to swap in MongoDB Atlas Search or OpenSearch without touching anything else.

**4. Shared, isomorphic domain code.** zod schemas, read-model functions (`catalog`, `thingsOf`, `standardsOf`, `pickDiscover`) and the search engine live in `packages/shared`.
- The content service's MongoDB aggregations are tested for equality against these reference functions.
- The static build runs them in the browser, so GitHub Pages serves a working site with no backend.

**5. Resilience at the gateway.** Calls the gateway composes have timeouts, one retry with backoff, and a per-upstream circuit breaker (closed → open → half-open). Progress is non-essential for `/discover`: if it fails, the response carries `degraded: ["progress"]` instead of an error. Proxied requests to a dead service return a clean `502` JSON body.

**6. Progress without accounts.**
- The browser generates a random UUID, and nothing personal is stored. `localStorage` is the source of truth on the device. New keys are batched to the server about every 1.2 s and on `pagehide`.
- On load, local and server sets are merged both ways.
- Writes use `$addToSet`, so retries are harmless.
- A TTL index expires visitors after a year of inactivity, and `DELETE /visitors/:id` forgets one immediately.

**7. Caching.** The content version is a hash of each collection's count and latest `updatedAt`. It serves as a strong ETag on `/catalog` and `/snapshot`, so revalidation costs a `304`. TanStack Query caches on the client.

**8. Prerender with the browser's own code.** The Pages build has no server, but search engines, social previews and readers without JavaScript should still get real pages. Rather than a second rendering path, the route table (with loaders that fill the TanStack Query cache) is shared: `createStaticHandler` + `renderToString` produce each page at build time, and the browser waits for the same loaders before `hydrateRoot`, so the first client render matches the HTML. Anything that differs between server and browser (stored progress, media queries) is read through `useSyncExternalStore` with an explicit server value, so hydration never mismatches. The language moved from app state into the URL so each language has its own prerendered, indexable address.

**9. Evidence as data, not prose.** "Checked against the original" is a property of each claim, stored next to it (`evidence[i] = { refs, checked }`) and validated by the schema. It is never inferred: a date is written only when someone has compared the claim with an official copy of the source. Totals are derived (`tally`) and shown per topic and site-wide, so the gap is visible rather than hidden.

**10. Hand-placed instrumentation at the system's seams.** OpenTelemetry's auto-instrumentation patches modules at load time, which needs an ESM loader hook for these bundled ESM services and instruments far more than matters here. Instead `@bts/shared/server` instruments the five seams this system has: incoming HTTP (one SERVER span and one histogram sample per request, labelled by route template), outgoing HTTP (`fetchJson`, the gateway's proxy), MongoDB (the driver's command monitoring), and NATS (PRODUCER/CONSUMER spans with `traceparent` in message headers). An `AsyncLocalStorage` context manager carries the active span through `await`s and timers, so the search service's debounced rebuild still joins the trace of the write that caused it. Without an OTLP endpoint nothing is recorded, but context still propagates, so tests and local dev cost nothing. Prometheus metrics share one registry per process with a `service` default label; `/metrics` is not routed through nginx, so it's never public.

**11. Label scanning on the device.** A label photo can contain anything, so it is never uploaded. Tesseract.js runs in a Web Worker from this site's own copy of the engine (the LSTM-only WebAssembly build matching the browser's SIMD support) and the compact `best_int` Chinese and English models: about 9 MB, downloaded on first use and cached. OCR output is noisy, so the matching is forgiving rather than clever: `normalizeLabel` folds full-width forms and removes the spaces OCR inserts between Chinese characters, and each topic's `cues` are reviewed regular expressions that point at the hidden point answering that wording. The recognised text stays editable, and matching re-runs on every edit, so a misread character is a one-tap fix. `scanLabel` is a pure function in `@bts/shared`, unit-tested against the real seed, and the cues are validated by the schema (valid pattern, can't match empty text, points at a real hidden point).

**12. A hand-written service worker.** The Pages build installs as an app and works offline. The precache list (app shell, home and scanner pages, hashed assets, snapshot, icons) is only known after prerendering, so `prerender.ts` writes `sw.js` itself instead of using a plugin. The rules are short enough to read in one screen: pages are network-first (always fresh online; offline, the cached page or the shell, which routes on the client from the cached snapshot), hashed assets and OCR files are cache-first, and the OCR cache survives new versions. A new version waits for old tabs to close rather than calling `skipWaiting`, so an open page never loses the files it was built with.

**13. One service issues tokens; the rest only verify them.** Users, password hashes and the signing key live in the identity service and nowhere else. Tokens are ES256 (asymmetric): identity signs with its private key and publishes the public half at `/.well-known/jwks.json`; content fetches and caches that key set (`createRemoteJWKSet`, refetched when an unknown `kid` appears, so keys can rotate). Before this, every service shared one HS256 secret, so any of them could mint an admin token. Passwords are hashed with scrypt (N=2^15, per-user salt, parameters stored with the hash). A login with an unknown email still runs one scrypt against a dummy hash and gets the same message as a wrong password, so neither the answer nor its timing reveals which emails exist. Five failures lock an account for 15 minutes; the gateway also caps logins at 10 a minute per address. Tokens last 2 hours and are kept in `sessionStorage`, so closing the tab signs you out; there are no refresh tokens. The trade-off: no long-lived credential in the browser, at the cost of signing in again after two hours. Unsaved edits survive that, because drafts autosave.

**14. The audit log is also the lock.** Every write to a topic (create, update, restore, delete, and a reseed that changes an edited topic) inserts a revision: the whole topic after the change, who made it, when, the note and the areas touched. The editor sends the revision it started from in `If-Match`. A stale one is refused with `412` and the response names who saved since. Two saves racing on the same base both try to insert revision n+1, and a unique `(topicId, rev)` index lets only one of them in; the other gets `409`. The revision is written before the topic, so there is never a change without a record. MongoDB here runs standalone, without multi-document transactions, which this ordering makes unnecessary. Restoring writes an old version as a new revision, so history is never rewritten. A topic that predates the log gets a revision 0 ("as seeded") on its first edit, so that first diff has a baseline.

**15. The admin has two back ends behind one interface.** `AdminApi` has a live implementation (the gateway) and a sandbox (`localStorage`). The sandbox applies the same rules with the same shared code (`Topic` schema, `diff`, `touched`), so the GitHub Pages build can demonstrate the whole editorial workflow, including conflicts and restore, with nothing to publish to. The admin is a lazily loaded chunk; readers never download it. Its view lives in the query string (`/admin/?view=edit&id=…`), so one prerendered, `noindex` page serves every view and each view survives a reload on Pages.

## Operating

- Every service exposes `/healthz` (process alive) and `/readyz` (dependencies ready: MongoDB connected, or the index built). Compose health checks gate start-up order. `/api/health` aggregates them for humans.
- Logs are structured JSON (pino) with the `x-request-id` the gateway assigns and the OpenTelemetry `trace_id`, so a log line leads straight to its trace in Jaeger.
- Every service serves Prometheus metrics on `/metrics`; the observability overlay scrapes them every 5 s and provisions a Grafana dashboard.
- `SIGTERM` stops accepting connections, drains, closes MongoDB and NATS, then exits. A 10 s watchdog forces the exit if draining hangs.
