# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
bun run dev            # dev server (Astro, localhost:4321) with hot-reload
bun run build          # build static site to dist/
bun run preview        # preview built dist/ locally

bun run lint           # check formatting/linting (Biome)
bun run format         # auto-fix formatting (Biome)
bun run lint:actions   # validate .github/workflows/ (jactionlint, correctness profile as in CI)

bun run check          # Astro + TypeScript type checking
bun run check:content  # sync Astro content types

bun run test           # everything: build, check, unit, e2e (mobile-chrome)
bun run test:push      # pre-push gate: build, check, unit, e2e smoke (site.spec)
bun run test:fast      # lint + data validation, no build
bun run test:unit      # vitest run (all of test/*.test.ts)
bun run test:data      # content validation only
bun run test:e2e       # build + Playwright (mobile-chrome)
bun run test:e2e:all   # build + Playwright (mobile + desktop)

bun run generate       # regenerate logo PNG + favicons
bun run deploy         # build + wrangler deploy --env prod; needs PUBLIC_TURNSTILE_SITE_KEY (CI does this on main)
bun run compress:images  # compress public/images/uploads
```

Tests are **vitest** via `bun run <script>`; bare `bun test` invokes Bun's own
runner and won't run the suite.

Git hooks are lefthook, shared from voidflow's `lefthook/site.yml` (format,
actionlint, check, `test:unit:precommit` on commit; `test:push` on push).
This repo adds a pre-commit `compress-images` step for
`public/images/uploads/**` that re-stages the compressed files.

### Build performance

`bun run build` uses a custom build script (`scripts/build.mjs`) that skips
Astro's content sync step when the content store is already up-to-date. It
detects content changes automatically by comparing `src/content/` file mtimes
against a `.last-sync` timestamp - no gotchas, changes are picked up automatically.
The sync runs only when needed (first build, after content changes, or when
the cache is cleared).

## Architecture

Static site built with **Astro** + **React** + **Tailwind CSS v4**. Single layout at `src/layouts/Layout.astro`.

Hosting is mid-migration ([#109](https://github.com/SynthOmaha/synthomaha/issues/109)):
`synthomaha.net` is still built and served by Netlify's git integration
(`netlify.toml`), while `synthnight.com` is served by a static-assets
Cloudflare Worker (`wrangler.jsonc`, `env.prod`) deployed from CI. Both serve
the same `dist/`, so keep the site static: no Netlify Functions or Edge
Functions. The email signup is the one dynamic piece, and it differs per build:
Netlify Forms on Netlify, the Worker in `src/worker.ts` on Cloudflare.

### Pages

- `/` - home: about section, events calendar, musician profiles, email signup
- `/events/<id>/` - shareable permalink for one event, with link-preview (Open Graph) tags; event cards link here and their Share button shares it
- `/events/<id>.ics` - single-event calendar file
- `/events.ics` - iCal feed for calendar subscriptions
- `/contact/` - contact form (Cloudflare build only; the Netlify build links to synthnight.com/contact/)

### Content model

Content lives in `src/content/` as YAML:

- `events/` - event entries with date, title, venue, performers, etc.
- `musicians/` - musician profiles with name, bio, social links, profile image

Zod schemas live in `src/content.config.ts`.

### Components

- `src/layouts/Layout.astro` - main layout (HTML shell, Header, Footer)
- `src/components/Header.astro` - site navigation
- `src/components/Footer.astro` - site footer
- `src/components/EventCalendar.astro` - upcoming events display
- `src/components/EventSubscribe.astro` - calendar/email subscribe
- `src/components/MusicianProfiles.astro` - musician grid
- `src/components/MusicianCard.astro` - individual musician card
- `src/components/EmailSignupForm.tsx` - React email signup (Netlify Forms on Netlify, Worker plus Turnstile on Cloudflare)
- `src/components/ContactForm.tsx` - React contact form (Worker plus Turnstile)
- `src/components/turnstile.tsx` - shared lazy Turnstile hook and widget slot for both forms

### Forms

The email signup posts to Netlify Forms on the Netlify build. When `PUBLIC_TURNSTILE_SITE_KEY` is set at build time (the Cloudflare build), it renders a Turnstile widget and posts to the Worker endpoint `/api/signup` instead (`src/worker.ts`). The hidden static form in `index.astro` supports Netlify build-time detection.

The contact form posts to `/api/contact` (`src/lib/contact.ts`): rate limited
per IP by the `CONTACT_RATE_LIMIT` binding, Turnstile-verified, then mailed to
each address in the comma-separated `CONTACT_TO` (falling back to `SIGNUP_TO`)
through the `CONTACT_EMAIL` binding.
It is not wired to Netlify Forms; without `PUBLIC_TURNSTILE_SITE_KEY` the page
links to synthnight.com/contact/ instead.

### Headers

`public/_headers` is read by both Netlify and Cloudflare static assets (same
syntax).

### Tests

- `test/*.test.ts` - unit tests (vitest); `build.test.ts` needs a built `dist/`
- `test/e2e/` - Playwright e2e tests

### CI

`.github/workflows/ci.yml` is the only workflow: on PRs and pushes to `main`
it calls voidflow's shared `site-ci.yml` (`single-environment: true`). Draft
PRs are skipped. On pushes to `main` a `deploy` job then builds and runs
voidflow's `cloudflare-deploy` action (`wrangler deploy --env prod`), using the
`CLOUDFLARE_API_TOKEN` secret and `CLOUDFLARE_ACCOUNT_ID` variable. The Bun
version comes from `.bun-version`.

**Step actions are locked by `.github/workflows/actions.lock`**
(`gh actions-lock`), so step-level `uses:` name a full version tag
(`@v7.0.1`), not a SHA. Rerun `gh actions-lock` after changing any `uses:`
and commit the lockfile with it. The lockfile does not cover reusable
workflows called at `jobs.<id>.uses` (voidflow's `site-ci.yml` and
`voidflow-drift.yml`), so those stay pinned to a full commit SHA with the
version as a trailing comment. `deps-review.lock.yml` is generated by
`gh aw compile`, which always emits SHA pins (a pre-push hook recompiles it
in strict mode and blocks the push if it differs), so leave it as compiled
and lock it with `gh aw compile --actions-lock` (or
`gh actions-lock --no-narrow`, which keeps its SHAs). Run
`bun run lint:actions` after editing any workflow.
