// The entries of the register specs. They are posted and voided by the code of the ledger, so their sums and numbers
// are those of a post by a person

import type { SeedContext } from '@ferrobase/client/seed'
import {
    BULK_LINES,
    BULK_TOTAL,
    bulkEntry,
    REGISTER_ACCOUNTS,
    REGISTER_ENTRIES,
} from '../shared/seed-data/register'
import { postEntry } from './ledger/post'
import { voidEntry } from './ledger/void'

const AT_ONCE = 100

interface EntryValues {
    key: string
    date: string
    memo: string
    lines: readonly { account: string; debit: number; credit: number }[]
}

async function putDraft(ctx: SeedContext, book: string, entry: EntryValues) {
    const id = ctx.id(`entry-${entry.key}`)
    await ctx.put('books/journal_entries', {
        id,
        book,
        date: entry.date,
        memo: entry.memo,
        origin: 'manual',
        doc_type: 'journal',
        currency: 'USD',
        status: 'draft',
    })
    for (const [position, { account, debit, credit }] of entry.lines.entries()) {
        await ctx.put('books/journal_lines', {
            id: ctx.id(`line-${entry.key}-${position}`),
            book,
            entry: id,
            account: ctx.id(`account-${account}`),
            debit,
            credit,
            position: position + 1,
        })
    }
    return id
}

async function post(ctx: SeedContext, ids: string[]) {
    const now = ctx.clock.at('+0m')
    await ctx.db.transaction(async tx => {
        for (const entry of ids) {
            await postEntry(tx, { entry, actor: null, now, via: null })
        }
    })
}

/** `withBulk` adds the 2,000 lines, which make the start of a server much longer */
export async function putRegister(ctx: SeedContext, book: string, withBulk: boolean) {
    for (const { key, ...account } of REGISTER_ACCOUNTS) {
        await ctx.put('books/accounts', { ...account, id: ctx.id(`account-${key}`), book })
    }
    for (const entry of REGISTER_ENTRIES) {
        const id = await putDraft(ctx, book, entry)
        if (entry.state === 'draft') continue
        await post(ctx, [id])
        if (entry.state === 'void') {
            const now = ctx.clock.at('+0m')
            await ctx.db.transaction(tx =>
                voidEntry(tx, { entry: id, actor: null, now, via: null })
            )
        }
    }
    if (withBulk) await putBulk(ctx, book)
}

// Above each number that a post of this seed takes
const BULK_SEQUENCE = 10_000

/**
 * 2,000 posts take longer than a test server has for its start, so these entries are written as posted, with the sums
 * that their posts would leave. One transaction for each `AT_ONCE` entries
 */
async function putBulk(ctx: SeedContext, book: string) {
    const accounts = { bulk: ctx.id('account-bulk'), equity: ctx.id('account-equity') }
    const currency = 'USD'
    const posted = { posted: true, doc_type: 'journal', currency } as const
    for (let first = 0; first < BULK_LINES; first += AT_ONCE) {
        const made: { id: string; at: number }[] = []
        await ctx.db.transaction(async tx => {
            for (let at = first; at < first + AT_ONCE && at < BULK_LINES; at++) {
                const { date, amount } = bulkEntry(at)
                const entry = ctx.newId()
                const values = { book, date, origin: 'manual', doc_type: 'journal' } as const
                await tx.create('books/journal_entries', {
                    ...values,
                    id: entry,
                    currency,
                    status: 'draft',
                    total: amount,
                })
                const line = { ...posted, book, entry, date }
                await tx.create('books/journal_lines', {
                    ...line,
                    id: ctx.newId(),
                    account: accounts.bulk,
                    debit: amount,
                    position: 1,
                })
                await tx.create('books/journal_lines', {
                    ...line,
                    id: ctx.newId(),
                    account: accounts.equity,
                    credit: amount,
                    position: 2,
                })
                made.push({ id: entry, at })
            }
        })
        // In a transaction of its own: the lines of an entry that is posted in the same one would count as changed
        await ctx.db.transaction(async tx => {
            for (const { id, at } of made) {
                const sequence = BULK_SEQUENCE + at
                await tx.update('books/journal_entries', id, {
                    status: 'posted',
                    number: `B-${at + 1}`,
                    sequence,
                    number_key: sequence,
                })
            }
        })
    }
    await putBulkSums(ctx, book, accounts)
}

async function putBulkSums(
    ctx: SeedContext,
    book: string,
    accounts: { bulk: string; equity: string }
) {
    await ctx.db.transaction(async tx => {
        const month = { book, period: '2026-05', month_start: '2026-05-01', currency: 'USD' }
        await tx.create('books/account_balances', {
            ...month,
            id: ctx.newId(),
            account: accounts.bulk,
            debit_total: BULK_TOTAL,
            credit_total: 0,
        })
        await tx.create('books/account_totals', {
            id: ctx.newId(),
            book,
            account: accounts.bulk,
            currency: 'USD',
            debit_total: BULK_TOTAL,
            credit_total: 0,
        })
        // The equity account has rows of May and of all time from the posts above and the entries of the book
        const [may] = await tx.find('books/account_balances', {
            where: { account: { _eq: accounts.equity }, period: { _eq: month.period } },
            fields: ['credit_total'],
            limit: 1,
        })
        const [total] = await tx.find('books/account_totals', {
            where: { account: { _eq: accounts.equity } },
            fields: ['credit_total'],
            limit: 1,
        })
        if (may) {
            await tx.update('books/account_balances', may.id, {
                credit_total: (may.credit_total ?? 0) + BULK_TOTAL,
            })
        } else {
            await tx.create('books/account_balances', {
                ...month,
                id: ctx.newId(),
                account: accounts.equity,
                debit_total: 0,
                credit_total: BULK_TOTAL,
            })
        }
        if (total) {
            await tx.update('books/account_totals', total.id, {
                credit_total: (total.credit_total ?? 0) + BULK_TOTAL,
            })
        }
    })
}
