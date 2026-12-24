import { useEffect, useRef, useState } from 'react'

// The real site key is set at build time for prod (CI and `bun run deploy`
// refuse to deploy without it). Other builds get Turnstile's public
// always-pass test key, so the forms still render and work.
const TURNSTILE_SITE_KEY: string =
    import.meta.env.PUBLIC_TURNSTILE_SITE_KEY || '1x00000000000000000000AA'

const TURNSTILE_SRC =
    'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

type TurnstileApi = {
    render: (
        container: HTMLElement,
        options: {
            sitekey: string
            action: string
            appearance: 'interaction-only'
            callback: (token: string) => void
            'expired-callback': () => void
            'before-interactive-callback': () => void
            'error-callback': () => boolean | undefined
        },
    ) => string
    reset: (widgetId?: string) => void
    remove: (widgetId?: string) => void
}

type TurnstileWindow = Window & { turnstile?: TurnstileApi }

// One load per page, shared by every mount. Listening for 'load' on a script
// tag that already fired it would wait forever, so remounts reuse this promise
// instead of re-attaching listeners.
let turnstileLoad: Promise<TurnstileApi> | undefined

function loadTurnstile(): Promise<TurnstileApi> {
    const w = window as TurnstileWindow
    if (w.turnstile) return Promise.resolve(w.turnstile)
    if (turnstileLoad) return turnstileLoad
    turnstileLoad = new Promise<TurnstileApi>((resolve, reject) => {
        // A tag left over from an earlier failed load never fires again.
        for (const tag of document.querySelectorAll(
            `script[src="${TURNSTILE_SRC}"]`,
        )) {
            tag.remove()
        }
        const script = document.createElement('script')
        script.addEventListener('load', () => {
            if (w.turnstile) resolve(w.turnstile)
            else reject(new Error('turnstile missing'))
        })
        script.addEventListener('error', () => {
            reject(new Error('turnstile failed to load'))
        })
        script.src = TURNSTILE_SRC
        script.async = true
        document.head.appendChild(script)
    }).catch((err: unknown) => {
        // Let a later mount try again.
        turnstileLoad = undefined
        throw err
    })
    return turnstileLoad
}

const CHALLENGE_FAILED =
    'The spam check could not complete. Try again, or reload the page. Privacy extensions can block it.'
const CHALLENGE_LOAD_FAILED =
    'Could not load the spam check. Reload the page and try again. Privacy extensions can block it.'

/**
 * A Turnstile challenge that loads only once `want()` is called (the visitor
 * starts on the form), so passers-by never fetch it. The widget stays hidden
 * unless Cloudflare needs the visitor to interact with it.
 */
export function useTurnstile(action: string) {
    const [token, setToken] = useState('')
    // Shown while the challenge is failing, so a disabled submit button never
    // sits there without an explanation.
    const [error, setError] = useState('')
    const [wanted, setWanted] = useState(false)
    // True once the widget is on screen and needs the visitor.
    const [interactive, setInteractive] = useState(false)
    const widgetRef = useRef<HTMLDivElement>(null)
    const widgetId = useRef<string | undefined>(undefined)

    const want = () => {
        setWanted(true)
    }

    useEffect(() => {
        if (!wanted) return
        let cancelled = false
        loadTurnstile()
            .then((turnstile) => {
                if (cancelled || !widgetRef.current || widgetId.current) return
                widgetId.current = turnstile.render(widgetRef.current, {
                    sitekey: TURNSTILE_SITE_KEY,
                    action,
                    appearance: 'interaction-only',
                    callback: (next) => {
                        setError('')
                        setToken(next)
                    },
                    // Turnstile refreshes expired tokens on its own.
                    'expired-callback': () => {
                        setToken('')
                    },
                    'before-interactive-callback': () => {
                        setInteractive(true)
                    },
                    'error-callback': () => {
                        setToken('')
                        setError(CHALLENGE_FAILED)
                        // Tells Turnstile the error was handled.
                        return true
                    },
                })
            })
            .catch(() => {
                if (!cancelled) setError(CHALLENGE_LOAD_FAILED)
            })
        return () => {
            cancelled = true
            const id = widgetId.current
            widgetId.current = undefined
            if (id) (window as TurnstileWindow).turnstile?.remove(id)
        }
    }, [wanted, action])

    const retry = () => {
        const w = window as TurnstileWindow
        if (widgetId.current && w.turnstile) {
            setError('')
            w.turnstile.reset(widgetId.current)
        } else {
            // The script never loaded, so start over.
            window.location.reload()
        }
    }

    /** A token is single use: call after a failed submit to allow a retry. */
    const reset = () => {
        setToken('')
        const w = window as TurnstileWindow
        if (widgetId.current) w.turnstile?.reset(widgetId.current)
    }

    /**
     * Call after a successful submit. Removes the widget, so no new check runs
     * until the visitor starts on the form again.
     */
    const finish = () => {
        setToken('')
        setError('')
        setInteractive(false)
        setWanted(false)
    }

    return {
        token,
        error,
        wanted,
        interactive,
        want,
        widgetRef,
        retry,
        reset,
        finish,
    }
}

/** The widget slot, a no-JavaScript notice and the challenge error, if any. */
export function TurnstileSlot({
    challenge,
    id,
    noscript,
}: {
    challenge: ReturnType<typeof useTurnstile>
    id: string
    /** Says what the visitor cannot do without JavaScript. */
    noscript: string
}) {
    return (
        <>
            {/* No margin while the widget is hidden, so the form's spacing
                does not shift when the check starts. */}
            {challenge.wanted && (
                <div
                    ref={challenge.widgetRef}
                    id={id}
                    className={challenge.interactive ? undefined : 'm-0'}
                />
            )}
            {/* The spam check needs JavaScript, so without it the submit
                button stays disabled. Say why. */}
            <noscript>
                <p className="p-3 bg-red-500/20 border border-red-500 rounded text-red-300 text-sm">
                    {noscript}
                </p>
            </noscript>
            {challenge.error && (
                <div
                    role="alert"
                    className="p-3 bg-red-500/20 border border-red-500 rounded text-red-300 text-sm flex flex-wrap items-center gap-2"
                >
                    <span>{challenge.error}</span>
                    <button
                        type="button"
                        onClick={challenge.retry}
                        className="underline hover:no-underline"
                    >
                        Try again
                    </button>
                </div>
            )}
        </>
    )
}
