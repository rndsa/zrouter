<div align="center">

# ZRouter

**One AI gateway for you — and the people you share it with.**

Connect Claude Code, Codex, Cursor, Cline, Copilot and other AI tools to 40+ providers through a single OpenAI/Anthropic-compatible endpoint, then share access with one pool key, a token quota, and per-key limits you control.

![Version](https://img.shields.io/badge/version-1.0.0-red)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)

<img src="./docs/screenshot.png" alt="ZRouter dashboard — API Berbagi (key sharing) with pool quota" width="900"/>

<sub>API Berbagi: one shared pool key, editable token quota, recipient tracking. Example data.</sub>

**English · [Bahasa Indonesia](./i18n/README.id-ID.md)**

</div>

> ZRouter is built on the MIT-licensed [9Router](https://github.com/decolua/9router) by decolua (started from v0.5.128, merged with upstream v0.5.131), with a sharing, governance, and selling layer added on top. See [ZRouter vs 9Router](#-zrouter-vs-9router) below.

---

## ✨ What ZRouter adds

### 🔗 API key sharing (API Berbagi)
- **Share links** — hand a link to a recipient; they get a key, a model list with live test buttons, and setup instructions on one page.
- **One shared pool key** — every recipient of a link uses the *same* key, so there is exactly one balance to manage.
- **Pool token quota** — set an editable max-token budget per pool (empty = unlimited), watch used/remaining live, reset usage anytime. Exhausted pools return a clear `429`.
- **Recipient tracking** — who claimed a link, from which IP, when they were last active (active = used the key in the last 24 hours).
- **Share domain, two ways** — recipient links can live on the router domain itself, or on a separate share domain where the dashboard returns `404` and only `/share` + `/v1` are reachable.

### 🛡️ Per-key governance
- **Limits per key** — hourly, daily, RPM, concurrency, and expiry, enforced at admission.
- **Private keys** — mark a key private and it can never be shared: no share button, link creation is blocked, existing links stop working until you unmark it.
- **Model allowlists** — restrict a key (or a whole share pool) to exactly the models you choose.

### 💬 System Prompt control
- **Layered injection** — global, per-model, and per-key system prompts merge in a defined order (client → global → per-model → per-key).
- **Aliases** — publish a model under an alias name that carries its own prompt rule; the plain model name stays clean, and `/v1/models` only shows the alias to entitled keys.

### 🛒 Manual Market
- **Owner-only selling desk** — define packages (models, quota, limits, prompt), issue buyer keys manually, pause/revoke, and see a sales summary. No public storefront, no payment gateway: you sell however you already sell, ZRouter just manages the keys.

### 📊 Honest numbers
- **Real context lengths** — every model's displayed context window is an authoritative figure, never a generic guess; where a provider publishes none, ZRouter shows none instead of inventing one.
- **Usage estimation for silent providers** — providers that report `0/0` usage still get recorded (estimated from request + full response, including tool-call arguments and reasoning), so logs, share-page tests, and pool quotas keep working. Real provider usage always wins.
- **Asia/Jakarta usage time** — day boundaries, daily rollups, chart labels, and logs follow WIB, not the server's UTC clock.

### 🧩 Providers & routing
- **40+ providers inherited from upstream** — OAuth subscriptions, free tiers, and API-key providers, with RTK token saving and auto-fallback combos.
- **SubQ and Nous built in** — SubQ Savant with its real 4,000,000-token context, and the Nous catalog as a first-class provider.
- **Combos** — ordered fallback chains; each member keeps its own real context length.

### 🎨 Interface
- **Glassmorphism dashboard** over an anime background, dark theme locked, medium shadows.
- **Accent follows you** — pick an accent color and the logo, background tint, and highlights follow it live.
- **Full Indonesian UI** (i18n retained for other languages), short plain labels.
- **Rebranded CLI** — ZRouter naming everywhere, while old 9Router configs are still readable.

<img src="./docs/screenshot-usage.png" alt="ZRouter usage analytics" width="900"/>

<sub>Pemakaian (Usage): requests, tokens, topology, and recent activity. Example data.</sub>

---

## ⚖️ ZRouter vs 9Router

ZRouter started from **9Router v0.5.128** (later merged with upstream **v0.5.131**) and keeps its MIT-licensed foundation: RTK token saver, auto-fallback combos, format translation, quota tracking, and the 40+ provider catalog all come from upstream. What ZRouter adds on top is a sharing and management layer upstream does not have:

| Feature | 9Router v0.5.131 | ZRouter 1.0.0 |
|---|---|---|
| Core routing, RTK, combos, providers | ✅ | ✅ inherited from upstream |
| API key sharing (handoff links) | ❌ | ✅ share links with recipient tracking |
| Shared pool key + pool token quota | ❌ | ✅ one key for all recipients, editable max tokens, reset |
| Per-key limits (hourly/daily/RPM/concurrency/expiry) | ❌ | ✅ enforced at admission |
| Private keys that cannot be shared | ❌ | ✅ no share button, link creation blocked |
| System prompt injection (global / per-model / per-key + aliases) | ❌ | ✅ layered merge order, alias-only rules |
| Manual Market (owner-only packages & buyer keys) | ❌ | ✅ packages, quota, pause/revoke, sales summary |
| Share domain (router domain or separate domain) | ❌ | ✅ two explicit modes, dashboard hidden on share host |
| SubQ & Nous providers built in | ❌ | ✅ Savant 4M ctx, Nous catalog |
| Real context length per model | ⚠️ generic estimates | ✅ authoritative figures, no invented numbers |
| Usage for providers reporting 0/0 | ❌ requests lost | ✅ estimated incl. tool-call arguments, quota still drains |
| Usage timezone | server local time | ✅ Asia/Jakarta day boundaries, rollups, logs |
| UI | upstream theme | glassmorphism, anime background, accent-following logo/background, dark locked |
| Language | English-first | full Indonesian UI (i18n retained) |
| Branding / CLI | 9Router | ZRouter everywhere, incl. CLI; old configs still readable |
| Google OAuth credentials | embedded in source | read from environment variables |

In short: 9Router is the router; ZRouter is that router plus key sharing with pool quotas, per-key governance, prompt control, and a manual selling desk — built for running one gateway for yourself and the people you share it with.

---

## 🚀 Quick start

Requires **Node.js ≥ 20.18.1**.

```bash
git clone https://github.com/rndsa/zrouter.git
cd zrouter
npm install
npm run build
npm start
```

Then open the dashboard (default port **20127** for `npm start`; Docker uses **20128**), set your admin password on first run, add a provider, and point your AI tool at:

```
http://localhost:20127/v1
```

with an API key you create in the dashboard.

### Docker

```bash
docker compose up -d
```

The compose file maps port `20128` and persists data in a volume. See [DOCKER.md](./DOCKER.md).

### Environment

Copy `.env.example` and adjust. The ones that matter most:

| Variable | Purpose |
|---|---|
| `DATA_DIR` | Where the SQLite database and runtime data live (default `~/.zrouter`) |
| `PORT` | Listen port |
| `INITIAL_PASSWORD` | First admin password (otherwise set it in the dashboard on first run) |
| `JWT_SECRET` / `API_KEY_SECRET` | Session and API-key signing secrets — set your own in production |
| `OBSERVABILITY_ENABLED` | Request-detail logging; set `false` to never store prompt contents |
| `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` | Optional — enables Gemini / Gemini CLI OAuth login |
| `ANTIGRAVITY_OAUTH_CLIENT_ID` / `ANTIGRAVITY_OAUTH_CLIENT_SECRET` | Optional — enables Antigravity OAuth login |

> **OAuth credentials come from the environment.** Unlike upstream, ZRouter ships no embedded Google OAuth client ID/secret. Without the variables above, the Gemini and Antigravity OAuth providers simply report "not configured" instead of crashing; every other provider works as usual.

---

## 🔄 How it works

```
┌─────────────┐      ┌──────────────────────────────┐      ┌──────────────┐
│  AI tools   │ ───▶ │            ZRouter           │ ───▶ │  Providers   │
│ Claude Code │      │  routing · RTK · combos      │      │ 40+ upstream │
│ Codex, ...  │ ◀─── │  sharing · quotas · prompts  │ ◀─── │  + SubQ/Nous │
└─────────────┘      └──────────────────────────────┘      └──────────────┘
                              ▲
                     recipients claim a
                     share link → one pool key
```

1. Add providers and build combos in the dashboard.
2. Create API keys for yourself — mark the personal ones **private**.
3. For other people, create a share link with a model allowlist and a pool token quota; they claim it and get the shared pool key.
4. Watch usage, quota, and recipients in **Pemakaian** and **API Berbagi**.

---

## 📄 License

MIT — see [LICENSE](./LICENSE). ZRouter is based on [9Router](https://github.com/decolua/9router) by decolua and contributors; upstream copyright notices are retained.
