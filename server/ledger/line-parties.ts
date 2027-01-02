// The customer or vendor of a journal line. A line names at most one. The party is of the book of the line, and it is
// active when a write sets or changes it. No type of account asks for a party or refuses one, and a post asks nothing

import { type Change, reject, type Tx } from 'ferrobase:server'
import { OTHER_BOOK } from '@tinycld/books/shared/messages'
import { LINE_BOTH_PARTIES, linePartyInactive } from '@tinycld/books/shared/party-messages'
import { partiesById, partiesOfEntries } from './sql'

const PARTIES = ['customer', 'vendor'] as const
type Party = (typeof PARTIES)[number]

/** Only the post of such a document writes its lines, and an inactive party stops neither. */
const WRITTEN_BY_BOOKS = ['bill_payment', 'write_off']

interface Named {
    customer?: string | null
    vendor?: string | null
}

/** For a `before` hook: it reads no row. */
export function checkOneParty(line: Named) {
    // An empty choice is none: the database takes null for none, and no empty text
    line.customer ||= null
    line.vendor ||= null
    if (line.customer && line.vendor) {
        throw reject('line_party', LINE_BOTH_PARTIES, { field: 'vendor' })
    }
}

export interface LineParent {
    id: string
    doc_type: string
    replaces: string | null
}

const keyOf = (entry: string, party: Party, id: string) => `${entry}:${party}:${id}`

/** The parties that the lines of the replaced entries name. */
async function keptParties(db: Tx, replaced: readonly string[]) {
    const kept = new Set<string>()
    if (replaced.length === 0) return kept
    for (const line of await partiesOfEntries(db, JSON.stringify(replaced))) {
        for (const party of PARTIES) {
            const id = line[party]
            if (id) kept.add(keyOf(line.entry, party, id))
        }
    }
    return kept
}

/**
 * The checks of the parties of all lines of one write, with one read of all parties. It runs after the live check of the
 * writer, so a person with no right learns no name.
 */
export async function checkLineParties(
    db: Tx,
    parents: readonly LineParent[],
    changes: readonly Change<'books/journal_lines'>[]
) {
    const named = changes.flatMap(({ record, old }) => {
        if (record === null) return []
        return PARTIES.flatMap(party => {
            const id = record[party]
            if (!id) return []
            return [{ party, id, line: record, isSet: old?.[party] !== id }]
        })
    })
    if (named.length === 0) return

    const idsOf = (party: Party) =>
        JSON.stringify([...new Set(named.filter(one => one.party === party).map(one => one.id))])
    const found = await partiesById(db, { customers: idsOf('customer'), vendors: idsOf('vendor') })
    const rows = new Map(found.map(row => [`${row.party}:${row.id}`, row]))
    // A party that is not there passes: the relation refuses it
    const read = named.flatMap(one => {
        const row = rows.get(`${one.party}:${one.id}`)
        return row === undefined ? [] : [{ ...one, row }]
    })

    // All books first: the text of an inactive party has its name, which is a fact of its book
    for (const { party, line, row } of read) {
        if (row.book !== line.book) throw reject('book_link', OTHER_BOOK, { field: party })
    }

    const byId = new Map(parents.map(parent => [parent.id, parent]))
    const inactive = read.filter(({ line, row, isSet }) => {
        const docType = byId.get(line.entry)?.doc_type ?? ''
        return isSet && row.inactive === 1 && !WRITTEN_BY_BOOKS.includes(docType)
    })
    if (inactive.length === 0) return

    // A correction writes new lines: it keeps a party of the entry that it replaces, which the person did not choose
    const replacedBy = (entry: string) => byId.get(entry)?.replaces ?? ''
    const replaced = new Set(inactive.map(({ line }) => replacedBy(line.entry)).filter(Boolean))
    const kept = await keptParties(db, [...replaced])
    for (const { party, id, line, row } of inactive) {
        if (kept.has(keyOf(replacedBy(line.entry), party, id))) continue
        throw reject('party_inactive', linePartyInactive(row.name), { field: party })
    }
}
