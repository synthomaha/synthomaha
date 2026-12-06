// voidflow settings for this repo; `kind` picks the defaults: https://github.com/taraxvoid/voidflow/blob/main/docs/config.md

import type { VoidflowConfig } from '@taraxvoid/voidflow/config'

export default {
    kind: 'site',
    // Only main may deploy to prod; the preview environment stays open to PR
    // branches, which is why its token is scoped to the preview Worker.
    // Public repo in an organization, so GitHub offers a merge queue; ci.yml
    // runs on merge_group so the required check reports on the queue branch.
    rulesets: { environments: { prod: ['main'] }, mergeQueue: true },
    cloudflare: {
        account: '305f9a617cbd47585f6c122f9ca166d0',
        adminTokenEnv: 'CF_TOKEN_ADMIN',
        envs: [
            // The prod Worker and synthnight.com from wrangler.jsonc env.prod.
            { env: 'prod' },
            // env.preview's Worker (synthomaha-preview), no zones.
            // `worker` is explicit because voidflow reads wrangler.jsonc from
            // the repo's default branch, which has no env.preview until merge.
            { env: 'preview', worker: 'synthomaha-preview', zones: [] },
        ],
    },
} satisfies VoidflowConfig
