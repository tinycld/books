// The shapes of the fields of a customer, a vendor and a contact. The server and the forms check them the same way

import { z } from 'zod'

export const ADDRESS_PARTS = ['line1', 'line2', 'city', 'region', 'postal_code', 'country'] as const

export type AddressPart = (typeof ADDRESS_PARTS)[number]

// In characters: `max` of zod counts the units of UTF-16
const part = z.string().refine(text => [...text].length <= 200)

const address = z.strictObject({
    line1: part,
    line2: part,
    city: part,
    region: part,
    postal_code: part,
    country: part,
} satisfies Record<AddressPart, z.ZodType>)

export const isAddress = (value: unknown) => address.safeParse(value).success

const email = z.email()

export const isEmail = (value: string) => email.safeParse(value).success

// A web address needs no scheme. A scheme other than these two can run code when a screen opens it
const website = /^(?:https?:\/\/)?[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+(?::\d+)?(?:[/?#]\S*)?$/iu

export const isWebsite = (value: string) => website.test(value)

/** The address to open. `my.app:8080` is a host, and with no scheme before it a screen would take `my.app` as one. */
export const websiteHref = (value: string) =>
    /^https?:\/\//i.test(value) ? value : `https://${value}`
