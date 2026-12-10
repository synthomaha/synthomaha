import {
    CONTACT_HONEYPOT_FIELD,
    CONTACT_TURNSTILE_ACTION,
    MAX_CONTACT_EMAIL,
    MAX_CONTACT_MESSAGE,
    MAX_CONTACT_NAME,
} from './contact-fields'
import { json, readLimitedForm } from './http'
import type { SendEmailBinding } from './signup'
import { SIGNUP_TURNSTILE_RESPONSE_FIELD } from './signup-fields'
import { verifyTurnstile } from './turnstile'

/** The longest message plus name, email and token, with room to spare. */
export const MAX_CONTACT_BODY_BYTES = 32 * 1024
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * The subset of Cloudflare's Workers Rate Limiting binding this uses. See
 * https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
 */
export interface RateLimitBinding {
    limit(options: { key: string }): Promise<{ success: boolean }>
}

export interface ContactEnv {
    CONTACT_EMAIL?: SendEmailBinding
    CONTACT_FROM?: string
    /**
     * Comma-separated verified addresses. Falls back to SIGNUP_TO, so one
     * verified inbox can take both.
     */
    CONTACT_TO?: string
    SIGNUP_TO?: string
    CONTACT_RATE_LIMIT?: RateLimitBinding
    TURNSTILE_SECRET?: string
    TURNSTILE_HOSTNAMES?: string
}

export type ContactInput = { name?: string; email: string; message: string }

export type ParsedContact =
    | { kind: 'ok'; data: ContactInput }
    | { kind: 'bot' }
    | { kind: 'invalid' }

const field = (form: FormData, key: string) => {
    const value = form.get(key)
    return typeof value === 'string' ? value.trim() : ''
}

export function parseContact(form: FormData): ParsedContact {
    // Real visitors never see the honeypot; anything in it is a bot.
    if (field(form, CONTACT_HONEYPOT_FIELD) !== '') return { kind: 'bot' }

    const name = field(form, 'name')
    const email = field(form, 'email')
    const message = field(form, 'message')
    if (!message || message.length > MAX_CONTACT_MESSAGE) {
        return { kind: 'invalid' }
    }
    if (email.length > MAX_CONTACT_EMAIL || !EMAIL_PATTERN.test(email)) {
        return { kind: 'invalid' }
    }
    // The name goes into the subject line, so no line breaks.
    if (name.length > MAX_CONTACT_NAME || /[\r\n]/.test(name)) {
        return { kind: 'invalid' }
    }
    return {
        kind: 'ok',
        data: name ? { name, email, message } : { email, message },
    }
}

export function buildContactEmail(
    input: ContactInput,
    from: string,
    to: string,
) {
    const sender = input.name ? `${input.name} <${input.email}>` : input.email
    return {
        from: { email: from, name: 'SynthOmaha' },
        to,
        replyTo: input.email,
        subject: input.name
            ? `SynthOmaha contact from ${input.name}`
            : 'SynthOmaha contact',
        text: `${input.message}\n\n- ${sender}`,
    }
}

const parseRecipients = (list: string | undefined) =>
    (list ?? '')
        .split(',')
        .map((address) => address.trim())
        .filter(Boolean)

/**
 * One send per recipient, so an unverified address doesn't block the rest and
 * recipients don't see each other's addresses. True if anyone got it, since a
 * retry would send them a duplicate.
 */
async function deliver(
    mailer: SendEmailBinding,
    input: ContactInput,
    from: string,
    recipients: string[],
): Promise<boolean> {
    const results = await Promise.allSettled(
        recipients.map(async (to) =>
            mailer.send(buildContactEmail(input, from, to)),
        ),
    )
    const failures = results.filter((result) => result.status === 'rejected')
    for (const { reason } of failures) {
        // Email Service errors carry a `code` such as E_RECIPIENT_NOT_ALLOWED.
        const code = (reason as { code?: unknown } | null)?.code
        console.error('contact: email send failed', code, reason)
    }
    return failures.length < recipients.length
}

/**
 * Contact form: rate limits per IP, verifies Turnstile, then emails the
 * message to each recipient through Cloudflare Email Service (the
 * `send_email` binding) with the visitor as reply-to. Nothing is stored.
 */
export async function handleContact(
    request: Request,
    env: ContactEnv,
    fetchImpl: typeof fetch = fetch,
): Promise<Response> {
    if (request.method !== 'POST') {
        return new Response('Method not allowed', {
            status: 405,
            headers: { Allow: 'POST' },
        })
    }

    const form = await readLimitedForm(request, MAX_CONTACT_BODY_BYTES)
    if (form instanceof Response) return form

    const parsed = parseContact(form)
    // Pretend success so bots don't learn the honeypot exists.
    if (parsed.kind === 'bot') return json({ ok: true }, 200)
    if (parsed.kind === 'invalid') {
        return json({ ok: false, error: 'invalid' }, 400)
    }

    const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'
    if (env.CONTACT_RATE_LIMIT) {
        const { success } = await env.CONTACT_RATE_LIMIT.limit({
            key: `contact:${ip}`,
        })
        if (!success) return json({ ok: false, error: 'rate limited' }, 429)
    }

    const verified = await verifyTurnstile({
        token: form.get(SIGNUP_TURNSTILE_RESPONSE_FIELD),
        secret: env.TURNSTILE_SECRET,
        hostnames: env.TURNSTILE_HOSTNAMES,
        action: CONTACT_TURNSTILE_ACTION,
        remoteIp: ip,
        fetchImpl,
    })
    if (!verified) return json({ ok: false, error: 'verification failed' }, 403)

    const recipients = parseRecipients(env.CONTACT_TO || env.SIGNUP_TO)
    const { CONTACT_EMAIL: mailer, CONTACT_FROM: from } = env
    if (!mailer || !from || recipients.length === 0) {
        // Our own misconfiguration, not an upstream failure, so 500.
        console.error('contact: missing email configuration')
        return json({ ok: false, error: 'server misconfigured' }, 500)
    }

    if (!(await deliver(mailer, parsed.data, from, recipients))) {
        return json({ ok: false, error: 'email delivery failed' }, 502)
    }

    return json({ ok: true }, 200)
}
