import { reject, rpc } from 'ferrobase:server'
import { REQUEST_NOT_VALID } from '@tinycld/books/shared/messages'
import { viaOf } from '@tinycld/core/server/audit'
import { z } from 'zod'
import { COPY_KINDS } from './access/copy'
import { requireBook, requireBookWrite } from './access/level'
import { makeBook, type NewBook, removeBook } from './access/lifecycle'
import { ensureAccount } from './ledger/ensure-account'
import { postEntry } from './ledger/post'
import { startRepair } from './ledger/repair'
import { reverseEntry } from './ledger/reverse'
import { voidEntry } from './ledger/void'
import { balanceOfParty } from './masters/balances'

// The types of the functions that a client calls come from the exports of this file
export { importAccounts } from './ledger/import'
export { registerStart } from './ledger/register'

const newBookArgs = z.object({
    id: z.string().min(1),
    // A `before` hook refuses a blank name, on the field
    name: z.string(),
    slug: z.string(),
    defaultLevel: z.enum(['none', 'read_only', 'bookkeeper']),
    copyFrom: z.string().optional(),
    copyKinds: z.array(z.enum(COPY_KINDS)).max(COPY_KINDS.length).default([]),
})

const bookArgs = z.object({ id: z.string().min(1) })

function parsed<T>(
    schema: z.ZodType<T>,
    args: unknown,
    refusal = 'The book cannot be changed.'
): T {
    const result = schema.safeParse(args)
    if (!result.success) throw reject('bad_arguments', refusal)
    return result.data
}

const ulid = z.string().regex(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/)

const postArgs = z.object({
    id: ulid,
    revision: z.number().int().min(0),
})

const voidArgs = z.object({ id: ulid })

const reverseArgs = z.object({
    id: ulid,
    newId: ulid,
    date: z.string(),
    memo: z.string().max(4000).optional(),
})

// The rules give no user a status or a stamp, so the post writes with full authority. `requireBook` on `tx` protects the
// book
export const postJournalEntry = rpc.define(
    'books.postEntry',
    async (args: z.input<typeof postArgs>, ctx) => {
        const { id, revision } = parsed(postArgs, args, REQUEST_NOT_VALID)
        const via = viaOf(ctx.session)
        return ctx.admin.db.transaction(tx =>
            postEntry(tx, { entry: id, revision, actor: ctx.user.id, now: Date.now(), via })
        )
    }
)

export const voidJournalEntry = rpc.define(
    'books.voidEntry',
    async (args: z.input<typeof voidArgs>, ctx) => {
        const { id } = parsed(voidArgs, args, REQUEST_NOT_VALID)
        const via = viaOf(ctx.session)
        return ctx.admin.db.transaction(tx =>
            voidEntry(tx, { entry: id, actor: ctx.user.id, now: Date.now(), via })
        )
    }
)

export const reverseJournalEntry = rpc.define(
    'books.reverseEntry',
    async (args: z.input<typeof reverseArgs>, ctx) => {
        const { id, ...reversal } = parsed(reverseArgs, args, REQUEST_NOT_VALID)
        const via = viaOf(ctx.session)
        return ctx.admin.db.transaction(tx =>
            reverseEntry(tx, {
                ...reversal,
                entry: id,
                origin: 'reversal',
                actor: ctx.user.id,
                now: Date.now(),
                via,
            })
        )
    }
)

const rebuildArgs = z.object({ book: ulid })

// It writes the run and its job. The rows that the job repairs have no rule for a write, so it has full authority, and
// `startRepair` asks for an admin of the book on `tx`
export const rebuildBalances = rpc.define(
    'books.rebuildBalances',
    async (args: z.input<typeof rebuildArgs>, ctx) => {
        const { book } = parsed(rebuildArgs, args, REQUEST_NOT_VALID)
        return ctx.admin.db.transaction(tx =>
            startRepair(tx, { book, actor: ctx.user.id, now: Date.now() })
        )
    }
)

const balanceArgs = z.object({ book: ulid, party: z.enum(['customer', 'vendor']), id: ulid })

// It writes nothing. Full authority, as the sum names its index, which no read of records can: `requireBook` on `tx`
// protects the book, and the statement takes only the lines of that book
export const partyBalance = rpc.define(
    'books.partyBalance',
    async (args: z.input<typeof balanceArgs>, ctx) => {
        const { book, party, id } = parsed(balanceArgs, args, REQUEST_NOT_VALID)
        return ctx.admin.db.transaction(async tx => {
            await requireBook({ user: ctx.user, admin: { db: tx } }, book, 'read')
            // Debits less credits: a screen reads it with `amountOfText` and the type of the accounts of the party
            return { net: await balanceOfParty(tx, party, { book, id }) }
        })
    }
)

const equityArgs = z.object({ book: ulid })

// The account that takes the difference of the opening balances. The screen of the opening balances asks for it before
// it saves the first line on it. Full authority, as the numbers of the accounts of Books need a read of the whole chart:
// `requireBookWrite` on `tx` protects the book. The account has its own entry of the log, with the caller
export const openingEquityAccount = rpc.define(
    'books.openingEquityAccount',
    async (args: z.input<typeof equityArgs>, ctx) => {
        const { book } = parsed(equityArgs, args, REQUEST_NOT_VALID)
        return ctx.admin.db.transaction(async tx => {
            await requireBookWrite({ user: ctx.user, admin: { db: tx } }, book)
            return { account: await ensureAccount(tx, book, 'opening_balance_equity') }
        })
    }
)

// Both write with full authority, after the check of the live rows in the same transaction

export const createBook = rpc.define(
    'books.createBook',
    async (args: Omit<NewBook, 'copyKinds'> & { copyKinds?: NewBook['copyKinds'] }, ctx) => {
        const book = parsed(newBookArgs, args)
        return ctx.admin.db.transaction(db => makeBook(db, ctx, book))
    }
)

export const deleteBook = rpc.define('books.deleteBook', async (args: { id: string }, ctx) => {
    const { id } = parsed(bookArgs, args)
    await ctx.admin.db.transaction(db => removeBook(db, ctx, id))
})
