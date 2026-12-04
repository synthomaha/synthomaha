import { describe, expect, it, vi } from 'vitest'
import {
    handleSignup,
    MAX_SIGNUP_BODY_BYTES,
    type SendEmailBinding,
    SIGNUP_HONEYPOT_FIELD,
    type SignupEnv,
} from '../src/lib/signup'
import worker from '../src/worker'

/** send_email binding stub; rejects with `failCode` when given one. */
function stubEmail(failCode?: string) {
    return {
        send: vi.fn(
            async (_message: Parameters<SendEmailBinding['send']>[0]) => {
                if (failCode)
                    throw Object.assign(new Error('send failed'), {
                        code: failCode,
                    })
                return { messageId: 'msg-1' }
            },
        ),
    }
}

const env: SignupEnv = {
    SIGNUP_EMAIL: stubEmail(),
    SIGNUP_FROM: 'signup@synthnight.com',
    SIGNUP_TO: 'owner@example.com',
    TURNSTILE_SECRET: 'secret',
    TURNSTILE_HOSTNAMES: 'synthnight.com',
}

function signupRequest(fields: Record<string, string>, method = 'POST') {
    const body = new URLSearchParams(fields)
    return new Request('https://synthnight.com/api/signup', {
        method,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: method === 'GET' ? undefined : body,
    })
}

type Verdict = { success: boolean; action?: string; hostname?: string }
const good: Verdict = {
    success: true,
    action: 'signup',
    hostname: 'synthnight.com',
}

/** fetch stub: Siteverify answers `verdict`; nothing else may be fetched. */
function stubFetch(verdict: Verdict = good) {
    return vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input))
        if (url.hostname === 'challenges.cloudflare.com')
            return Response.json(verdict)
        throw new Error(`unexpected fetch ${url}`)
    }) as unknown as typeof fetch & ReturnType<typeof vi.fn>
}

const valid = { email: 'fan@example.com', 'cf-turnstile-response': 'tok' }

describe('handleSignup', () => {
    it('rejects non-POST', async () => {
        const res = await handleSignup(
            signupRequest({}, 'GET'),
            env,
            stubFetch(),
        )
        expect(res.status).toBe(405)
    })

    it('pretends success and sends nothing when the honeypot is filled', async () => {
        const f = stubFetch()
        const res = await handleSignup(
            signupRequest({ ...valid, [SIGNUP_HONEYPOT_FIELD]: 'bot inc' }),
            env,
            f,
        )
        expect(res.status).toBe(200)
        expect(f).not.toHaveBeenCalled()
    })

    it('returns 413 for a body over the limit, before calling anything', async () => {
        const f = stubFetch()
        const big = signupRequest({
            ...valid,
            pad: 'x'.repeat(MAX_SIGNUP_BODY_BYTES),
        })
        const res = await handleSignup(big, env, f)
        expect(res.status).toBe(413)
        expect(f).not.toHaveBeenCalled()
    })

    it('returns 413 for an oversized streamed body with no Content-Length', async () => {
        const f = stubFetch()
        const chunk = new TextEncoder().encode('x'.repeat(1024))
        let sent = 0
        const stream = new ReadableStream<Uint8Array>({
            pull(controller) {
                if (sent++ > MAX_SIGNUP_BODY_BYTES / 1024) controller.close()
                else controller.enqueue(chunk)
            },
        })
        const req = new Request('https://synthnight.com/api/signup', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: stream,
            // @ts-expect-error: duplex is required for streamed bodies in Node
            duplex: 'half',
        })
        expect(req.headers.get('Content-Length')).toBeNull()
        const res = await handleSignup(req, env, f)
        expect(res.status).toBe(413)
        expect(f).not.toHaveBeenCalled()
    })

    it('fails closed when Siteverify answers with non-object JSON', async () => {
        const f = vi.fn(async (input: RequestInfo | URL) => {
            const url = new URL(String(input))
            if (url.hostname === 'challenges.cloudflare.com')
                return Response.json(null)
            return new Response('{}', { status: 200 })
        }) as unknown as typeof fetch & ReturnType<typeof vi.fn>
        const res = await handleSignup(signupRequest(valid), env, f)
        expect(res.status).toBe(403)
        expect(f).toHaveBeenCalledTimes(1)
    })

    it('rejects a missing token without verifying or sending', async () => {
        const f = stubFetch()
        const res = await handleSignup(
            signupRequest({ email: 'fan@example.com' }),
            env,
            f,
        )
        expect(res.status).toBe(403)
        expect(f).not.toHaveBeenCalled()
    })

    it.each([
        ['failed verdict', { success: false }],
        ['wrong action', { ...good, action: 'contact' }],
        ['unapproved hostname', { ...good, hostname: 'evil.example' }],
    ])('rejects %s', async (_name, verdict) => {
        const f = stubFetch(verdict)
        const res = await handleSignup(signupRequest(valid), env, f)
        expect(res.status).toBe(403)
        expect(f).toHaveBeenCalledTimes(1)
    })

    it('fails closed when the secret or hostnames are not configured', async () => {
        const f = stubFetch()
        const noSecret = await handleSignup(
            signupRequest(valid),
            { ...env, TURNSTILE_SECRET: undefined },
            f,
        )
        const noHosts = await handleSignup(
            signupRequest(valid),
            { ...env, TURNSTILE_HOSTNAMES: '' },
            f,
        )
        expect(noSecret.status).toBe(403)
        expect(noHosts.status).toBe(403)
    })

    it('rejects an invalid email', async () => {
        const res = await handleSignup(
            signupRequest({ ...valid, email: 'not-an-email' }),
            env,
            stubFetch(),
        )
        expect(res.status).toBe(400)
    })

    it('returns 502 when the email send fails', async () => {
        const res = await handleSignup(
            signupRequest(valid),
            { ...env, SIGNUP_EMAIL: stubEmail('E_RECIPIENT_NOT_ALLOWED') },
            stubFetch(),
        )
        expect(res.status).toBe(502)
    })

    it.each(['SIGNUP_EMAIL', 'SIGNUP_TO', 'SIGNUP_FROM'] as const)(
        'returns 500 when %s is not configured',
        async (key) => {
            const res = await handleSignup(
                signupRequest(valid),
                { ...env, [key]: undefined },
                stubFetch(),
            )
            expect(res.status).toBe(500)
        },
    )

    it('emails the owner with the subscriber as reply-to on success', async () => {
        const email = stubEmail()
        const res = await handleSignup(
            signupRequest(valid),
            { ...env, SIGNUP_EMAIL: email },
            stubFetch(),
        )
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ ok: true })

        expect(email.send).toHaveBeenCalledTimes(1)
        const [sent] = email.send.mock.calls[0]
        expect(sent.to).toBe('owner@example.com')
        expect(sent.from).toEqual({
            email: 'signup@synthnight.com',
            name: 'SynthOmaha',
        })
        expect(sent.replyTo).toBe('fan@example.com')
        expect(sent.text).toContain('fan@example.com')
    })

    it('sends nothing when the honeypot is filled or verification fails', async () => {
        const email = stubEmail()
        await handleSignup(
            signupRequest({ ...valid, [SIGNUP_HONEYPOT_FIELD]: 'bot inc' }),
            { ...env, SIGNUP_EMAIL: email },
            stubFetch(),
        )
        await handleSignup(
            signupRequest(valid),
            { ...env, SIGNUP_EMAIL: email },
            stubFetch({ success: false }),
        )
        expect(email.send).not.toHaveBeenCalled()
    })
})

describe('worker routing', () => {
    const assets = {
        fetch: vi.fn(async () => new Response('asset', { status: 200 })),
    }

    it('serves non-API paths from assets', async () => {
        const res = await worker.fetch(
            new Request('https://synthnight.com/events/'),
            { ...env, ASSETS: assets },
        )
        expect(await res.text()).toBe('asset')
    })

    it('404s unknown API paths', async () => {
        const res = await worker.fetch(
            new Request('https://synthnight.com/api/nope'),
            { ...env, ASSETS: assets },
        )
        expect(res.status).toBe(404)
    })

    it('routes /api/signup to the handler', async () => {
        const res = await worker.fetch(
            new Request('https://synthnight.com/api/signup'),
            { ...env, ASSETS: assets },
        )
        expect(res.status).toBe(405)
    })
})
