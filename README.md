# synthomaha.net

synth night in Omaha

<a href="https://github.com/taraxvoid/voidflow">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/CI-voidflow-8b8fd9?labelColor=2b2d3a&style=flat">
    <img alt="CI: voidflow" src="https://img.shields.io/badge/CI-voidflow-5a5fb8?labelColor=3a3d4d&style=flat">
  </picture>
</a>

## Dependencies

- A working \*nix shell
- [Bun](https://bun.sh/) as drop-in Node interpreter replacement, package manager and test runner
- (optional) [mise](https://mise.jdx.dev/) for node ver wrangling (see `mise.toml`)
- (optional) [Wrangler](https://developers.cloudflare.com/workers/wrangler/) (a devDependency, `bunx wrangler`) for managing the deployment

## Stack

- [Astro](https://astro.build/) - static site generator
- [Decap CMS](https://decapcms.org/) - content management
- [Biome](https://biomejs.dev/) - lint

## One-time Setup

Get deps

> bun install

## Build and preview locally

- `bun run dev` - Start local dev server
- `bun run build && bun run preview` - Preview the production build

PRs against `main` from this repo get a Cloudflare preview deploy (the link is
in a comment on the PR).

## Deploy to Production

The site is a static build served by a Cloudflare Worker at `synthomaha.net`.
Merges to `main` deploy it: CI's `deploy` job runs `wrangler deploy --env prod`
after validation passes. To deploy manually,
`PUBLIC_TURNSTILE_SITE_KEY=<site key> bun run deploy` (it builds first and
refuses to run without the key). `bunx wrangler rollback --env prod` to roll
back.

### Forms

The Worker (`src/worker.ts`) handles `POST /api/signup` and `/api/contact`: it
verifies a Turnstile token, then emails the submission through Cloudflare Email
Service (a `send_email` binding). Nothing is stored.

One-time setup:

- Create a Turnstile widget whose hostnames include `synthomaha.net` and
  `synthnight.com`. `TURNSTILE_HOSTNAMES` in `wrangler.jsonc` must list the same
  hostnames, since the Worker rejects tokens issued for any other.
- Set the repo variable `TURNSTILE_SITE_KEY` (public). The deploy job passes it
  to the build as `PUBLIC_TURNSTILE_SITE_KEY`. Without it the build uses
  Turnstile's test key.
- Enable Email Routing on `synthomaha.net` (`SIGNUP_FROM` and `CONTACT_FROM` in
  `wrangler.jsonc` must be on a routing domain) and add each receiving inbox as
  a verified destination address. Email Service sends to verified destinations
  for free on any plan, so no sending domain onboarding or paid plan is needed.
- Set the Worker secrets: `bunx wrangler secret put TURNSTILE_SECRET --env prod`
  and `bunx wrangler secret put SIGNUP_TO --env prod` (the verified inbox).
  `CONTACT_TO` is optional. The sender is set as `replyTo`, so replying to one
  of these emails writes to them.

## License

Source code is licensed under the [MIT License](LICENSE). Content (images,
photos, logos, event and musician text under `public/` and `src/content/`) is
not covered by it and is not available for reuse. My content (site copy,
logo, favicons) is excluded and all rights reserved. See [NOTICE](NOTICE).
