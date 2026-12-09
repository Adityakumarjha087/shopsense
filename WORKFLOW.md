# How ShopSense works

ShopSense is a monorepo with three deployable services and a set of data stores:

| Directory | Service | Stack | Live deployment |
|---|---|---|---|
| `frontend/` | Storefront + admin UI | Next.js 15 (App Router), React 19, Tailwind CSS v4, NextAuth v4, Zustand | Vercel project `shopsense` → https://shopsense-blue.vercel.app |
| `backend/` | REST API | Node.js, Express 5, Prisma 6, zod, pino | Render web service `shopsense-api` (Docker, free plan) → https://shopsense-api-jqwh.onrender.com |
| `ml/` | Recommender / embeddings | Python 3.12, FastAPI, numpy/scipy, scikit-learn, MLflow | Local / Docker Compose only (not deployed in the free-tier demo) |
| `infra/` | Postgres init script (creates the test database) | SQL | — |

The live demo runs with PostgreSQL only: Redis, Meilisearch, MLflow and the ML service are optional, and the
backend falls back to an in-memory cache, Postgres search and SQL popularity recommendations when they are absent
(`/health` reports which ones are active).

## Request / data flow

```mermaid
flowchart LR
  B[Browser] -->|HTML / RSC| N[Next.js on Vercel]
  B -->|REST + Bearer JWT<br/>cart, search, assistant, events| A[Express API on Render]
  N -->|server fetch with ISR tags<br/>catalogue, product pages| A
  N -->|NextAuth credentials / Google<br/>login, refresh, OAuth exchange| A
  A -->|Prisma| PG[(PostgreSQL)]
  A -.optional.-> R[(Redis cache)]
  A -.optional.-> MS[(Meilisearch)]
  A -.optional, timeout + fallback.-> ML[FastAPI ML service]
  ML --> PG
  ML -.-> MF[(MLflow)]
  A -->|LLM_PROVIDER| LLM[fake / OpenAI / Anthropic / Gemini / Ollama]
  A <-->|PaymentIntents, signed webhooks<br/>or mock mode| S[Stripe]
  A -.->|POST /api/revalidate| N
```

1. **Pages**: server components call the API through `lib/server-api.ts` (`API_INTERNAL_URL`) with cache tags;
   product and category pages are ISR and the backend calls the frontend's `/api/revalidate` route when catalogue data changes.
2. **Auth**: `/login` posts to NextAuth (`lib/auth.ts`), which calls `POST /api/v1/auth/login` and keeps the
   backend's access + rotating refresh token in the NextAuth JWT. `middleware.ts` guards `/checkout`, `/orders`,
   `/wishlist` and `/admin` (ADMIN role only).
3. **Client calls**: interactive components call the API directly via `lib/api.ts` (`NEXT_PUBLIC_API_URL`) with the
   access token; the backend's CORS list (`CORS_ORIGINS`) must include the Vercel domain.
4. **Cart**: guests keep a cart in Zustand (`store/cart.ts`, persisted to localStorage); `CartSync` merges it into
   the server cart after login.
5. **Checkout**: the order service reserves stock with a conditional decrement inside a transaction, creates a
   payment (Stripe or mock), and the webhook handler drives the order state machine (`orders/state-machine.ts`).
6. **Recommendations / search**: the API asks the ML service (with a timeout) and falls back to database queries.
   Search parses natural-language constraints (`search/query-parser.ts`) and fuses keyword + semantic results (RRF).
7. **Assistant**: `assistant.service.ts` runs a tool-calling loop (`search_products`, `get_product_details`,
   `compare_products`, `check_stock`, `add_to_cart`) against the configured LLM provider; the default `fake`
   provider is deterministic and needs no key.

## Main components

**Frontend (`frontend/`)**
- `app/` — routes: home, `/c/[slug]`, `/p/[slug]`, `/search`, `/cart`, `/checkout`, `/orders`, `/wishlist`,
  `/login`, `/register`, `/admin/*`, API routes (`/api/auth`, `/api/health`, `/api/revalidate`) and a placeholder
  image route (`/img/p/...`).
- `components/layout` — header (search, theme toggle, cart, account menu), footer.
- `components/product`, `components/cart`, `components/assistant`, `components/admin` — feature UI.
- `components/ui` — small Radix/shadcn-style primitives.
- Theme: `next-themes` (class strategy, OS default, persisted in localStorage, no-flash script); colours are CSS
  variables in `app/globals.css` (black + emerald/cyan/violet dark theme, white + green light theme with
  CSS-only 3D cards and animated glow).

**Backend (`backend/src/`)**
- `app.ts` — middleware (Helmet, CORS, compression, rate limits, optional auth), `/health`, `/api/v1/*` routers,
  Swagger UI at `/api/docs`.
- `modules/` — `auth`, `catalog`, `search`, `cart` (+ wishlist), `orders` (+ webhooks, state machine),
  `payments`, `events`, `recommendations` (A/B experiments, ML client), `reviews` (AI summaries), `assistant`,
  `llm` providers, `admin` (analytics).
- `seed/` — synthetic catalogue, users, reviews, events and orders; `docker-entrypoint.sh` runs
  `prisma migrate deploy` and seeds an empty database on start.

**ML service (`ml/`)** — FastAPI app with ALS / item-kNN / popularity recommenders, embeddings for similar items
and semantic search, association rules, and a scheduled training job that logs to MLflow. Contract:
[`docs/ML_SERVICE_CONTRACT.md`](docs/ML_SERVICE_CONTRACT.md).

## Data model

Defined in `backend/prisma/schema.prisma` (migrations in `backend/prisma/migrations/`):

- `User` (role `CUSTOMER` / `ADMIN`), `RefreshToken`
- `Category`, `Product`, `ProductImage`, `ProductVariant` (size/colour, stock)
- `Review`, `ReviewSummary` (cached AI summary per review set)
- `Cart`, `CartItem`, `WishlistItem`
- `Order`, `OrderItem`, `OrderStatusEvent` (status timeline), `WebhookEvent` (idempotency)
- `Event` (view / wishlist / add-to-cart / purchase — training data), `Experiment`, `RecommendationEvent` (A/B impressions and clicks)

## External services

PostgreSQL (Neon in the live demo), optional Redis, Meilisearch, MLflow, Stripe (test mode; mock mode when no key),
LLM providers (OpenAI, Anthropic, Gemini, Ollama; `fake` by default), Google OAuth (optional).

## Local setup

```bash
cp .env.example .env
docker compose up -d --build        # everything, storefront on http://localhost:20600
# or only the data stores, then run services yourself (see README "Running services individually")
docker compose up -d postgres
```

## Tests

| Suite | Command | Needs |
|---|---|---|
| Backend lint / types / tests | `cd backend && npm run lint && npm run typecheck && npm test` | Postgres on `localhost:20610` with the `shopsense_test` database (`docker compose up -d postgres`) |
| Frontend lint / types / unit | `cd frontend && npm run lint && npm run typecheck && npm test` | nothing |
| Frontend build | `cd frontend && npm run build` | nothing |
| End-to-end | `cd frontend && npm run test:e2e` | the full running stack |
| ML | `cd ml && uv run ruff check . && uv run mypy src && uv run pytest` | Python 3.12 + `uv` |

CI (`.github/workflows/ci.yml`) runs all of these and a Docker Compose smoke test on every push.

## Deployment

- **Frontend → Vercel** (project `shopsense`). The project root directory must be `frontend/`; deploys are made
  from that directory (`vercel deploy --prod`). Production alias: `shopsense-blue.vercel.app`.
- **Backend → Render** (`shopsense-api`, Docker, root dir `backend/`, health check `/health`). Auto-deploys on
  pushes to `main` that touch `backend/`. The free instance sleeps when idle; the first request can take about a minute.
- **Database → Neon PostgreSQL**; migrations and the first-boot seed run from the backend entrypoint.

## Environment variables (names only)

- **Backend**: `NODE_ENV`, `PORT`, `LOG_LEVEL`, `DATABASE_URL`, `REDIS_URL`, `CORS_ORIGINS`, `JWT_ACCESS_SECRET`,
  `JWT_REFRESH_SECRET`, `JWT_ACCESS_TTL_SECONDS`, `JWT_REFRESH_TTL_SECONDS`, `INTERNAL_API_KEY`,
  `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`, `RATE_LIMIT_AUTH_MAX`, `RATE_LIMIT_ASSISTANT_MAX`, `ML_SERVICE_URL`,
  `ML_TIMEOUT_MS`, `MEILI_HOST`, `MEILI_MASTER_KEY`, `MEILI_INDEX`, `LLM_PROVIDER`, `LLM_MODEL`, `OPENAI_API_KEY`,
  `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OLLAMA_BASE_URL`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
  `FRONTEND_URL`, `FRONTEND_REVALIDATE_SECRET`, `CACHE_TTL_SECONDS`, `SEARCH_SYNC_ON_START`, `SEED_ON_START`
- **Frontend**: `NEXT_PUBLIC_API_URL`, `API_INTERNAL_URL`, `NEXTAUTH_URL`, `NEXTAUTH_SECRET`, `AUTH_TRUST_HOST`,
  `INTERNAL_API_KEY`, `REVALIDATE_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
  `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`
- **ML service**: see `ml/.env.example` (`DATABASE_URL`, `MLFLOW_TRACKING_URI`, `MODEL_DIR`, `TRAIN_CRON`, `EMBEDDER`, ALS settings)
