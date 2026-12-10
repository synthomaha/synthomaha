import type { SubmitEvent } from 'react'
import { useState } from 'react'
import {
    SIGNUP_HONEYPOT_FIELD,
    SIGNUP_TURNSTILE_ACTION,
    SIGNUP_TURNSTILE_RESPONSE_FIELD,
} from '../lib/signup-fields'
import { TURNSTILE_SITE_KEY, TurnstileSlot, useTurnstile } from './turnstile'

// When the Cloudflare build sets PUBLIC_TURNSTILE_SITE_KEY, the form posts to
// the Worker at /api/signup behind a Turnstile challenge. Without it (the
// Netlify build) it posts to Netlify Forms, as before.

export default function EmailSignupForm() {
    const [email, setEmail] = useState('')
    const [status, setStatus] = useState<
        'idle' | 'loading' | 'success' | 'error'
    >('idle')
    const [message, setMessage] = useState('')
    // Honeypot: real visitors never see or fill this.
    const [honeypot, setHoneypot] = useState('')
    const challenge = useTurnstile(SIGNUP_TURNSTILE_ACTION)

    const submit = async (): Promise<Response> => {
        if (TURNSTILE_SITE_KEY) {
            return fetch('/api/signup', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: new URLSearchParams({
                    email,
                    [SIGNUP_HONEYPOT_FIELD]: honeypot,
                    [SIGNUP_TURNSTILE_RESPONSE_FIELD]: challenge.token,
                }).toString(),
            })
        }
        return fetch('/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                'form-name': 'signup',
                email,
            }).toString(),
        })
    }

    const handleSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
        e.preventDefault()
        setStatus('loading')

        try {
            const response = await submit()

            if (response.ok) {
                setStatus('success')
                setMessage(
                    'Thanks for signing up! Check your email for updates.',
                )
                setEmail('')
                setTimeout(() => setStatus('idle'), 5000)
            } else {
                setStatus('error')
                setMessage('Something went wrong. Please try again.')
            }
        } catch (_error) {
            setStatus('error')
            setMessage('Failed to subscribe. Please try again.')
        } finally {
            if (TURNSTILE_SITE_KEY) challenge.reset()
        }
    }

    const waitingForToken = Boolean(TURNSTILE_SITE_KEY) && !challenge.token

    return (
        <form
            onSubmit={handleSubmit}
            className="space-y-4"
            id="signup"
            name="signup"
            data-netlify="true"
        >
            <input type="hidden" name="form-name" value="signup" />
            <div>
                <div className="flex flex-col sm:flex-row gap-2">
                    <input
                        type="email"
                        id="email"
                        aria-label="Email address"
                        value={email}
                        onFocus={challenge.want}
                        onChange={(e) => {
                            // Autofill can fill the field without focusing it.
                            challenge.want()
                            setEmail(e.target.value)
                        }}
                        placeholder="email@synths.cool"
                        required
                        className="field flex-1 max-w-xs"
                    />
                    <button
                        type="submit"
                        disabled={status === 'loading' || waitingForToken}
                        className="self-start px-4 py-2 bg-signal text-signal-content rounded hover:bg-signal/80 transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                    >
                        {status === 'loading'
                            ? 'Normalizing voltage...'
                            : 'Patch In'}
                    </button>
                </div>
            </div>

            {TURNSTILE_SITE_KEY && (
                <>
                    <input
                        type="text"
                        name={SIGNUP_HONEYPOT_FIELD}
                        value={honeypot}
                        onChange={(e) => setHoneypot(e.target.value)}
                        tabIndex={-1}
                        autoComplete="off"
                        aria-hidden="true"
                        className="absolute -left-[9999px] h-0 w-0 opacity-0"
                    />
                    <TurnstileSlot
                        challenge={challenge}
                        id="signup-turnstile"
                        noscript="Signing up needs JavaScript for the spam check. Turn it on and reload the page to subscribe."
                    />
                </>
            )}

            {status === 'success' && (
                <div className="p-3 bg-green-500/20 border border-green-500 rounded text-green-300 text-sm">
                    {message}
                </div>
            )}

            {status === 'error' && (
                <div className="p-3 bg-red-500/20 border border-red-500 rounded text-red-300 text-sm">
                    {message}
                </div>
            )}
        </form>
    )
}
