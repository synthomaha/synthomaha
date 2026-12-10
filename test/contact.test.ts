import { describe, expect, it, vi } from 'vitest'
import {
    type ContactEnv,
    handleContact,
    MAX_CONTACT_BODY_BYTES,
    parseContact,
} from '../src/lib/contact'
import {
    CONTACT_HONEYPOT_FIELD,
    MAX_CONTACT_MESSAGE,
} from '../src/lib/contact-fields'
import type { SendEmailBinding } from '../src/lib/signup'
import worker from '../src/worker'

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

function stubLimit(success = true) {
    return { limit: vi.fn(async (_options: { key: string }) => ({ success })) }
}

const env: ContactEnv = {
    CONTACT_EMAIL: stubEmail(),
    CONTACT_FROM: 'contact@synthnight.com',
    CONTACT_TO: 'owner@example.com',
    CONTACT_RATE_LIMIT: stubLimit(),
    TURNSTILE_SECRET: 'secret',
    TURNSTILE_HOSTNAMES: 'synthnight.com',
}

function contactRequest(fields: Record<string, string>, method = 'POST') {
    return new Request('https://synthnight.com/api/contact', {
        method,
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'CF-Connecting-IP': '203.0.113.7',
        },
        body: method === 'GET' ? undefined : new URLSearchParams(fields),
    })
}

type Verdict = { success: boolean; action?: string; hostname?: string }
const good: Verdict = {
    success: true,
    action: 'contact',
    hostname: 'synthnight.com',
}

function stubFetch(verdict: Verdict = good) {
    return vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input))
        if (url.hostname === 'challenges.cloudflare.com')
            return Response.json(verdict)
        throw new Error(`unexpected fetch ${url}`)
    }) as unknown as typeof fetch & ReturnType<typeof vi.fn>
}

const valid = {
    name: 'Ada',
    email: 'fan@example.com',
    message: 'Can I bring a modular to the jam?',
    'cf-turnstile-response': 'tok',
}

const formOf = (fields: Record<string, string>) => {
    const form = new FormData()
    for (const [k, v] of Object.entries(fields)) form.set(k, v)
    return form
}

describe('parseContact', () => {
    it('accepts a message with an email and optional name', () => {
        expect(parseContact(formOf(valid))).toEqual({
            kind: 'ok',
            data: {
                name: 'Ada',
                email: 'fan@example.com',
                message: 'Can I bring a modular to the jam?',
            },
        })
        const { name: _, ...noName } = valid
        expect(parseContact(formOf(noName))).toEqual({
            kind: 'ok',
            data: {
                email: 'fan@example.com',
                message: 'Can I bring a modular to the jam?',
            },
        })
    })

    it('flags a filled honeypot as a bot', () => {
        expect(
            parseContact(formOf({ ...valid, [CONTACT_HONEYPOT_FIELD]: 'x' })),
        ).toEqual({ kind: 'bot' })
    })

    it.each([
        ['an empty message', { message: '   ' }],
        [
            'an overlong message',
            { message: 'a'.repeat(MAX_CONTACT_MESSAGE + 1) },
        ],
        ['a missing email', { email: '' }],
        ['a malformed email', { email: 'not-an-email' }],
        ['a name with a line break', { name: 'Ada\nBcc: x@example.com' }],
    ])('rejects %s', (_label, override) => {
        expect(parseContact(formOf({ ...valid, ...override }))).toEqual({
            kind: 'invalid',
        })
    })
})

describe('handleContact', () => {
    it('rejects non-POST', async () => {
        const res = await handleContact(contactRequest({}, 'GET'), env)
        expect(res.status).toBe(405)
    })

    it('returns 413 for a body over the limit', async () => {
        const fetchImpl = stubFetch()
        const res = await handleContact(
            contactRequest({
                ...valid,
                message: 'a'.repeat(MAX_CONTACT_BODY_BYTES),
            }),
            env,
            fetchImpl,
        )
        expect(res.status).toBe(413)
        expect(fetchImpl).not.toHaveBeenCalled()
    })

    it('returns 400 for invalid input without verifying', async () => {
        const fetchImpl = stubFetch()
        const res = await handleContact(
            contactRequest({ ...valid, email: 'nope' }),
            env,
            fetchImpl,
        )
        expect(res.status).toBe(400)
        expect(fetchImpl).not.toHaveBeenCalled()
    })

    it('pretends success and sends nothing for a filled honeypot', async () => {
        const email = stubEmail()
        const res = await handleContact(
            contactRequest({ ...valid, [CONTACT_HONEYPOT_FIELD]: 'bot' }),
            { ...env, CONTACT_EMAIL: email },
            stubFetch(),
        )
        expect(res.status).toBe(200)
        expect(email.send).not.toHaveBeenCalled()
    })

    it('returns 429 when rate limited, before verifying', async () => {
        const limiter = stubLimit(false)
        const fetchImpl = stubFetch()
        const res = await handleContact(
            contactRequest(valid),
            { ...env, CONTACT_RATE_LIMIT: limiter },
            fetchImpl,
        )
        expect(res.status).toBe(429)
        expect(limiter.limit).toHaveBeenCalledWith({
            key: 'contact:203.0.113.7',
        })
        expect(fetchImpl).not.toHaveBeenCalled()
    })

    it('returns 403 when Turnstile reports another action', async () => {
        const res = await handleContact(
            contactRequest(valid),
            env,
            stubFetch({ ...good, action: 'signup' }),
        )
        expect(res.status).toBe(403)
    })

    it('returns 500 when email is not configured', async () => {
        const res = await handleContact(
            contactRequest(valid),
            { ...env, CONTACT_FROM: undefined },
            stubFetch(),
        )
        expect(res.status).toBe(500)
    })

    it('returns 502 when the email send fails', async () => {
        const res = await handleContact(
            contactRequest(valid),
            { ...env, CONTACT_EMAIL: stubEmail('E_RECIPIENT_NOT_ALLOWED') },
            stubFetch(),
        )
        expect(res.status).toBe(502)
    })

    it('emails the owner with the visitor as reply-to', async () => {
        const email = stubEmail()
        const res = await handleContact(
            contactRequest(valid),
            { ...env, CONTACT_EMAIL: email },
            stubFetch(),
        )
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ ok: true })
        const [sent] = email.send.mock.calls[0]
        expect(sent).toEqual({
            from: { email: 'contact@synthnight.com', name: 'SynthOmaha' },
            to: 'owner@example.com',
            replyTo: 'fan@example.com',
            subject: 'SynthOmaha contact from Ada',
            text: 'Can I bring a modular to the jam?\n\n- Ada <fan@example.com>',
        })
    })

    it('sends separately to each address in a CONTACT_TO list', async () => {
        const email = stubEmail()
        const res = await handleContact(
            contactRequest(valid),
            {
                ...env,
                CONTACT_EMAIL: email,
                CONTACT_TO: 'a@example.com, b@example.com,',
            },
            stubFetch(),
        )
        expect(res.status).toBe(200)
        expect(email.send.mock.calls.map(([sent]) => sent.to)).toEqual([
            'a@example.com',
            'b@example.com',
        ])
    })

    it('succeeds when at least one recipient gets the message', async () => {
        const email = stubEmail()
        email.send.mockRejectedValueOnce(new Error('unverified'))
        const res = await handleContact(
            contactRequest(valid),
            {
                ...env,
                CONTACT_EMAIL: email,
                CONTACT_TO: 'a@example.com,b@example.com',
            },
            stubFetch(),
        )
        expect(res.status).toBe(200)
        expect(email.send).toHaveBeenCalledTimes(2)
    })

    it('falls back to SIGNUP_TO when CONTACT_TO is unset', async () => {
        const email = stubEmail()
        await handleContact(
            contactRequest(valid),
            {
                ...env,
                CONTACT_EMAIL: email,
                CONTACT_TO: undefined,
                SIGNUP_TO: 'list@example.com',
            },
            stubFetch(),
        )
        expect(email.send.mock.calls[0][0].to).toBe('list@example.com')
    })
})

describe('worker routing', () => {
    it('routes /api/contact to the handler', async () => {
        const res = await worker.fetch(
            new Request('https://synthnight.com/api/contact'),
            { ...env, ASSETS: { fetch: vi.fn() } },
        )
        expect(res.status).toBe(405)
    })
})
