// The smallest row of each collection of the ledger, for the server tests. A test writes them with full authority

import { newId, type Row } from '@ferrobase/client'

type Values = Row

// Not the type of the harness of core: this file is no test file, and the types of the package have no Node
interface Records {
    create(collection: string, data: Values): Promise<{ id: string }>
}

export const accountRow = (book: string, set: Values = {}) => ({
    id: newId(),
    book,
    name: 'Checking',
    name_key: ':checking',
    full_name: 'Checking',
    type: 'bank',
    detail_type: 'checking',
    currency: 'USD',
    ...set,
})

export const entryRow = (book: string, set: Values = {}) => ({
    id: newId(),
    book,
    date: '2030-05-10',
    status: 'draft',
    doc_type: 'journal',
    origin: 'manual',
    ...set,
})

export const lineRow = (book: string, entry: string, account: string, set: Values = {}) => ({
    id: newId(),
    book,
    entry,
    account,
    debit: 100,
    position: 1,
    ...set,
})

export const balanceRow = (book: string, account: string, set: Values = {}) => ({
    id: newId(),
    book,
    account,
    period: '2030-05',
    month_start: '2030-05-01',
    debit_total: 100,
    credit_total: 0,
    currency: 'USD',
    ...set,
})

export const totalRow = (book: string, account: string, set: Values = {}) => ({
    id: newId(),
    book,
    account,
    debit_total: 100,
    credit_total: 0,
    currency: 'USD',
    ...set,
})

export const repairRow = (book: string) => ({ id: newId(), book, state: 'done' })

/** One row of each collection of the ledger in a book, by the name of the collection. */
export async function writeLedger({ records }: { records: Records }, book: string) {
    const name = `Checking ${newId()}`
    const account = await records.create(
        'books/accounts',
        accountRow(book, { name, name_key: `:${name}`, full_name: name })
    )
    const entry = await records.create('books/journal_entries', entryRow(book))
    const line = await records.create('books/journal_lines', lineRow(book, entry.id, account.id))
    const balance = await records.create('books/account_balances', balanceRow(book, account.id))
    const total = await records.create('books/account_totals', totalRow(book, account.id))
    const run = await records.create('books/repair_runs', repairRow(book))
    return {
        accounts: account,
        journal_entries: entry,
        journal_lines: line,
        account_balances: balance,
        account_totals: total,
        repair_runs: run,
    }
}
