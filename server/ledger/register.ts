// The sums that a register starts from. The register holds a part of the lines of an account, so it cannot add them up.
// They are read as the caller, so a person with no access gets nothing, and in one view of the data

import { type Read, reject, rpc, type UserReadDb } from 'ferrobase:server'
import { isDay, monthOf } from '@tinycld/books/shared/days'
import { REQUEST_NOT_VALID } from '@tinycld/books/shared/messages'
import { z } from 'zod'
import { noAccess } from '../access/level'

const day = z.string().refine(isDay)
const args = z.object({
    account: z.string().regex(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/),
    from: day,
    to: day,
})

/**
 * Debits less credits of the posted lines of `account` before `date`, with the lines of `date` itself when `upTo` is
 * true: the month rows before its month, and the lines of its month. Each filter is also the second argument of
 * `read.table`, which keeps the index.
 */
function sumBefore(read: Read, account: string, date: string, upTo: boolean) {
    const month = monthOf(date)
    const first = `${month}-01`
    const b = read.alias('b')
    const l = read.alias('l')
    const months = read.table('books/account_balances', {
        account: { _eq: account },
        period: { _lt: month },
    })
    const lines = read.table('books/journal_lines', {
        account: { _eq: account },
        posted: { _eq: true },
        date: upTo ? { _gte: first, _lte: date } : { _gte: first, _lt: date },
    })
    // No sum passes 2^53: a CHECK holds the totals of each account below it
    return read.sql`(
        (SELECT coalesce(sum(${b}.debit_total - ${b}.credit_total), 0) FROM ${months} AS ${b})
        + (SELECT coalesce(sum(${l}.debit - ${l}.credit), 0) FROM ${lines} AS ${l}))`
}

async function sums(db: UserReadDb, { account, from, to }: z.output<typeof args>) {
    return db.read(async read => {
        const a = read.alias('a')
        const accounts = read.table('books/accounts', { id: { _eq: account } })
        // An account that is not there gives the answer of a book that the caller cannot read
        const [found] = await read.all<{ found: number }>(
            read.sql`SELECT 1 AS found FROM ${accounts} AS ${a}`
        )
        if (found === undefined) throw noAccess()
        const [row] = await read.all<{ opening: string; ending: string }>(
            // Text: a number of JavaScript is wrong above 2^53
            read.sql`SELECT CAST(${sumBefore(read, account, from, false)} AS TEXT) AS opening,
                CAST(${sumBefore(read, account, to, true)} AS TEXT) AS ending`
        )
        if (row === undefined) throw noAccess()
        return row
    })
}

export const registerStart = rpc.define(
    'books.registerStart',
    async (given: z.input<typeof args>, ctx) => {
        const parsed = args.safeParse(given)
        if (!parsed.success) throw reject('bad_arguments', REQUEST_NOT_VALID)
        return sums(ctx.db, parsed.data)
    },
    { scope: 'read' }
)
