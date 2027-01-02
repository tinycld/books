// What a refused or lost write of an entry says
import { FerrobaseError } from '@ferrobase/client'
import { UNKNOWN_OUTCOME_MESSAGE } from '@tinycld/core/client/lib/errors'

export const OFFLINE_TEXT = 'You are offline. Try again when you have a connection.'
export const ENTRY_LOAD_FAILED =
    'Books could not load this entry. Check your connection, then try again.'
/** For a form with text that the server does not have: nothing keeps it after a reload */
export const NOT_SAVED_TEXT =
    'The draft is not saved: you are offline. What you typed stays on this device until you close or reload the app. Try again when you have a connection.'

/** `message` is the text for any other error. */
export function failureOf(error: unknown, message: string) {
    if (!(error instanceof FerrobaseError)) return { reason: '', field: undefined, message }
    const { code, reason, field } = error
    if (code === 'offline') return { reason: code, field, message: OFFLINE_TEXT }
    if (code === 'unknown_outcome') {
        return { reason: code, field, message: UNKNOWN_OUTCOME_MESSAGE }
    }
    return { reason: reason ?? code, field, message: error.message || message }
}
