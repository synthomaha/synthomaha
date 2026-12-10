import { describe, expect, test, vi } from 'vitest'
import { shareEvent } from '../src/utils/share'

const target = { title: 'Open Jam', url: 'https://synthomaha.net/events/jam/' }

const namedError = (name: string) => Object.assign(new Error(name), { name })

const clipboard = (writeText: (text: string) => Promise<void>) =>
    ({ writeText }) as unknown as Clipboard

describe('shareEvent', () => {
    test('uses the native share sheet when available', async () => {
        const share = vi.fn().mockResolvedValue(undefined)
        const writeText = vi.fn()
        const result = await shareEvent(
            { share, clipboard: clipboard(writeText) },
            target,
        )
        expect(result).toBe('shared')
        expect(share).toHaveBeenCalledWith(target)
        expect(writeText).not.toHaveBeenCalled()
    })

    test('reports cancelled when the share sheet is dismissed', async () => {
        const share = vi.fn().mockRejectedValue(namedError('AbortError'))
        const writeText = vi.fn()
        const result = await shareEvent(
            { share, clipboard: clipboard(writeText) },
            target,
        )
        expect(result).toBe('cancelled')
        expect(writeText).not.toHaveBeenCalled()
    })

    test('copies the link when there is no share sheet', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined)
        const result = await shareEvent(
            { clipboard: clipboard(writeText) },
            target,
        )
        expect(result).toBe('copied')
        expect(writeText).toHaveBeenCalledWith(target.url)
    })

    test('copies the link when canShare refuses the data', async () => {
        const share = vi.fn()
        const writeText = vi.fn().mockResolvedValue(undefined)
        const result = await shareEvent(
            { share, canShare: () => false, clipboard: clipboard(writeText) },
            target,
        )
        expect(result).toBe('copied')
        expect(share).not.toHaveBeenCalled()
    })

    test('falls back to copying when sharing is not allowed', async () => {
        const share = vi.fn().mockRejectedValue(namedError('NotAllowedError'))
        const writeText = vi.fn().mockResolvedValue(undefined)
        const result = await shareEvent(
            { share, clipboard: clipboard(writeText) },
            target,
        )
        expect(result).toBe('copied')
    })

    test('reports failed when nothing works', async () => {
        expect(await shareEvent({}, target)).toBe('failed')
        const writeText = vi.fn().mockRejectedValue(new Error('denied'))
        expect(
            await shareEvent({ clipboard: clipboard(writeText) }, target),
        ).toBe('failed')
    })
})
