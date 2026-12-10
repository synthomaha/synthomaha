// Shared between the contact form (client) and the Worker's /api/contact
// handler, so the two cannot drift apart. Keep this module free of server-only
// imports: it ships in the client bundle.

/** Turnstile action the widget is rendered with and Siteverify must report. */
export const CONTACT_TURNSTILE_ACTION = 'contact'

/**
 * Honeypot input name. Not a name browsers or password managers autofill, so
 * real visitors never fill it by accident and get silently dropped.
 */
export const CONTACT_HONEYPOT_FIELD = 'hp_contact_check'

// The form's maxlength attributes come from these.
export const MAX_CONTACT_NAME = 120
export const MAX_CONTACT_EMAIL = 254
export const MAX_CONTACT_MESSAGE = 2000
