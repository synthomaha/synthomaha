import type { SubmitEvent } from 'react'
import { useState } from 'react'
import {
    CONTACT_HONEYPOT_FIELD,
    CONTACT_TURNSTILE_ACTION,
    MAX_CONTACT_EMAIL,
    MAX_CONTACT_MESSAGE,
    MAX_CONTACT_NAME,
} from '../lib/contact-fields'
import { SIGNUP_TURNSTILE_RESPONSE_FIELD } from '../lib/signup-fields'
import { TURNSTILE_SITE_KEY, TurnstileSlot, useTurnstile } from './turnstile'

// The form posts to the Worker at /api/contact, which only the Cloudflare
// build (synthnight.com) has. The Netlify build points visitors there.
const CONTACT_PAGE = 'https://synthnight.com/contact/'

type Status = 'idle' | 'loading' | 'sent' | 'error'

const labelClass = 'block mb-1.5 text-sm font-semibold text-ink-bright'

export default function ContactForm() {
    const [name, setName] = useState('')
    const [email, setEmail] = useState('')
    const [message, setMessage] = useState('')
    const [honeypot, setHoneypot] = useState('')
    const [status, setStatus] = useState<Status>('idle')
    const [error, setError] = useState('')
    const challenge = useTurnstile(CONTACT_TURNSTILE_ACTION)

    if (!TURNSTILE_SITE_KEY) {
        return (
            <p>
                The contact form lives at{' '}
                <a href={CONTACT_PAGE}>synthnight.com/contact</a>.
            </p>
        )
    }

    if (status === 'sent') {
        return (
            <p
                role="status"
                className="p-3 bg-green-500/20 border border-green-500 rounded text-green-300"
            >
                Message received. We'll get back to you at the address you gave.
            </p>
        )
    }

    const handleSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
        e.preventDefault()
        setStatus('loading')
        setError('')
        try {
            const response = await fetch('/api/contact', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: new URLSearchParams({
                    name,
                    email,
                    message,
                    [CONTACT_HONEYPOT_FIELD]: honeypot,
                    [SIGNUP_TURNSTILE_RESPONSE_FIELD]: challenge.token,
                }).toString(),
            })
            if (response.ok) {
                setStatus('sent')
                return
            }
            setStatus('error')
            setError(
                response.status === 429
                    ? 'Too many messages at once. Wait a minute and try again.'
                    : 'Something went wrong. Please try again.',
            )
        } catch {
            setStatus('error')
            setError('Could not send your message. Please try again.')
        } finally {
            challenge.reset()
        }
    }

    const waitingForToken = !challenge.token

    return (
        <form
            onSubmit={(e) => {
                void handleSubmit(e)
            }}
            onFocus={challenge.want}
            onChange={challenge.want}
            className="space-y-4 max-w-xl"
            id="contact"
            aria-label="Contact"
        >
            <div>
                <label htmlFor="contact-name" className={labelClass}>
                    Name{' '}
                    <span className="font-normal text-ink">(optional)</span>
                </label>
                <input
                    id="contact-name"
                    type="text"
                    autoComplete="name"
                    maxLength={MAX_CONTACT_NAME}
                    value={name}
                    onChange={(e) => {
                        setName(e.target.value)
                    }}
                    className="field"
                />
            </div>
            <div>
                <label htmlFor="contact-email" className={labelClass}>
                    Email
                </label>
                <input
                    id="contact-email"
                    type="email"
                    autoComplete="email"
                    required
                    maxLength={MAX_CONTACT_EMAIL}
                    value={email}
                    onChange={(e) => {
                        setEmail(e.target.value)
                    }}
                    placeholder="email@synths.cool"
                    className="field"
                />
            </div>
            <div>
                <label htmlFor="contact-message" className={labelClass}>
                    Message
                </label>
                <textarea
                    id="contact-message"
                    required
                    rows={6}
                    maxLength={MAX_CONTACT_MESSAGE}
                    value={message}
                    onChange={(e) => {
                        setMessage(e.target.value)
                    }}
                    aria-describedby="contact-count"
                    className="field resize-y"
                />
                <p
                    id="contact-count"
                    className="mt-1 text-right text-xs tabular-nums"
                >
                    {message.length}/{MAX_CONTACT_MESSAGE}
                </p>
            </div>

            <input
                type="text"
                name={CONTACT_HONEYPOT_FIELD}
                value={honeypot}
                onChange={(e) => {
                    setHoneypot(e.target.value)
                }}
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                className="absolute -left-[9999px] h-0 w-0 opacity-0"
            />
            <TurnstileSlot
                challenge={challenge}
                id="contact-turnstile"
                noscript="Sending a message needs JavaScript for the spam check. Turn it on and reload the page."
            />

            <button
                type="submit"
                disabled={status === 'loading' || waitingForToken}
                className="px-4 py-2 bg-signal text-signal-content rounded hover:bg-signal/80 transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
                {status === 'loading' ? 'Routing signal...' : 'Send Message'}
            </button>

            {status === 'error' && (
                <div
                    role="alert"
                    className="p-3 bg-red-500/20 border border-red-500 rounded text-red-300 text-sm"
                >
                    {error}
                </div>
            )}
        </form>
    )
}
