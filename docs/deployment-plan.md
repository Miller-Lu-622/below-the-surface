# Deployment plan (not started)

Researched 2026-12-16. Prices come mostly from third-party pricing pages that disagree in places;
check the provider's own pricing page before signing up.

## What has to run

- 4 Node services (gateway, content, search, progress), each ~70–100 MB RAM
- NATS (tiny) and MongoDB (data set is a few MB)
- Optional: Jaeger, Prometheus, Grafana (the observability overlay, ~400 MB more)
- The web app stays on GitHub Pages (prerendered); it would gain live progress sync, "most uncovered"
  and live health from the API, and keep working from the snapshot if the API is down.

## Options compared

| Option | Monthly (estimate) | Fit |
|---|---|---|
| **Hetzner Cloud CX23** (2 vCPU, 4 GB) | ~€5.5–6 incl. IPv4 (two price rises in 2026) | Runs the existing Docker Compose stack and the observability overlay unchanged. We maintain the server. EU, US and Singapore locations; price differs by location. |
| **Railway** Hobby | $5 incl. $5 usage; ~$5–10 for this stack | Deploys from GitHub, private networking, no server to maintain. Usage-billed RAM/CPU. MongoDB on Atlas M0. |
| **Fly.io** | ~$11 (5 × $2.19 smallest machine) | Free plan (from 2026-11-23) caps at 3 machines; this stack needs 5. |
| **Render** | ~$28 to stay up | Free tier is public web services only, sleeps after 15 min (~1 min wake); private services $7 each. |
| **Google Cloud Run** | large free tier | Scale-to-zero instances miss NATS events; needs redesign. |
| **Oracle Always Free** | $0 | Halved to 2 OCPU / 12 GB in June 2026; sign-ups often rejected, capacity often unavailable. |
| **Koyeb** | $29+ | Pro plan required for new sign-ups since Feb 2026. |

Free add-ons: **MongoDB Atlas M0** (512 MB, pauses when inactive for long), **Synadia Cloud** personal
plan for hosted NATS (10 connections).

## Recommendation

1. **Hetzner CX23** (recommended): one VM, the same `docker compose` plus the observability overlay.
   To prepare: cloud-init (Docker, unattended upgrades, firewall 22/80/443 only), Caddy for automatic
   HTTPS (sslip.io hostname until there is a domain), a GitHub Actions deploy over SSH, Grafana behind
   auth, `CORS_ORIGINS` set to the Pages origin, Pages built with `VITE_API_URL` and a static fallback.
2. **Railway** if no server maintenance is wanted.

## What only the owner can do

Create the provider account (card, verification), create the server or connect the repo, and add
the SSH key / deploy token to GitHub Secrets. Passwords, card details and codes stay with the owner.
