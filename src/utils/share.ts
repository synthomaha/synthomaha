export type ShareResult = 'shared' | 'copied' | 'cancelled' | 'failed'

export interface ShareTarget {
    title: string
    url: string
}

type ShareNavigator = Pick<Navigator, 'share' | 'canShare' | 'clipboard'>

// Use the native share sheet where there is one (phones, Safari), otherwise
// copy the link so it can be pasted into a message or post.
export async function shareEvent(
    nav: Partial<ShareNavigator>,
    target: ShareTarget,
): Promise<ShareResult> {
    const data = { title: target.title, url: target.url }
    if (nav.share && (nav.canShare?.(data) ?? true)) {
        try {
            await nav.share(data)
            return 'shared'
        } catch (err) {
            if (err instanceof Error && err.name === 'AbortError') {
                return 'cancelled'
            }
            // Otherwise (e.g. NotAllowedError) fall through to copying
        }
    }
    if (!nav.clipboard) return 'failed'
    try {
        await nav.clipboard.writeText(target.url)
        return 'copied'
    } catch {
        return 'failed'
    }
}
