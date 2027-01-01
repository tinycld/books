import { reject, rpc } from 'ferrobase:server'
import { z } from 'zod'
import { COPY_KINDS } from './access/copy'
import { makeBook, type NewBook, removeBook } from './access/lifecycle'
import { postEntry } from './ledger/post'

// The types of the functions that a client calls come from the exports of this file
export { importAccounts } from './ledger/import'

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

function parsed<T>(schema: z.ZodType<T>, args: unknown): T {
    const result = schema.safeParse(args)
    if (!result.success) throw reject('bad_arguments', 'The book cannot be changed.')
    return result.data
}

const postArgs = z.object({
    id: z.string().regex(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/),
    revision: z.number().int().min(0),
})

export const postJournalEntry = rpc.define(
    'books.postEntry',
    async (args: z.input<typeof postArgs>, ctx) => {
        const { id, revision } = parsed(postArgs, args)
        return ctx.admin.db.transaction(tx => postEntry(tx, { entry: id, revision }))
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
