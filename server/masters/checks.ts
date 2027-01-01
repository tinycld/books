// The checks that a customer, a vendor and a contact share

import { reject } from 'ferrobase:server'
import { FIELD_FIXED, OTHER_BOOK } from '@tinycld/books/shared/messages'
import { hasVisibleText } from '@tinycld/books/shared/name-keys'
import { isAddress, isEmail, isWebsite } from '@tinycld/books/shared/party-fields'
import {
    ADDRESS_SHAPE,
    EMAIL_INVALID,
    NAME_REQUIRED,
    WEBSITE_INVALID,
} from '@tinycld/books/shared/party-messages'

export const refuse = (field: string, message: string) =>
    reject('party_invalid', message, { field })

export const otherBook = (field: string) => reject('book_link', OTHER_BOOK, { field })

/** The name with no blanks at its ends. `required` of the schema permits a name that nobody sees. */
export function requireName(field: string, name: string, invalid = refuse) {
    const trimmed = name.trim()
    if (!hasVisibleText(trimmed)) throw invalid(field, NAME_REQUIRED)
    return trimmed
}

export function checkEmail(record: { email?: string | null }) {
    if (!record.email) return
    record.email = record.email.trim()
    if (record.email !== '' && !isEmail(record.email)) throw refuse('email', EMAIL_INVALID)
}

export function checkWebsite(record: { website?: string | null }) {
    if (!record.website) return
    record.website = record.website.trim()
    if (record.website !== '' && !isWebsite(record.website)) {
        throw refuse('website', WEBSITE_INVALID)
    }
}

export function checkAddress(field: string, value: unknown) {
    if (value !== null && value !== undefined && !isAddress(value)) {
        throw refuse(field, ADDRESS_SHAPE)
    }
}

/** A record stays in its book: its links and its keys are of that book. */
export function keepBook(record: { book: string }, old: { book: string }) {
    if (record.book !== old.book) throw reject('field_fixed', FIELD_FIXED, { field: 'book' })
}
