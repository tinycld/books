// What holds an account: nothing that holds one lets it go. Each later area adds its records here

import type { Address, Tx } from 'ferrobase:server'
import { accountDeleteLinesMessage } from '@tinycld/books/shared/account-messages'

export interface AccountUse {
    collection: Address
    /** The refusal of the delete when one record names the account, and when more do */
    one: string
    many: (count: number) => string
    count: (db: Tx, account: string) => Promise<number>
}

// A raw read, because `db.aggregate` cannot name an index, and with old statistics it can read each line (G215). It
// reads past the rules, which a hook does too, and gives a count only
export async function countLines(db: Tx, account: string) {
    const [found] = await db.sql<{ lines: number }>`
        SELECT count(*) AS "lines" FROM "books_journal_lines" INDEXED BY "ix_books_journal_lines:account,date"
        WHERE "account" = ${account}`
    return found?.lines ?? 0
}

// The order is the order of the refusals
export const accountUses: readonly AccountUse[] = [
    {
        collection: 'books/journal_lines',
        one: accountDeleteLinesMessage(1),
        many: accountDeleteLinesMessage,
        count: countLines,
    },
]
