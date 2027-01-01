// What holds an account: nothing that holds one lets it go. Each later area adds its records here

import type { Address, AggregateDb } from 'ferrobase:server'
import { accountDeleteLinesMessage } from '@tinycld/books/shared/account-messages'

export interface AccountUse {
    collection: Address
    /** The refusal of the delete when one record names the account, and when more do */
    one: string
    many: (count: number) => string
    count: (db: AggregateDb, account: string) => Promise<number>
}

export async function countLines(db: AggregateDb, account: string) {
    const [found] = await db.aggregate('books/journal_lines', {
        where: { account: { _eq: account } },
        measures: [{ fn: 'count', as: 'count' }],
    })
    return Number(found?.values.count ?? 0)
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
