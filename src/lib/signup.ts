import { json, readLimitedForm } from './http'
import {
    SIGNUP_HONEYPOT_FIELD,
    SIGNUP_TURNSTILE_ACTION,
    SIGNUP_TURNSTILE_RESPONSE_FIELD,
} from './signup-fields'
import { verifyTurnstile } from './turnstile'

export { SIGNUP_HONEYPOT_FIELD, SIGNUP_TURNSTILE_ACTION }

const MAX_EMAIL_LENGTH = 254
/** A real signup is an email, a token and a honeypot: well under 1 KiB. */
export const MAX_SIGNUP_BODY_BYTES = 8 * 1024
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * The subset of Cloudflare's `send_email` binding this Worker uses (the
 * structured message form). See
 * https://developers.cloudflare.com/email-service/api/send-emails/workers-api/
 */
export interface SendEmailBinding {
    send(message: {
        from: string | { email: string; name: string }
        to: string
        subject: string
        text: string
        replyTo?: string
    }): Promise<{ messageId: string }>
}

export interface SignupEnv {
    SIGNUP_EMAIL?: SendEmailBinding
    SIGNUP_FROM?: string
    SIGNUP_TO?: string
    TURNSTILE_SECRET?: string
    TURNSTILE_HOSTNAMES?: string
}

/**
 * Mailing list signup: verifies Turnstile, then emails the signup to the
 * list owner through Cloudflare Email Service (the `send_email` binding).
 * The recipient is a verified destination address, which Email Service
 * delivers to for free. The email is the only record, nothing is stored.
 */
export async function handleSignup(
    request: Request,
    env: SignupEnv,
    fetchImpl: typeof fetch = fetch,
): Promise<Response> {
    if (request.method !== 'POST') {
        return new Response('Method not allowed', {
            status: 405,
            headers: { Allow: 'POST' },
        })
    }

    const form = await readLimitedForm(request, MAX_SIGNUP_BODY_BYTES)
    if (form instanceof Response) return form

    // Honeypot: bots fill the hidden field. Pretend success and send nothing.
    if (String(form.get(SIGNUP_HONEYPOT_FIELD) ?? '').trim() !== '') {
        return json({ ok: true }, 200)
    }

    const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'
    const verified = await verifyTurnstile({
        token: form.get(SIGNUP_TURNSTILE_RESPONSE_FIELD),
        secret: env.TURNSTILE_SECRET,
        hostnames: env.TURNSTILE_HOSTNAMES,
        action: SIGNUP_TURNSTILE_ACTION,
        remoteIp: ip,
        fetchImpl,
    })
    if (!verified) return json({ ok: false, error: 'verification failed' }, 403)

    const email = String(form.get('email') ?? '').trim()
    if (email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) {
        return json({ ok: false, error: 'invalid email' }, 400)
    }

    if (!env.SIGNUP_EMAIL || !env.SIGNUP_TO || !env.SIGNUP_FROM) {
        // Our own misconfiguration (missing binding, secret or var), not an
        // upstream failure, so 500 rather than 502.
        console.error('signup: missing email configuration')
        return json({ ok: false, error: 'server misconfigured' }, 500)
    }

    try {
        await env.SIGNUP_EMAIL.send({
            from: { email: env.SIGNUP_FROM, name: 'SynthOmaha' },
            to: env.SIGNUP_TO,
            replyTo: email,
            subject: 'New mailing list signup',
            text: `Add to the mailing list: ${email}\nSubmitted: ${new Date().toISOString()}`,
        })
    } catch (err) {
        // Email Service errors carry a `code` such as E_RECIPIENT_NOT_ALLOWED.
        const code = (err as { code?: unknown } | null)?.code
        console.error('signup: email send failed', code, err)
        return json({ ok: false, error: 'email delivery failed' }, 502)
    }

    return json({ ok: true }, 200)
}
