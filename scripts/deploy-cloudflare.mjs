// Manual Cloudflare deploy: build with the Turnstile site key, then
// `wrangler deploy --env prod`. Without the key the build ships Turnstile's
// test key, which the Worker rejects.
// CI deploys through voidflow's cloudflare-deploy action instead.
import { spawnSync } from 'node:child_process'

if (!process.env.PUBLIC_TURNSTILE_SITE_KEY) {
    console.error(
        'PUBLIC_TURNSTILE_SITE_KEY is not set; refusing to build forms that cannot work in production.',
    )
    process.exit(1)
}

for (const [cmd, ...args] of [
    ['bun', 'run', 'build'],
    ['bunx', 'wrangler', 'deploy', '--env', 'prod', ...process.argv.slice(2)],
]) {
    const { status } = spawnSync(cmd, args, { stdio: 'inherit' })
    if (status !== 0) process.exit(status ?? 1)
}
