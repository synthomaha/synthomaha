export async function GET() {
    const body = `# SynthOmaha

> Community hub for electronic, modular, ambient, and experimental music in Omaha, Nebraska. Musician profiles, event calendar, and email list.

## Pages

- [SynthOmaha](https://synthomaha.net/): Home page with about section, upcoming events, musician profiles, and email signup.
- [Contact](https://synthomaha.net/contact/): Contact form for messages to the organizers.

This file is advertised via an HTTP \`Link: </llms.txt>; rel="service-doc"\` response header.
`
    return new Response(body, {
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    })
}
