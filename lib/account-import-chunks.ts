// The rows of a file as the arguments of `books.importAccounts`: each with an id of its own, the id of its parent, in
// calls of the limit of one write. The rows come parents first, so a parent is in the same call or in one before
import type { ImportRow } from '../shared/account-import'
import { type ExistingAccount, foldName } from '../shared/account-import-resolve'

export const PARENT_MISSING = 'The parent account could not be found. Go back and check the file.'

export class ParentMissing extends Error {
    constructor(readonly row: ImportRow) {
        super(PARENT_MISSING)
    }
}

// Existing accounts by folded full path, so the parent path of a row finds its id
function existingIds(existing: readonly ExistingAccount[]) {
    const byId = new Map(existing.map(account => [account.id, account]))
    const pathOf = (account: ExistingAccount) => {
        const names = [account.name]
        const seen = new Set([account.id])
        let parent = byId.get(account.parent)
        while (parent && !seen.has(parent.id)) {
            names.unshift(parent.name)
            seen.add(parent.id)
            parent = byId.get(parent.parent)
        }
        return names.join(':')
    }
    return new Map(existing.map(account => [foldName(pathOf(account)), account.id]))
}

function accountOf(row: ImportRow, id: string, parent: string | null) {
    const { name, number, type, detail_type, description, inactive } = row
    return { id, parent, name, number, type, detail_type, description, inactive }
}

/**
 * The id of the account of each line of one file, the same at each ask: a second call after a lost answer has the ids of
 * the first, and the server then answers as it did. A new file or a new mapping of the columns needs new ids.
 */
export function rowIds(makeId: () => string) {
    const ids = new Map<number, string>()
    return ({ line }: ImportRow) => {
        const id = ids.get(line) ?? makeId()
        ids.set(line, id)
        return id
    }
}

interface SentRows {
    /** The rows of the first run of the file */
    total: number
    /** The ids that a call had */
    sent: ReadonlySet<string>
    /** The ids of the calls with an answer, which the list of accounts can lack for a moment */
    answered: ReadonlySet<string>
    /** The ids of the list of accounts: a call with a lost answer can have saved its rows */
    present: ReadonlySet<string>
}

export function importOutcome({ total, sent, answered, present }: SentRows) {
    const created = [...sent].filter(id => answered.has(id) || present.has(id)).length
    return { created, isComplete: total > 0 && created === total }
}

export function importChunks(
    rows: readonly ImportRow[],
    existing: readonly ExistingAccount[],
    idOf: (row: ImportRow) => string,
    size: number
) {
    const ids = existingIds(existing)
    const all = rows.map(row => {
        const parent = row.parentPath === '' ? null : ids.get(foldName(row.parentPath))
        if (parent === undefined) throw new ParentMissing(row)
        const id = idOf(row)
        const path = row.parentPath === '' ? row.name : `${row.parentPath}:${row.name}`
        ids.set(foldName(path), id)
        return { line: row.line, account: accountOf(row, id, parent) }
    })
    const chunks: (typeof all)[] = []
    for (let at = 0; at < all.length; at += size) chunks.push(all.slice(at, at + size))
    return chunks
}
