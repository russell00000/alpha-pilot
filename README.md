# Alpha Pilot — Vantage Portfolio Solutions

Search a stock, see what it's worth. The app estimates a fair value for a
company from its own reported results, puts that next to today's price, and
explains the gap in plain English — peer comparables and exit multiples,
cross-checked against a discounted cash flow.

Not investment advice. Figures come from SEC filings and market-data
providers; prices may be delayed.

## Stack

React 18 + TypeScript on Vite, Tailwind and shadcn/ui, TanStack Query,
React Router. The backend is Supabase — Postgres with row-level security on
every table, plus Deno edge functions for market data, valuation and the
assistant.

## Running it locally

The repository is **bun**-based: `bun.lockb` is the real lockfile and CI
installs with bun. `npm install` will work but resolves a different tree
from the one that is tested, so prefer bun.

```sh
bun install
bun run dev
```

The dev server prints its own URL.

## Checks

These are the four things CI runs on every pull request, so running them
before you push is the whole of it:

```sh
bunx tsc --noEmit -p tsconfig.app.json   # typecheck
bun test supabase/functions              # 303 tests across 23 files
bun run build                            # production build
bun run lint                             # reports; not yet a gate
```

The edge-function suites are `bun:test`, not Deno, despite living under
`supabase/`. They are pure unit tests — no network, no environment — and
cover the valuation engine, beta regression, peer quality, DCF math,
consensus and the AI validator. They run in about a quarter of a second.

`bun run lint` currently reports a backlog of pre-existing problems, mostly
`@typescript-eslint/no-explicit-any`. CI reports it without failing on it;
that becomes a gate once the backlog is cleared.

## Environment

Two different things are often called "env vars" here, and the distinction
matters:

**Client, and public by design.** These live in `.env` and Vite inlines them
into the browser bundle, so they are visible to anyone who loads the site.
That is fine: the publishable key is meant to be public, and every table has
row-level security.

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PROJECT_ID`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

**Server, and genuinely secret.** These are read by edge functions through
`Deno.env` and are set as Supabase function secrets. **Never put these in
`.env`** — that file is committed, so anything added to it is published.

- `SUPABASE_SERVICE_ROLE_KEY` — bypasses row-level security entirely
- `FINNHUB_API_KEY`
- `LOVABLE_API_KEY`

```sh
supabase secrets set FINNHUB_API_KEY=...
```

`.gitignore` covers `.env.local` and `.env.*.local`, so use one of those for
anything you do not want committed.

## Layout

```
src/
  pages/           one file per route
  components/      relay/ is the design kit; ui/ is shadcn
  hooks/           data loading and shared state
  integrations/    Supabase client and generated types
supabase/
  functions/       Deno edge functions, with their bun:test suites
  migrations/      schema, with RLS policies
```

## Built with Lovable

This project syncs with the [Lovable editor](https://lovable.dev/projects/e355cfd4-692c-4805-883f-f074484bb0e4).
Changes made there commit straight to this repository, and pushes to `main`
sync back.
