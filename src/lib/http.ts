// Request/response helpers shared by the Worker's /api/* handlers.

export function json(body: Record<string, unknown>, status: number): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    })
}

/**
 * Reads at most `limit` bytes of the body before parsing it, so an
 * unauthenticated client cannot make the Worker buffer a huge payload.
 * Checks Content-Length first, then counts bytes while streaming, which also
 * covers chunked bodies sent without a Content-Length.
 */
export async function readLimitedBody(
    request: Request,
    limit: number,
): Promise<Uint8Array<ArrayBuffer> | 'too-large'> {
    const declared = Number(request.headers.get('Content-Length'))
    if (Number.isFinite(declared) && declared > limit) return 'too-large'
    if (!request.body) return new Uint8Array(new ArrayBuffer(0))

    const reader = request.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > limit) {
            await reader.cancel()
            return 'too-large'
        }
        chunks.push(value)
    }
    const out = new Uint8Array(new ArrayBuffer(size))
    let offset = 0
    for (const chunk of chunks) {
        out.set(chunk, offset)
        offset += chunk.byteLength
    }
    return out
}

/**
 * Reads a size-capped form body. Returns the error response to send when the
 * body is too large (413) or not a parseable form (400).
 */
export async function readLimitedForm(
    request: Request,
    limit: number,
): Promise<FormData | Response> {
    const body = await readLimitedBody(request, limit)
    if (body === 'too-large') {
        return json({ ok: false, error: 'request too large' }, 413)
    }
    try {
        return await new Response(body, {
            headers: {
                'Content-Type': request.headers.get('Content-Type') ?? '',
            },
        }).formData()
    } catch {
        return json({ ok: false, error: 'bad request' }, 400)
    }
}
