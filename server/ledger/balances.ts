// The derived rows of a posted entry: one month row for each account, and one total for each account

import { newId, reject, type Tx } from 'ferrobase:server'
import { monthOf } from '@tinycld/books/shared/days'
import * as messages from '@tinycld/books/shared/messages'
import { formatMinor, MAX_TOTAL } from '@tinycld/books/shared/money'
import { idPrefix } from './id-prefix'
import { addToMonths, addToTotals, firstOverflow } from './sql'

export interface BalanceInput {
    entry: string
    book: string
    day: string
    currency: string
}

/** Adds the lines of the entry, which have their amounts for good. In the transaction of the caller. */
export async function applyToBalances(
    tx: Tx,
    { entry, book, day, currency }: BalanceInput
): Promise<void> {
    const period = monthOf(day)
    const over = await firstOverflow(tx, { entry, period })
    if (over !== undefined) {
        const most = formatMinor(MAX_TOTAL)
        throw reject('post_overflow', messages.balanceOverflowMessage(over.name, period, most))
    }
    const rows = { entry, book, currency }
    const month = { period, monthStart: `${period}-01`, prefix: idPrefix(newId()) }
    await addToMonths(tx, { ...rows, ...month })
    await addToTotals(tx, { ...rows, prefix: idPrefix(newId()) })
}
