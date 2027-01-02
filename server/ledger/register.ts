// The sums that a register starts from. The register holds a part of the lines of an account, so it cannot add them up.
// They are read with full authority, past the rules, after the live access check of the book of the account

import { type RpcContext, reject, rpc } from 'ferrobase:server'
import { isDay, monthOf } from '@tinycld/books/shared/days'
import { REQUEST_NOT_VALID } from '@tinycld/books/shared/messages'
import { z } from 'zod'
import { noAccess, requireBook } from '../access/level'
import { registerSums } from './sql'

const day = z.string().refine(isDay)
const args = z.object({
    account: z.string().regex(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/),
    from: day,
    to: day,
})

const bound = (date: string) => {
    const month = monthOf(date)
    return { month, first: `${month}-01`, date }
}

async function sums(ctx: RpcContext, { account, from, to }: z.output<typeof args>) {
    const { db } = ctx.admin
    const found = await db.get('books/accounts', account, { fields: ['book'] })
    // An account that is not there gives the answer of a book that the caller cannot read
    if (found === null) throw noAccess()
    await requireBook(ctx, found.book, 'read')
    return registerSums(db, account, bound(from), bound(to))
}

export const registerStart = rpc.define(
    'books.registerStart',
    async (given: z.input<typeof args>, ctx) => {
        const parsed = args.safeParse(given)
        if (!parsed.success) throw reject('bad_arguments', REQUEST_NOT_VALID)
        return sums(ctx, parsed.data)
    },
    { scope: 'read' }
)
