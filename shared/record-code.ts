// A code is the short name that a person types to find a customer, a vendor or a product. Core gives the rule of the
// short code (`@tinycld/core/shared/lib/short-code`)

import { deriveCode } from '@tinycld/core/shared/lib/short-code'
import { z } from 'zod'

export const MAX_CODE = 15

export const CODE_SHAPE =
    'A code is 2 to 15 capital letters, digits or dashes, and starts with a letter or digit.'
export const CODE_RESERVED = 'NEW cannot be a code.'
export const codeTakenMessage = (label: string, code: string) =>
    `Another ${label} has the code ${code}.`

// The segment of the address of a new record
const RESERVED = 'NEW'

/** A code as a person types it. Empty: the server makes one from the name. */
export const recordCodeSchema = z
    .string()
    .trim()
    // Before the capitals: `toUpperCase` makes ASCII letters of `ß`, of a ligature and of a dotless i
    .regex(/^(?:[A-Z0-9][A-Z0-9-]{1,14})?$/i, CODE_SHAPE)
    .toUpperCase()
    .refine(code => code !== RESERVED, CODE_RESERVED)

/** The code that a name suggests, or `fallback` when the name has no usable letters. */
export function codeBase(name: string, fallback: string) {
    const derived = deriveCode(name, { max: MAX_CODE })
    return derived === '' || derived === RESERVED ? fallback : derived
}

/** The start that `base` and its numbers up to `-999` share. */
export const codeStem = (base: string) => base.slice(0, MAX_CODE - '-999'.length)
