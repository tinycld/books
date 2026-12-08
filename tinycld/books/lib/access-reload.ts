import { log } from '@tinycld/core/lib/logger'
import type { BooksLevel } from './access'
import { messageOnlyRefusal } from './refusal'

type AccessRows = {
    reload: () => Promise<unknown>
    get: (id: string) => { level: string } | undefined
}

// books_access's change signal comes only after its coalescing window, so an access write
// reloads the row itself, to show the new level at once and to report a refresh that fails.
// A reload cut short by a concurrent sync run resolves with no data, so when the write went
// through (`expected` is set) the row must show the expected level; one more reload covers a
// cut-short first attempt. Returns the refresh failure, already logged, or null.
export async function reloadAccessRow(
    accessCollection: AccessRows,
    accessId: string,
    expected: BooksLevel | null
): Promise<unknown> {
    const shows = () => accessCollection.get(accessId)?.level === expected
    let failure: unknown = null
    try {
        await accessCollection.reload()
        if (expected !== null && !shows()) {
            await accessCollection.reload()
            if (!shows()) {
                failure = new Error('books_access reload did not return the saved level')
            }
        }
    } catch (error) {
        failure = error
    }
    if (failure) log.error('books.access', failure)
    return failure
}

// A refusal shows on the row; the default mutation handler would add a toast and a Sentry
// event for an expected one. Any other failure is unexpected, so it is logged.
export function logUnlessRefusal(error: unknown) {
    if (messageOnlyRefusal(error) === null) log.error('books.access', error)
}
