import type { Page } from '@playwright/test'
import { authStorageKey } from '@tinycld/core/e2e-helpers'
import { BOOK_SLUG } from './book-path'
import { browserToday } from './books-report-helpers'

// Fixtures that a test reads but does not test: vendors, customers, accounts, and posted
// expenses, bills, journal entries and transfers, written with PocketBase REST calls as the
// signed-in test user (never as the superuser), so the server applies the same rules and
// posting as for the forms (CLAUDE.md allows this for a setup that is not what the test
// covers). The forms that make these rows have their own specs; made through the UI here,
// they took most of a test's 30 s budget on a slow CI runner. The calls go through the
// page's own fetch (same origin, its warm connection), as expectedHeading of
// books-report-helpers.ts does.

type Method = 'GET' | 'POST' | 'PATCH'

async function pbRequest<T>(page: Page, method: Method, path: string, body?: object): Promise<T> {
    const key = await authStorageKey(page)
    const answer = await page.evaluate(
        async ({ k, method, path, body }) => {
            const token =
                (JSON.parse(localStorage.getItem(k) ?? '{}') as { token?: string }).token ?? ''
            const response = await fetch(path, {
                method,
                headers: { Authorization: token, 'Content-Type': 'application/json' },
                body: body === undefined ? undefined : JSON.stringify(body),
            })
            return { ok: response.ok, status: response.status, text: await response.text() }
        },
        { k: key, method, path, body }
    )
    if (!answer.ok) throw new Error(`${method} ${path}: ${answer.status} ${answer.text}`)
    return JSON.parse(answer.text) as T
}

function records(collection: string): string {
    return `/api/collections/${collection}/records`
}

async function firstRecord<T>(page: Page, collection: string, filter: string): Promise<T> {
    const query = new URLSearchParams({ filter, perPage: '1', skipTotal: '1' })
    const list = await pbRequest<{ items: T[] }>(page, 'GET', `${records(collection)}?${query}`)
    const [row] = list.items
    if (!row) throw new Error(`no ${collection} row where ${filter}`)
    return row
}

// The e2e book's id: its migration makes it, so no spec knows it ahead.
async function bookId(page: Page): Promise<string> {
    return (await firstRecord<{ id: string }>(page, 'books_books', `slug = "${BOOK_SLUG}"`)).id
}

async function accountIdByNumber(page: Page, book: string, number: string): Promise<string> {
    const filter = `book = "${book}" && number = "${number}"`
    return (await firstRecord<{ id: string }>(page, 'books_accounts', filter)).id
}

// The id of the e2e book's account numbered `number` (a seeded one, e.g. 3000 Owner's Equity).
export async function bookAccountId(page: Page, number: string): Promise<string> {
    return accountIdByNumber(page, await bookId(page), number)
}

export type Form1099Box = 'nec_1' | 'misc_1'

// A vendor; tracked for 1099 unless `track1099` is false. Returns its id.
export async function seedVendor(
    page: Page,
    name: string,
    { track1099 = true }: { track1099?: boolean } = {}
): Promise<string> {
    const book = await bookId(page)
    const row = await pbRequest<{ id: string }>(page, 'POST', records('books_vendors'), {
        book,
        display_name: name,
        track_1099: track1099,
    })
    return row.id
}

// A customer. Returns its id.
export async function seedCustomer(page: Page, name: string): Promise<string> {
    const book = await bookId(page)
    const row = await pbRequest<{ id: string }>(page, 'POST', records('books_customers'), {
        book,
        display_name: name,
    })
    return row.id
}

// The account kinds the specs make through the account form: Bank of the detail type
// Checking, and Expense of the detail type Advertising and marketing.
const ACCOUNT_KINDS = {
    bank: { type: 'bank', detail_type: 'checking' },
    expense: { type: 'expense', detail_type: 'advertising_marketing' },
}

// A number-less account of `kind`. Returns its id.
export async function seedAccount(
    page: Page,
    name: string,
    kind: keyof typeof ACCOUNT_KINDS,
    box?: Form1099Box
): Promise<string> {
    const book = await bookId(page)
    const row = await pbRequest<{ id: string }>(page, 'POST', records('books_accounts'), {
        book,
        name,
        ...ACCOUNT_KINDS[kind],
        form_1099_box: box ?? '',
    })
    return row.id
}

// A number-less Expense account (as createExpenseAccount of vendor-1099-helpers.ts makes),
// with the 1099 box `box` when given. Returns its id.
export function seedExpenseAccount(page: Page, name: string, box?: Form1099Box) {
    return seedAccount(page, name, 'expense', box)
}

export interface SeedEntryLine {
    account: string
    debit?: number
    credit?: number
    memo?: string
    customer?: string
}

// Posts a manual journal entry (`docType` journal) or a transfer, in cents, as the journal
// entry and the transfer forms post one. A transfer's line 0 credits From and line 1 debits
// To, the order server/transfers.go checks. Returns its number.
export async function seedPostedEntry(
    page: Page,
    entry: {
        docType: 'journal' | 'transfer'
        date?: string
        memo: string
        lines: readonly SeedEntryLine[]
    }
): Promise<string> {
    const book = await bookId(page)
    const draft = await pbRequest<{ id: string }>(page, 'POST', records('books_journal_entries'), {
        book,
        date: entry.date ?? (await browserToday(page)),
        memo: entry.memo,
        status: 'draft',
        doc_type: entry.docType,
        origin: 'manual',
    })
    for (const [position, line] of entry.lines.entries()) {
        await pbRequest(page, 'POST', records('books_journal_lines'), {
            book,
            entry: draft.id,
            position,
            account: line.account,
            debit: line.debit ?? 0,
            credit: line.credit ?? 0,
            memo: line.memo ?? '',
            customer: line.customer ?? '',
        })
    }
    return postDraft(page, 'books_journal_entries', draft.id)
}

export type PaymentMethod = 'check' | 'credit_card'

// Posts an expense dated the browser's today for `vendor` (an id) with one account line of
// `cents` on `account` (an id), paid from 1000 Business Checking, by check unless `method`
// says otherwise. Returns the expense's number.
export async function seedPostedExpense(
    page: Page,
    values: {
        vendor: string
        account: string
        cents: number
        method?: PaymentMethod
        description?: string
    }
): Promise<string> {
    const book = await bookId(page)
    const draft = await pbRequest<{ id: string }>(page, 'POST', records('books_expenses'), {
        book,
        vendor: values.vendor,
        status: 'draft',
        date: await browserToday(page),
        paid_from: await accountIdByNumber(page, book, '1000'),
        payment_method: values.method ?? 'check',
    })
    await pbRequest(page, 'POST', records('books_expense_lines'), {
        book,
        expense: draft.id,
        position: 0,
        kind: 'account',
        account: values.account,
        amount: values.cents,
        description: values.description ?? '',
    })
    return postDraft(page, 'books_expenses', draft.id)
}

// Posts a bill dated, and due, the browser's today for `vendor` (an id) with one account line
// of `cents` on `account` (an id), as postBillOnAccounts of expenses-by-vendor-helpers.ts
// does through the form. Returns its id and number.
export async function seedPostedBill(
    page: Page,
    values: { vendor: string; account: string; cents: number }
): Promise<{ id: string; number: string }> {
    const book = await bookId(page)
    const today = await browserToday(page)
    const draft = await pbRequest<{ id: string }>(page, 'POST', records('books_bills'), {
        book,
        vendor: values.vendor,
        status: 'draft',
        date: today,
        due_date: today,
    })
    await pbRequest(page, 'POST', records('books_bill_lines'), {
        book,
        bill: draft.id,
        position: 0,
        kind: 'account',
        account: values.account,
        amount: values.cents,
    })
    return { id: draft.id, number: await postDraft(page, 'books_bills', draft.id) }
}

// Posts a draft document. A post states the revision it saw (server/revision.go), as seed.ts
// postSeedDocument does; the server stamps who posted it (the rules refuse posted_by from a
// user). Returns the number the post gave it.
async function postDraft(
    page: Page,
    collection: 'books_expenses' | 'books_bills' | 'books_journal_entries',
    id: string
): Promise<string> {
    const path = `${records(collection)}/${id}`
    const { revision } = await pbRequest<{ revision: number }>(page, 'GET', path)
    const posted = await pbRequest<{ number: string; status: string }>(page, 'PATCH', path, {
        status: 'posted',
        revision: revision + 1,
    })
    if (posted.status !== 'posted') throw new Error(`${collection} ${id} did not post`)
    return posted.number
}
