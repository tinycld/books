// `books.importAccounts`: the accounts of a file in one write with the rules of the caller. One refused row saves none,
// and the answer names each refused row

import { type FerrobaseError, reject, rpc, type UserDb } from 'ferrobase:server'
import {
    ACCOUNT_NAME_TAKEN,
    ACCOUNT_NUMBER_TAKEN,
    accountTypeMessage,
} from '@tinycld/books/shared/account-messages'
import { accountTypeDef } from '@tinycld/books/shared/account-types'
import { z } from 'zod'
import { requireBook } from '../access/level'

// One write logs one entry for each account, and about 200 rows are the limit of one write (G199)
export const MAX_IMPORT_ROWS = 200

const accountRow = z.object({
    id: z.string().min(1),
    parent: z.string().nullable().default(null),
    name: z.string(),
    number: z.string().default(''),
    type: z.string(),
    detail_type: z.string(),
    description: z.string().default(''),
    inactive: z.boolean().default(false),
})

const importArgs = z.object({
    book: z.string().min(1),
    rows: z.array(accountRow).min(1).max(MAX_IMPORT_ROWS),
})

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

async function takenProblem(tx: UserDb, book: string, { number }: Row) {
    if (number !== '') {
        const found = await tx.find('books/accounts', {
            where: { book: { _eq: book }, number: { _eq: number } },
            fields: ['book'],
            limit: 1,
        })
        if (found.length > 0) return { field: 'number', message: ACCOUNT_NUMBER_TAKEN }
    }
    return { field: 'name', message: ACCOUNT_NAME_TAKEN }
}

// A refusal of one row. Each other error ends the call
async function problemOf(tx: UserDb, book: string, row: Row, error: unknown) {
    const { code, field, message } = error as FerrobaseError
    if (code === 'conflict') return takenProblem(tx, book, row)
    if (code === 'rejected') return { field: field ?? '', message }
    throw error
}

const ROLLBACK = new Error('a row of the import is refused')

export const importAccounts = rpc.define(
    'books.importAccounts',
    async (args: { book: string; rows: z.input<typeof accountRow>[] }, ctx) => {
        const parsed = importArgs.safeParse(args)
        if (!parsed.success) throw reject('bad_arguments', 'These accounts cannot be imported.')
        const { book, rows } = parsed.data
        // Before the first row: a reader gets one refusal, and not one for each row
        await requireBook(ctx, book, 'write')
        const problems: ImportProblem[] = []
        try {
            await ctx.db.transaction(async tx => {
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
                        const message = accountTypeMessage(row.type)
                        problems.push({ row: index, field: 'type', message })
                        continue
                    }
                    try {
                        await tx.create('books/accounts', { ...row, book }, { record: false })
                    } catch (error) {
                        failed.add(row.id)
                        problems.push({ row: index, ...(await problemOf(tx, book, row, error)) })
                    }
                }
                if (problems.length > 0) throw ROLLBACK
            })
        } catch (error) {
            if (error !== ROLLBACK) throw error
        }
        problems.sort((a, b) => a.row - b.row)
        const result: ImportResult = { created: problems.length ? 0 : rows.length, problems }
        return result
    }
)
