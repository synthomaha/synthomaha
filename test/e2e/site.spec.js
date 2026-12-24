import { expect, test } from '@playwright/test'
import {
    CONTACT_HONEYPOT_FIELD,
    CONTACT_TURNSTILE_ACTION,
} from '../../src/lib/contact-fields'
import {
    SIGNUP_HONEYPOT_FIELD,
    SIGNUP_TURNSTILE_ACTION,
    SIGNUP_TURNSTILE_RESPONSE_FIELD,
} from '../../src/lib/signup-fields'

test('home page loads with correct title', async ({ page }) => {
    const response = await page.goto('/')
    expect(response.status()).toBe(200)
    await expect(page).toHaveTitle(/SynthOmaha/i)
})

test('no console errors on home page', async ({ page }) => {
    const errors = []
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text())
    })
    await page.goto('/')
    expect(errors).toHaveLength(0)
})

test('nav links point to expected sections and those sections exist', async ({
    page,
}) => {
    await page.goto('/')
    const nav = page.locator('nav')
    await expect(nav.getByRole('link', { name: /Events/i })).toHaveAttribute(
        'href',
        '#events',
    )
    await expect(nav.getByRole('link', { name: /Patch In/i })).toHaveAttribute(
        'href',
        '#signup',
    )
    await expect(nav.getByRole('link', { name: /Musicians/i })).toHaveAttribute(
        'href',
        '#musicians',
    )
    await expect(nav.getByRole('link', { name: /Contact/i })).toHaveAttribute(
        'href',
        '/contact/',
    )

    await expect(page.locator('section#events')).toBeAttached()
    await expect(page.locator('section#signup')).toBeAttached()
    await expect(page.locator('#musicians')).toBeAttached()
})

test('musician cards render', async ({ page }) => {
    await page.goto('/')
    const cards = page.locator('#musicians .card')
    expect(await cards.count()).toBeGreaterThan(0)
})

test('musician social links have rel=noopener noreferrer', async ({ page }) => {
    await page.goto('/')
    const links = page.locator('#musicians a[href^="http"]')
    const count = await links.count()
    expect(count).toBeGreaterThan(0)
    for (let i = 0; i < count; i++) {
        const rel = await links.nth(i).getAttribute('rel')
        expect(rel).toContain('noopener')
        expect(rel).toContain('noreferrer')
    }
})

test('event cards render with calendar download links', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-01-01T12:00:00'))
    await page.goto('/')
    const cards = page.locator('#events .card[data-event-date]')
    expect(await cards.count()).toBeGreaterThan(0)
    const addToCalendar = cards
        .first()
        .getByRole('link', { name: /Add To Calendar/i })
    await expect(addToCalendar).toHaveAttribute('href', /\/events\/.+\.ics$/)
})

test('recurring events show only their next single occurrence', async ({
    page,
}) => {
    await page.clock.setFixedTime(new Date('2026-01-01T12:00:00'))
    await page.goto('/')
    const titles = await page
        .locator('#events .card[data-event-date]:not([hidden]) h3')
        .allTextContents()
    const baseTitles = titles.map((t) => t.replace(/^\{[A-Za-z]+\}\s*/, ''))
    expect(new Set(baseTitles).size).toBe(baseTitles.length)
    expect(baseTitles.length).toBeGreaterThanOrEqual(2)
})

test('event titles are prefixed with the month of their occurrence', async ({
    page,
}) => {
    await page.clock.setFixedTime(new Date('2026-01-01T12:00:00'))
    await page.goto('/')
    const titles = await page
        .locator('#events .card[data-event-date] h3')
        .allTextContents()
    // Month names come from Intl, matching EventCalendar's `month: 'long'`.
    // ("May" is only 3 letters, so a length-based check doesn't work.)
    const months = Array.from({ length: 12 }, (_, m) =>
        new Date(2026, m, 1).toLocaleDateString('en-US', { month: 'long' }),
    )
    for (const title of titles) {
        expect(months).toContain(title.split(' ')[0])
    }
})

test('event cards lay out in two columns on wide viewports', async ({
    page,
}) => {
    await page.clock.setFixedTime(new Date('2026-01-01T12:00:00'))
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/')
    const cards = page.locator('#events .card[data-event-date]:not([hidden])')
    const count = await cards.count()
    expect(count).toBeGreaterThanOrEqual(2)
    const firstBox = await cards.nth(0).boundingBox()
    const secondBox = await cards.nth(1).boundingBox()
    // Two cards side by side share the same row (similar y) rather than stacking.
    expect(Math.abs(firstBox.y - secondBox.y)).toBeLessThan(4)
    expect(secondBox.x).toBeGreaterThan(firstBox.x)
})

// ---------------------------------------------------------------------------
// Event visibility (clock-driven)
// ---------------------------------------------------------------------------

test('past events are hidden, future events visible', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-07-01T12:00:00'))
    await page.goto('/')
    await expect(
        page.locator('.card[data-event-date="2026-06-29"]'),
    ).toHaveAttribute('hidden', '')
})

test('shows no-events message when all events are in the past', async ({
    page,
}) => {
    await page.clock.setFixedTime(new Date('2030-01-01T12:00:00'))
    await page.goto('/')
    const cards = page.locator('#events .card[data-event-date]')
    const count = await cards.count()
    for (let i = 0; i < count; i++) {
        await expect(cards.nth(i)).toHaveAttribute('hidden', '')
    }
    await expect(page.locator('#no-events-message')).not.toHaveAttribute(
        'hidden',
        '',
    )
})

test('shows all events when all are in the future', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2020-01-01T12:00:00'))
    await page.goto('/')
    // Later occurrences of a recurring event stay hidden behind its next one
    const cards = page.locator(
        '#events .card[data-event-date]:not([data-event-series])',
    )
    const count = await cards.count()
    for (let i = 0; i < count; i++) {
        await expect(cards.nth(i)).not.toHaveAttribute('hidden', '')
    }
    await expect(page.locator('#no-events-message')).toHaveAttribute(
        'hidden',
        '',
    )
})

test('recurring event rolls to its next occurrence after the built one passes', async ({
    page,
}) => {
    await page.goto('/')
    const series = await page
        .locator('#events .card[data-event-series]')
        .first()
        .getAttribute('data-event-series')
    const occurrences = page.locator(
        `#events .card[data-event-series="${series}"]`,
    )
    const firstDate = await occurrences.first().getAttribute('data-event-date')
    const secondDate = await occurrences.nth(1).getAttribute('data-event-date')
    await page.clock.setFixedTime(new Date(`${secondDate}T12:00:00`))
    await page.goto('/')
    await expect(
        occurrences.and(page.locator(`[data-event-date="${firstDate}"]`)),
    ).toHaveAttribute('hidden', '')
    await expect(
        occurrences.and(page.locator(`[data-event-date="${secondDate}"]`)),
    ).not.toHaveAttribute('hidden', '')
})

// ---------------------------------------------------------------------------
// Static feeds
// ---------------------------------------------------------------------------

test('events.ics returns a valid calendar', async ({ request }) => {
    const response = await request.get('/events.ics')
    expect(response.ok()).toBeTruthy()
    expect(response.headers()['content-type']).toContain('text/calendar')
    const body = await response.text()
    expect(body).toContain('BEGIN:VCALENDAR')
    expect(body).toContain('END:VCALENDAR')
})

// ---------------------------------------------------------------------------
// Mobile rendering - 375px viewport
// ---------------------------------------------------------------------------

test('no horizontal scroll on home page at 375px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/')
    const overflow = await page.evaluate(
        () => document.scrollingElement.scrollWidth > window.innerWidth,
    )
    expect(overflow).toBe(false)
})

test('musician cards stack vertically at 375px (image above text)', async ({
    page,
}) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/')
    const card = page.locator('#musicians .card').first()
    const img = card.locator('img').first()
    const name = card.locator('.text-ink-bright').first()
    const imgBox = await img.boundingBox()
    const nameBox = await name.boundingBox()
    // Image bottom should be at or above the name top (stacked, not side-by-side)
    expect(imgBox.y + imgBox.height).toBeLessThanOrEqual(nameBox.y + 4)
})

test('musician card text does not overflow its container at 375px', async ({
    page,
}) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/')
    const cards = page.locator('#musicians .card')
    const count = await cards.count()
    for (let i = 0; i < count; i++) {
        const textContainer = cards.nth(i).locator('.min-w-0')
        const overflowing = await textContainer.evaluate(
            (el) => el.scrollWidth > el.clientWidth,
        )
        expect(overflowing, `musician card ${i} text overflows`).toBe(false)
    }
})

test('event cards do not overflow at 375px', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-01-01T12:00:00'))
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/')
    const cards = page.locator('#events .card[data-event-date]:not([hidden])')
    const count = await cards.count()
    for (let i = 0; i < count; i++) {
        const overflowing = await cards
            .nth(i)
            .evaluate((el) => el.scrollWidth > el.clientWidth)
        expect(overflowing, `event card ${i} overflows`).toBe(false)
    }
})

test('nav does not overflow at 375px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/')
    const nav = page.locator('nav')
    const overflowing = await nav.evaluate(
        (el) => el.scrollWidth > el.clientWidth,
    )
    expect(overflowing).toBe(false)
})

test('nav jacks use four distinct colors', async ({ page }) => {
    await page.goto('/')
    const classes = await page
        .locator('nav li .jack')
        .evaluateAll((els) => els.map((el) => el.className))
    expect(classes).toHaveLength(4)
    expect(new Set(classes).size).toBe(4)
})

test('contact page loads and marks its nav link current', async ({ page }) => {
    const response = await page.goto('/contact/')
    expect(response.status()).toBe(200)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Contact')
    await expect(
        page.locator('nav').getByRole('link', { name: /Contact/i }),
    ).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('form', { name: 'Contact' })).toBeVisible()
})

test('email signup input has an accessible name', async ({ page }) => {
    await page.goto('/')
    const input = page.locator('form#signup input[type="email"]')
    await expect(input).toBeVisible()
    await expect(page.getByRole('textbox', { name: /email/i })).toBeVisible()
})

test('email signup button uses the patch-in label', async ({ page }) => {
    await page.goto('/')
    await expect(
        page.locator('form#signup').getByRole('button', { name: /Patch In/i }),
    ).toBeVisible()
})

// ---------------------------------------------------------------------------
// Form submissions (Turnstile and the Worker's /api/* endpoints are stubbed)
// ---------------------------------------------------------------------------

// Stands in for Turnstile's api.js. Tokens are numbered and name the action,
// so a test can tell which widget issued one and that a retry got a fresh one.
const TURNSTILE_STUB = `
    let issued = 0
    let widget
    window.__challenges = 0
    const issue = () => {
        window.__challenges++
        setTimeout(() => widget.callback(widget.action + '-token-' + ++issued))
    }
    window.turnstile = {
        render: (_container, options) => {
            widget = options
            window.__appearance = options.appearance
            issue()
            return 'stub-widget'
        },
        reset: issue,
        remove: () => {},
    }
`

/**
 * Opens `path` with Turnstile stubbed and `endpoint` answering with each of
 * `statuses` in turn. Returns the submissions the endpoint received.
 */
async function openForm(page, path, endpoint, statuses) {
    const submissions = []
    await page.route('https://challenges.cloudflare.com/**', (route) =>
        route.fulfill({
            contentType: 'application/javascript',
            body: TURNSTILE_STUB,
        }),
    )
    await page.route(`**${endpoint}`, (route) => {
        const request = route.request()
        submissions.push({
            method: request.method(),
            fields: Object.fromEntries(
                new URLSearchParams(request.postData() ?? ''),
            ),
        })
        return route.fulfill({ status: statuses[submissions.length - 1] })
    })
    await page.goto(path)
    // Astro drops the ssr attribute once an island has hydrated
    await expect(page.locator('astro-island[ssr]')).toHaveCount(0)
    return submissions
}

test('contact form sends the message and confirms it', async ({ page }) => {
    const submissions = await openForm(page, '/contact/', '/api/contact', [200])
    const form = page.getByRole('form', { name: 'Contact' })
    const send = form.getByRole('button', { name: 'Send Message' })
    // No token until the visitor starts on the form
    await expect(send).toBeDisabled()

    await form.getByLabel('Name').fill('Wendy')
    await form.getByLabel('Email').fill('wendy@example.com')
    await form.getByLabel('Message').fill('Can I play the next jam?')
    await send.click()

    await expect(page.getByRole('status')).toContainText('Message received')
    await expect(form).toHaveCount(0)
    expect(submissions).toEqual([
        {
            method: 'POST',
            fields: {
                name: 'Wendy',
                email: 'wendy@example.com',
                message: 'Can I play the next jam?',
                [CONTACT_HONEYPOT_FIELD]: '',
                [SIGNUP_TURNSTILE_RESPONSE_FIELD]: `${CONTACT_TURNSTILE_ACTION}-token-1`,
            },
        },
    ])
})

test('contact form keeps the message after an error and can resend it', async ({
    page,
}) => {
    const submissions = await openForm(
        page,
        '/contact/',
        '/api/contact',
        [429, 500, 200],
    )
    const form = page.getByRole('form', { name: 'Contact' })
    const send = form.getByRole('button', { name: 'Send Message' })
    await form.getByLabel('Email').fill('wendy@example.com')
    await form.getByLabel('Message').fill('Can I play the next jam?')

    await send.click()
    await expect(form.getByRole('alert')).toContainText('Too many messages')
    await expect(form.getByLabel('Message')).toHaveValue(
        'Can I play the next jam?',
    )
    await send.click()
    await expect(form.getByRole('alert')).toContainText('Something went wrong')
    await send.click()
    await expect(page.getByRole('status')).toContainText('Message received')

    // Tokens are single use, so every attempt needs its own
    expect(
        submissions.map((s) => s.fields[SIGNUP_TURNSTILE_RESPONSE_FIELD]),
    ).toEqual([1, 2, 3].map((n) => `${CONTACT_TURNSTILE_ACTION}-token-${n}`))
})

test('email signup reports an error, then subscribes on retry', async ({
    page,
}) => {
    const submissions = await openForm(page, '/', '/api/signup', [500, 200])
    const form = page.locator('form#signup')
    const email = form.getByRole('textbox', { name: /email/i })
    const patchIn = form.getByRole('button', { name: 'Patch In' })
    await expect(patchIn).toBeDisabled()

    await email.fill('wendy@example.com')
    await patchIn.click()
    await expect(form).toContainText('Something went wrong')
    await expect(email).toHaveValue('wendy@example.com')

    await patchIn.click()
    await expect(form).toContainText('Thanks for signing up!')
    await expect(email).toHaveValue('')
    await expect(patchIn).toBeDisabled()
    // Hidden unless needed, and no new check once the signup went through
    expect(await page.evaluate(() => window.__appearance)).toBe(
        'interaction-only',
    )
    expect(await page.evaluate(() => window.__challenges)).toBe(2)

    // Starting over runs a fresh check
    await email.fill('walter@example.com')
    await expect(patchIn).toBeEnabled()
    expect(await page.evaluate(() => window.__challenges)).toBe(3)
    expect(submissions).toEqual(
        [1, 2].map((n) => ({
            method: 'POST',
            fields: {
                email: 'wendy@example.com',
                [SIGNUP_HONEYPOT_FIELD]: '',
                [SIGNUP_TURNSTILE_RESPONSE_FIELD]: `${SIGNUP_TURNSTILE_ACTION}-token-${n}`,
            },
        })),
    )
})

// ---------------------------------------------------------------------------
// Event permalinks and sharing
// ---------------------------------------------------------------------------

test('event cards link their title to the event permalink', async ({
    page,
}) => {
    await page.clock.setFixedTime(new Date('2026-01-01T12:00:00'))
    await page.goto('/')
    const card = page.locator('#events .card[data-event-date]').first()
    await expect(card.locator('h3 a')).toHaveAttribute(
        'href',
        /^\/events\/[^/]+\/$/,
    )
})

test('share button copies the event permalink when there is no share sheet', async ({
    page,
}) => {
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'share', { value: undefined })
        window.__copied = []
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: async (text) => window.__copied.push(text) },
        })
    })
    await page.clock.setFixedTime(new Date('2026-01-01T12:00:00'))
    await page.goto('/')
    const card = page
        .locator('#events .card[data-event-date]:not([hidden])')
        .first()
    const permalink = await card.locator('h3 a').getAttribute('href')
    // Located by attribute: the accessible name changes once it's clicked
    const share = card.locator('button[data-share-path]')
    await expect(share).toHaveText(/Share/)
    await share.click()
    await expect(share).toHaveText(/Link copied/)
    const copied = await page.evaluate(() => window.__copied)
    expect(copied).toEqual([new URL(permalink, page.url()).href])
})

test('event permalink page shows the event with link previews', async ({
    page,
}) => {
    await page.clock.setFixedTime(new Date('2026-01-01T12:00:00'))
    const response = await page.goto('/events/monthly-jam-recurring-jakes/')
    expect(response.status()).toBe(200)
    await expect(page.locator('h1')).toHaveText(/Open Jam at Jake's/)
    const visible = page.locator('.card[data-event-date]:not([hidden])')
    await expect(visible).toHaveCount(1)
    await expect(
        visible.getByRole('link', { name: /Add To Calendar/i }),
    ).toHaveAttribute('href', '/events/monthly-jam-recurring-jakes.ics')
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
        'content',
        /\/images\/uploads\/monthly_jam_jakes\.png$/,
    )
    await expect(
        page.locator('nav').getByRole('link', { name: /Events/i }),
    ).toHaveAttribute('href', '/#events')
})

test('event permalink page still shows a past event, marked as past', async ({
    page,
}) => {
    await page.clock.setFixedTime(new Date('2030-01-01T12:00:00'))
    await page.goto('/events/june-29-2026/')
    await expect(
        page.locator('.card[data-event-date]:not([hidden])'),
    ).toHaveCount(1)
    await expect(page.locator('#past-event-message')).toBeVisible()
    await expect(page.locator('#no-events-message')).toBeHidden()
})
