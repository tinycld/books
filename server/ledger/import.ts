// `books.importAccounts`: the accounts of one call in one write, for a person with the right to write in the book. One
// refused row saves none, and the answer names each refused row. A second call with the same ids answers as the first

import { type FerrobaseError, type RpcContext, reject, rpc, type Tx } from 'ferrobase:server'
import { accountTypeMessage } from '@tinycld/books/shared/account-messages'
import { accountTypeDef } from '@tinycld/books/shared/account-types'
import { MAX_IMPORT_ROWS } from '@tinycld/books/shared/csv'
import { auditEvent, viaOf } from '@tinycld/core/server/audit'
import { z } from 'zod'
import { requireBookWrite } from '../access/level'

// A ULID, as `newId` makes it
const id = z.string().regex(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/)

const accountRow = z.object({
    id,
    parent: id.nullable().default(null),
    name: z.string(),
    number: z.string().default(''),
    type: z.string(),
    detail_type: z.string(),
    description: z.string().default(''),
    inactive: z.boolean().default(false),
})

const importArgs = z.object({
    book: z.string().min(1),
    rows: z
        .array(accountRow)
        .min(1)
        .max(MAX_IMPORT_ROWS)
        .refine(rows => new Set(rows.map(row => row.id)).size === rows.length),
})

const refusedArguments = () => reject('bad_arguments', 'These accounts cannot be imported.')

type Writer = Pick<RpcContext, 'user' | 'session'>

type Row = z.infer<typeof accountRow>

export interface ImportProblem {
    /** The index of the row in the call, from 0 */
    row: number
    field: string
    message: string
}

export interface ImportResult {
    created: number
    problems: ImportProblem[]
}

const PARENT_ROW_FAILED = 'The parent row has an error.'

// A row of the call that is the parent of others is made before them. A loop in the file ends the walk, and the hook
// of the accounts refuses it
function parentsFirst(rows: Row[]) {
    const byId = new Map(rows.map(row => [row.id, row]))
    const ordered = new Set<Row>()
    const seen = new Set<Row>()
    const take = (row: Row) => {
        if (seen.has(row)) return
        seen.add(row)
        const parent = row.parent ? byId.get(row.parent) : undefined
        if (parent) take(parent)
        ordered.add(row)
    }
    rows.forEach(take)
    return [...ordered]
}

// A refusal of one row. Each other error ends the call
function problemOf(error: unknown) {
    const { code, field, message } = error as FerrobaseError
    if (code === 'rejected') return { field: field ?? '', message }
    // The hooks refuse a taken name and number, so this is the id of a row of another book. No word on where it is
    if (code === 'conflict') throw refusedArguments()
    throw error
}

// The server takes at most 100 values in one list of a filter
const MOST_IN_LIST = 100

async function countSaved(tx: Tx, book: string, rows: Row[]) {
    let saved = 0
    for (let at = 0; at < rows.length; at += MOST_IN_LIST) {
        const ids = rows.slice(at, at + MOST_IN_LIST).map(row => row.id)
        const found = await tx.find('books/accounts', {
            where: { book: { _eq: book }, id: { _in: ids } },
            fields: ['book'],
            limit: MOST_IN_LIST,
        })
        saved += found.length
    }
    return saved
}

/** Makes each row, and gives the problem of each refused one. */
async function createRows(tx: Tx, book: string, rows: Row[]) {
    const problems: ImportProblem[] = []
    const failed = new Set<string>()
    for (const row of parentsFirst(rows)) {
        const index = rows.indexOf(row)
        if (row.parent && failed.has(row.parent)) {
            failed.add(row.id)
            problems.push({ row: index, field: 'parent', message: PARENT_ROW_FAILED })
            continue
        }
        // The schema refuses an unknown type before the hooks, with a text for a programmer
        if (!accountTypeDef(row.type)) {
            failed.add(row.id)
            problems.push({ row: index, field: 'type', message: accountTypeMessage(row.type) })
            continue
        }
        try {
            await tx.create('books/accounts', { ...row, book }, { record: false })
        } catch (error) {
            failed.add(row.id)
            problems.push({ row: index, ...problemOf(error) })
        }
    }
    return problems.sort((a, b) => a.row - b.row)
}

// The one entry that names the book: each account has its own entry too
async function logImport(tx: Tx, { user, session }: Writer, book: string, accounts: number) {
    const found = await tx.get('books/books', book, { fields: ['name'] })
    await auditEvent(tx, {
        key: null,
        verb: 'books.accounts_imported',
        resourceType: 'books/books',
        resourceId: book,
        label: found?.name,
        actor: user.id,
        via: viaOf(session),
        metadata: { book, accounts },
    })
}

class Refused extends Error {
    readonly problems: ImportProblem[]

    // No parameter property: Node reads this file as it is, in the check of the sources of the reports
    constructor(problems: ImportProblem[]) {
        super('a row of the import is refused')
        this.problems = problems
    }
}

export const importAccounts = rpc.define(
    'books.importAccounts',
    async (args: { book: string; rows: z.input<typeof accountRow>[] }, ctx) => {
        const parsed = importArgs.safeParse(args)
        if (!parsed.success) throw refusedArguments()
        const { book, rows } = parsed.data
        const done: ImportResult = { created: rows.length, problems: [] }
        try {
            // Full authority, so the access is asked one time and not for each row. This skips the create rule, the
            // package guard and the live check of `live.ts`: `requireBookWrite` on `tx` does their work, on the rows of
            // now. The checks of each row, and its log entry, run for each authority. zod keeps only the fields that a
            // client writes, and `book` is the book that the check asked
            await ctx.admin.db.transaction(async tx => {
                await requireBookWrite({ user: ctx.user, admin: { db: tx } }, book)
                // A call after a lost answer: its rows are there
                const saved = await countSaved(tx, book, rows)
                if (saved === rows.length) return
                if (saved > 0) throw refusedArguments()
                const problems = await createRows(tx, book, rows)
                if (problems.length > 0) throw new Refused(problems)
                await logImport(tx, ctx, book, rows.length)
            })
        } catch (error) {
            if (!(error instanceof Refused)) throw error
            const refused: ImportResult = { created: 0, problems: error.problems }
            return refused
        }
        return done
    }
)
