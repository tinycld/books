// The code of a customer, of a vendor and of a product: the one that a person typed, checked, or else one made from the name

import { reject, type Tx } from 'ferrobase:server'
import {
    codeBase,
    codeStem,
    codeTakenMessage,
    MAX_CODE,
    recordCodeSchema,
} from '@tinycld/books/shared/record-code'
import { uniqueKey } from '@tinycld/core/shared/lib/short-code'

// A statement gives at most 10,000 rows
const PAGE = 10_000

interface Read {
    book: string
    /** The record that asks: its own code is free for it. */
    id: string
}

interface Kind {
    /** The reason of a refusal */
    reason: 'party_code' | 'product_code'
    label: string
    base: string
    isTaken: (db: Tx, read: Read, code: string) => Promise<boolean>
    /** The codes of the book from `from` to before `to`. */
    codes: (db: Tx, read: Read, from: string, to: string, at: number) => Promise<{ code: string }[]>
}

// Each collection has its own statement: a name of a table is never from a variable. The read names its index, because
// the planner can have old statistics (G215), and it gives codes only
const KINDS = {
    customer: {
        reason: 'party_code',
        label: 'customer',
        base: 'CUST',
        isTaken: async (db, { book, id }, code) => {
            const found = await db.find('books/customers', {
                where: { book: { _eq: book }, code: { _eq: code }, id: { _neq: id } },
                fields: ['book'],
                limit: 1,
            })
            return found.length > 0
        },
        codes: (db, { book, id }, from, to, at) => db.sql<{ code: string }>`
            SELECT "code" FROM "books_customers" INDEXED BY "ix_books_customers:book,code"
            WHERE "book" = ${book} AND "code" >= ${from} AND "code" < ${to} AND "id" <> ${id}
            ORDER BY "code" LIMIT ${PAGE} OFFSET ${at}`,
    },
    product: {
        reason: 'product_code',
        label: 'product or service',
        base: 'ITEM',
        isTaken: async (db, { book, id }, code) => {
            const found = await db.find('books/products', {
                where: { book: { _eq: book }, code: { _eq: code }, id: { _neq: id } },
                fields: ['book'],
                limit: 1,
            })
            return found.length > 0
        },
        codes: (db, { book, id }, from, to, at) => db.sql<{ code: string }>`
            SELECT "code" FROM "books_products" INDEXED BY "ix_books_products:book,code"
            WHERE "book" = ${book} AND "code" >= ${from} AND "code" < ${to} AND "id" <> ${id}
            ORDER BY "code" LIMIT ${PAGE} OFFSET ${at}`,
    },
    vendor: {
        reason: 'party_code',
        label: 'vendor',
        base: 'VEND',
        isTaken: async (db, { book, id }, code) => {
            const found = await db.find('books/vendors', {
                where: { book: { _eq: book }, code: { _eq: code }, id: { _neq: id } },
                fields: ['book'],
                limit: 1,
            })
            return found.length > 0
        },
        codes: (db, { book, id }, from, to, at) => db.sql<{ code: string }>`
            SELECT "code" FROM "books_vendors" INDEXED BY "ix_books_vendors:book,code"
            WHERE "book" = ${book} AND "code" >= ${from} AND "code" < ${to} AND "id" <> ${id}
            ORDER BY "code" LIMIT ${PAGE} OFFSET ${at}`,
    },
} satisfies Record<string, Kind>

async function freeCode(db: Tx, kind: Kind, read: Read, name: string) {
    const base = codeBase(name, kind.base)
    const stem = codeStem(base)
    const taken = new Set<string>()
    let page: { code: string }[]
    let at = 0
    do {
        // `~` is after each character of a code
        page = await kind.codes(db, read, stem, `${stem}~`, at)
        for (const { code } of page) taken.add(code)
        at += page.length
    } while (page.length === PAGE)
    for (;;) {
        const code = uniqueKey(base, taken, { separator: '-', max: MAX_CODE })
        // Above `-999` the base is cut more, so the read above does not have such a code
        if (code.startsWith(stem) || !(await kind.isTaken(db, read, code))) return code
        taken.add(code)
    }
}

export interface Coded {
    id: string
    book: string
    code?: string | null
}

/** Sets the code of the record. The one writer runs the hook, so no other write takes the code before the write. */
export async function setCode(
    db: Tx,
    kind: keyof typeof KINDS,
    record: Coded,
    name: string,
    old?: { code?: string | null }
) {
    const of = KINDS[kind]
    const refuse = (message: string) => reject(of.reason, message, { field: 'code' })
    const parsed = recordCodeSchema.safeParse(record.code ?? '')
    if (!parsed.success) throw refuse(parsed.error.issues[0]?.message ?? '')
    const code = parsed.data
    const read = { book: record.book, id: record.id }
    if (code === '') {
        record.code = await freeCode(db, of, read, name)
        return
    }
    record.code = code
    if (code !== old?.code && (await of.isTaken(db, read, code))) {
        throw refuse(codeTakenMessage(of.label, code))
    }
}
