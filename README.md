# Niche Scouter

An AI-powered niche discovery app: give it a broad industry, and it uses
live web search (via Claude) to find underserved sub-niches — with
evidence attached. Locked preview cards convert into full evidence-linked
reports after signup (2 free) or a credit purchase.

Implemented from the `design/` handoff bundle (a Claude Design export) —
see `design/HANDOFF.md` and `design/chats/chat1.md` for the original brief
and design decisions.

## Stack

- **Next.js 16** (App Router, TypeScript)
- **Prisma + Postgres** for persistence (users, credits, unlocks, cached
  market/niche data)
- **Auth.js (NextAuth v5)** with a Credentials provider — real bcrypt-hashed
  passwords, JWT sessions. The single signup/sign-in form auto-provisions
  unknown emails (2 free credits) and verifies known ones.
- **Stripe Checkout** for credit-pack purchases, with a webhook as the
  source of truth and a synchronous confirm route for the redirect-back UX
- **Anthropic API** (Claude + the hosted `web_search` tool) generates the
  niches for any topic live, grounded in real search results

## Getting started

You need a Postgres instance. Locally:

```bash
createdb nichescouter
createdb nichescouter_test     # separate DB for the test suite
```

Then:

```bash
npm install                # also runs `prisma generate`
cp .env.example .env       # fill in what you have; see below
npm run db:migrate         # applies the schema
npm run dev
```

Open http://localhost:3000.

## Tests

```bash
npm test          # vitest
npm run check     # tsc + eslint + vitest
```

Tests run against a **real Postgres database**, rebuilt from the actual
migrations on every run. That is deliberate on two counts:

- Mocking Prisma would defeat the point — the bugs these guard against are
  database-level races, which a mock cannot reproduce. They include a
  regression test for a shipped bug where concurrent unlock requests each
  passed the same stale `credits > 0` read and drove a balance negative.
- It must be the *same engine* as production. Concurrency semantics differ
  between engines, so testing the race on SQLite while deploying on
  Postgres proves very little.

The harness drops and recreates the schema, so it refuses any
`TEST_DATABASE_URL` whose database name doesn't contain `test` — a
mistyped URL fails loudly instead of quietly wiping real data.

The Stripe webhook tests sign payloads with Stripe's own signature
algorithm, so signature verification is genuinely exercised without a
Stripe account or network access — including that a **forged payload
cannot mint credits** and that a redelivered event cannot double-grant.

## Environment variables

All of these have safe fallbacks except `AUTH_SECRET` — the app works and
is fully explorable with **zero** keys configured, using bundled example
data. See `.env.example` for the full list.

| Variable | Required? | What happens without it |
|---|---|---|
| `DATABASE_URL` | Yes | Postgres connection string. On serverless, point at a **pooler** — a connection per invocation exhausts Postgres |
| `DIRECT_URL` | Yes | Unpooled connection for migrations, which need a real session |
| `TEST_DATABASE_URL` | For tests | Throwaway DB, dropped and rebuilt per run; name must contain `test` |
| `AUTH_SECRET` | Yes | Set any random 32+ char string (`openssl rand -base64 32`) |
| `ANTHROPIC_API_KEY` | No | Live search only works for the 4 example topics on the homepage (bundled data); any other topic returns a clear "set ANTHROPIC_API_KEY" error instead of fabricating data |
| `ANTHROPIC_MODEL` | No | Defaults to `claude-sonnet-5`; override if that id ages out |
| `STRIPE_SECRET_KEY` | No | The paywall modal shows "Payments aren't configured yet" instead of starting checkout |
| `STRIPE_WEBHOOK_SECRET` | No | Needed for the webhook to grant credits reliably; the synchronous confirm route (`/api/checkout/confirm`) still grants credits on the user's redirect back from Stripe, so checkout works without it in dev — just less resilient to a dropped connection |
| `NEXT_PUBLIC_APP_URL` | No | Defaults to the request's own host; set explicitly in production |
| `TRUSTED_PROXY_HEADER` | No | Single-value client IP header set by your edge proxy (e.g. `cf-connecting-ip`, `x-vercel-forwarded-for`). Takes precedence over `TRUSTED_PROXY_HOPS` |
| `TRUSTED_PROXY_HOPS` | No | Number of trusted reverse proxies appending to `x-forwarded-for` (defaults to `0`). When `0` and `TRUSTED_PROXY_HEADER` is unset, forwarded headers are ignored |

### Wiring up Stripe locally

```bash
stripe listen --forward-to localhost:3000/api/stripe/webhook
# copy the printed whsec_... into STRIPE_WEBHOOK_SECRET
```

Use Stripe's test card `4242 4242 4242 4242`, any future expiry/CVC.

### Wiring up live AI search

Get a key at https://console.anthropic.com/settings/keys, set
`ANTHROPIC_API_KEY`. Any topic typed into the search box will then be
researched live via web search and cached in the database (subsequent
searches for the same topic are instant, reading from the cache).

Validate the pipeline and measure what it actually costs:

```bash
npm run validate:ai                      # three default topics
npm run validate:ai "vintage synthesizers"   # or your own
```

### Measured economics

From live runs across five topics (`claude-opus-5`, 10 web searches each):

| | Measured |
|---|---|
| Cost per market (4 niches) | **$0.48 – $1.03**, ~$0.76 typical |
| Cost per sellable report | **~$0.19** |
| Wall-clock per market | **210 – 260s** |
| Margin at $2.50/report (12-pack) | **~92%** |

Two things follow from this, and both are already handled in code:

- **A market costs money before anyone pays for it.** Searching is free by
  design, so an abandoned search is a real ~$0.76 loss. This is why new
  market generation is rate limited while cached reads are not — see
  *Abuse and rate limiting*.
- **Runs take minutes, not seconds.** Server timeout, stale-pending
  recovery, and the client poll ceiling are all sized above the observed
  ceiling; a measured 232s run once came within 8 seconds of a 240s client
  timeout, so these are deliberately generous.

Switching `ANTHROPIC_MODEL` to `claude-sonnet-5` roughly halves the token
cost. That's a quality-vs-cost call worth making with your own eyes on the
output — re-run `validate:ai` after switching and compare the sample
reports it prints.

## How the paywall actually works

Every gate is enforced server-side, not just hidden in the UI:

- `/api/search/status` only ever returns teaser fields (name, one-liner,
  demand, revenue) for locked niches — the full report JSON never reaches
  the client until ownership is verified.
- `/report/[marketId]/[rank]` is the single point of truth for unlocking:
  on load it checks for an existing `Unlock` row, then atomically spends a
  credit and creates one if the user has credits, or redirects back to the
  results page with the paywall open if they don't. Direct/bookmarked
  links can't bypass this.
- Credit grants from Stripe are idempotent, keyed on the checkout session
  id, so the webhook and the redirect-back confirmation route can't
  double-grant if both fire.
- Spending a credit is a single conditional `UPDATE ... WHERE credits > 0`,
  so the database decides who gets the last credit. It deliberately isn't
  wrapped in one long interactive transaction: SQLite takes a global write
  lock, and concurrent long transactions deadlock and surface as 500s.

## Abuse and rate limiting

Generating a new market is a billable AI call with live web search, so
that path is metered while everything else stays free:

- **New scouts** are limited per account (or per IP when signed out).
  Re-opening a topic that has already been scouted is a plain database
  read — unmetered, matching the "searching is always free" pricing.
- **Sign-in attempts** are throttled per IP to slow credential stuffing.
- **Checkout session creation** (`POST /api/checkout`) is throttled per authenticated user (20 requests/hour) and returns HTTP 429 with `Retry-After`.
- **Trusted proxy IP resolution**: `clientKey` ignores `x-forwarded-for` and `x-real-ip` by default (`TRUSTED_PROXY_HOPS=0`) so spoofed headers cannot bypass IP limits. Behind a reverse proxy or CDN, set either `TRUSTED_PROXY_HEADER` (e.g. `cf-connecting-ip` or `x-vercel-forwarded-for`) or `TRUSTED_PROXY_HOPS` to match your proxy count.
- Query strings are normalized (case, whitespace, length) before being
  used as the market cache key, so trivial variants can't be used to force
  duplicate paid generations of a market that already exists.

`src/lib/rate-limit.ts` keeps counters **in process memory**. That
correctly protects a single instance. If you scale horizontally or deploy
to a platform that spins up many isolates, each keeps its own counter and
the effective limit multiplies — move that module to Redis/Upstash at that
point; the call sites don't change.

### Known limitation

Sign-up and sign-in share one form, so submitting a wrong password for an
existing address reveals that the address is registered (a new address
would instead create an account). That's inherent to the frictionless
one-step flow in the original design; closing it means adding a separate
sign-up step or an email-verification round trip.

## Project structure

```
src/app/                landing, results, report, dashboard pages + API routes
src/components/         header, modals, report view
src/lib/                db client, auth config, credits, Stripe, AI generation
prisma/schema.prisma    User / Market / Niche / Unlock / CreditTxn
design/                 the original Claude Design handoff bundle (reference only)
```
