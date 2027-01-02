// The opening balances of a book: one entry with the origin `opening_balance` that is not void, with one line for each
// account of the balance sheet. `opening_key` holds the book of that entry, and its unique index is the backstop. A draft
// that replaces the entry has no key: its post takes the key from the original

import { reject, type Tx } from 'ferrobase:server'
import * as messages from '@tinycld/books/shared/messages'
import { entryName } from './entry-name'
import { firstBadOpeningLine, openingOf } from './sql'

interface Opening {
    id: string
    book: string
    origin: string
    replaces: string | null
}

/** The key of an entry that is not void. The key of an entry of another origin is always null. */
export const openingKeyOf = ({ book, origin }: { book: string; origin: string }) =>
    origin === 'opening_balance' ? book : null

/** Refuses a second opening entry. The entry that this one replaces is not a second one. */
export async function checkOpening(tx: Tx, entry: Opening) {
    if (entry.origin !== 'opening_balance') return
    const other = await openingOf(tx, entry.book)
    if (other === undefined || other.id === entry.id || other.id === entry.replaces) return
    const name = other.number ? entryName(other) : messages.A_SAVED_DRAFT
    throw reject('opening_exists', messages.openingExistsMessage(name))
}

export async function checkOpeningLines(tx: Tx, entry: Pick<Opening, 'id' | 'origin'>) {
    if (entry.origin !== 'opening_balance') return
    const bad = await firstBadOpeningLine(tx, entry.id)
    if (bad === undefined) return
    const say = {
        repeated: messages.openingRepeatedMessage,
        profit_and_loss: messages.openingProfitAndLossMessage,
        party: messages.openingPartyMessage,
    }[bad.kind]
    throw reject('opening_line', say(bad.n, bad.name), { field: `lines.${bad.n - 1}` })
}
