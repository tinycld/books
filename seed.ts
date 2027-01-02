import { defineSeed, type SeedContext } from '@ferrobase/client/seed'
import { rebuildAccess } from './server/access/rebuild'
import { allocateNumber, FRESH_SEQUENCES } from './server/access/sequences'
import { ensureAccount } from './server/ledger/ensure-account'
import {
    LARGE_CHART,
    LARGE_ENV,
    RETAINED_EARNINGS,
    writeLargeBook,
} from './server/reports/large-book'
import { putRegister } from './server/seed-register'
// For the server tests of the access rules
import {
    BOOKS_OF_TEST,
    emailOf,
    PEOPLE,
    type PersonName,
    TEST_ENV,
    TEST_PASSWORD,
} from './server/test-books'
import { ACCOUNTS_ENV } from './server/test-ensure'
import { MAIN_BOOK, SECOND_BOOK, SEED_BOOKS } from './shared/seed-data/books'
import { SEEDED_ACCOUNTS, SEEDED_ENTRIES, seededSums } from './shared/seed-data/ledger'
import { SEEDED_CONTACTS, SEEDED_CUSTOMERS, SEEDED_VENDORS } from './shared/seed-data/parties'
import { REGISTER_ENV, REGISTER_LIVE_ENV } from './shared/seed-data/register'

/**
 * A post takes one number. The seed runs `allocateNumber` in the server with the cases that no post makes: a prefix, and
 * a type with no sequence. `server/lifecycle.test.ts` reads the result from the settings of the book.
 */
async function takeNumbers(ctx: SeedContext, book: string) {
    const taken = await ctx.db.transaction(async tx => [
        await allocateNumber(tx, book, 'invoice'),
        await allocateNumber(tx, book, 'invoice'),
        await allocateNumber(tx, book, 'transfer'),
    ])
    const unknown = await ctx.db
        .transaction(async tx => {
            await allocateNumber(tx, book, 'journal')
            // Rolls the journal number back with the transaction
            await allocateNumber(tx, book, 'no_such_doc_type')
            return ''
        })
        .catch((error: Error) => error.message)
    await ctx.put('books/settings', {
        id: ctx.id('settings-third'),
        book,
        default_customer_message: JSON.stringify({ taken, unknown }),
    })
}

/**
 * The server tests read exact books, members and levels. The rows of the seed name each other by ids of this
 * environment, so they cannot share a database with the books of another one.
 */
async function requireOwnDatabase(ctx: SeedContext) {
    for (const { slug } of BOOKS_OF_TEST) {
        const there = await bookWithSlug(ctx, slug)
        if (there !== null && there !== ctx.id(slug)) {
            throw new Error(
                `${TEST_ENV} needs a database of its own: a book with the slug "${slug}" is there`
            )
        }
    }
}

async function testBooks(ctx: SeedContext) {
    // The check below refuses the first book of the server, so its delete is first. A refused run can thus have deleted
    // that book, and nothing else
    await dropFirstBook(ctx)
    await requireOwnDatabase(ctx)
    const people = Object.entries(PEOPLE) as [PersonName, (typeof PEOPLE)[PersonName]][]
    const ids = new Map<PersonName, string>()
    for (const [name, { role }] of people) {
        const email = emailOf(name)
        const { id } = await ctx.users.create({ email, role, password: TEST_PASSWORD })
        ids.set(name, id)
    }

    for (const [sort, book] of BOOKS_OF_TEST.entries()) await putBook(ctx, book, sort)
    await takeNumbers(ctx, ctx.id('third'))

    for (const [name, { booksAdmin, member }] of people) {
        const user = ids.get(name) ?? ''
        if (booksAdmin) await ctx.put('books/admins', { id: ctx.id(`admin-${name}`), user })
        for (const [slug, role] of Object.entries(member ?? {})) {
            const id = ctx.id(`member-${name}-${slug}`)
            await ctx.put('books/book_members', { id, book: ctx.id(slug), user, role })
        }
    }
}

const ENSURED = [
    'retained_earnings',
    'accounts_receivable',
    'accounts_payable',
    'undeposited_funds',
    'inventory_asset',
    'cost_of_goods_sold',
    'inventory_shrinkage',
    'opening_balance_equity',
] as const

/**
 * A post makes the Retained earnings account only. The seed runs `ensureAccount` for each kind in the server, on a
 * corporation whose chart has an inactive receivable account and two payable accounts, and `server/accounts.test.ts`
 * reads the chart. The id that it gives for the payable account goes to the settings of the book.
 */
async function ensureAccounts(ctx: SeedContext, book: string) {
    const settings = ctx.id('settings-third')
    const present = [
        {
            name: 'Accounts receivable',
            type: 'accounts_receivable',
            number: '1100',
            inactive: true,
        },
        { name: 'Payable, no number', type: 'accounts_payable', number: '' },
        { name: 'Accounts payable', type: 'accounts_payable', number: '2000' },
    ]
    await ctx.db.update('books/settings', settings, { ownership: 'corporation' })
    for (const account of present) {
        const id = ctx.id(`account-${account.name}-third`)
        await ctx.put('books/accounts', { id, book, detail_type: account.type, ...account })
    }
    const payable = await ctx.db.transaction(async tx => {
        const ids = new Map<string, string>()
        for (const kind of [...ENSURED, ...ENSURED]) {
            ids.set(kind, await ensureAccount(tx, book, kind))
        }
        return ids.get('accounts_payable') ?? ''
    })
    await ctx.db.update('books/settings', settings, { address: payable })
}

/**
 * Server code writes the line of a posted entry, as itself and through `tx.as(user)`, and then the line of a draft
 * through `tx.as(user)`, which passes. `server/drafts.test.ts` reads the answers from the settings of `second`. Then the
 * rows go again.
 */
async function writePostedLine(ctx: SeedContext) {
    const book = ctx.id('third')
    const user = await ctx.users.get(emailOf('books'))
    if (user === null) throw new Error('the seed made no Books admin')
    const [account, entry, line] = [ctx.newId(), ctx.newId(), ctx.newId()]
    await ctx.db.transaction(async tx => {
        await tx.create('books/accounts', {
            id: account,
            book,
            name: 'Seed probe',
            name_key: ':seed probe',
            full_name: 'Seed probe',
            type: 'bank',
            detail_type: 'checking',
            currency: 'USD',
        })
        await tx.create('books/journal_entries', {
            id: entry,
            book,
            date: '2030-05-10',
            status: 'draft',
            doc_type: 'journal',
            origin: 'manual',
        })
        await tx.create('books/journal_lines', {
            id: line,
            book,
            entry,
            account,
            debit: 100,
            position: 1,
        })
    })
    const answer = (write: Parameters<SeedContext['db']['transaction']>[0]) =>
        ctx.db.transaction(write).then(
            () => 'written',
            (error: Error & { reason?: string }) => error.reason ?? error.message
        )
    const asUser = (memo: string) =>
        answer(tx => tx.as(user).update('books/journal_lines', line, { memo }))
    await ctx.db.update('books/journal_entries', entry, { status: 'posted', number: '1' })
    const own = await answer(tx => tx.update('books/journal_lines', line, { memo: 'own' }))
    const posted = await asUser('as')
    // A delete and a new insert of one id in one transaction
    const again = await answer(async tx => {
        await tx.delete('books/journal_entries', entry)
        await tx.create('books/journal_entries', {
            id: entry,
            book,
            date: '2030-05-10',
            status: 'draft',
            doc_type: 'journal',
            origin: 'manual',
        })
    })
    // No record write takes a posted entry back. The row is a probe of this seed, which no sum counts, so SQL is safe
    await ctx.db.transaction(
        tx => tx.sql`
            UPDATE "books_journal_entries" SET "status" = 'draft', "number" = NULL WHERE "id" = ${entry}`
    )
    const draft = await asUser('draft')
    // The check at the commit sees one change, from draft to void
    const other = ctx.newId()
    const values = {
        id: other,
        book,
        date: '2030-05-10',
        status: 'draft',
        doc_type: 'journal',
        origin: 'manual',
    } as const
    await ctx.db.create('books/journal_entries', values)
    const stamped = await answer(async tx => {
        await tx.update('books/journal_entries', other, { status: 'posted', number: '2' })
        await tx.update('books/journal_entries', other, { status: 'void' })
    })
    const gone = ctx.newId()
    await ctx.db.create('books/journal_entries', { ...values, id: gone })
    const remade = await answer(async tx => {
        await tx.delete('books/journal_entries', gone)
        await tx.create('books/journal_entries', { ...values, id: gone, status: 'void' })
    })
    await ctx.db.delete('books/journal_entries', entry)
    // A probe that passed left a void entry, which is not deleted: the test reads the answers
    for (const [probe, result] of [
        [other, stamped],
        [gone, remade],
    ] as const) {
        if (result !== 'written') await ctx.db.delete('books/journal_entries', probe)
    }
    await ctx.db.delete('books/accounts', account)
    await ctx.put('books/settings', {
        id: ctx.id('settings-second'),
        book: ctx.id('second'),
        default_customer_message: JSON.stringify({ own, posted, again, draft, stamped, remade }),
    })
}

/**
 * The server makes this book in a new installation, before the seed. Nobody made it and it has no name of a business.
 * Its id is not one of the seed, so the seed deletes it and puts a book of its own.
 */
async function dropFirstBook(ctx: SeedContext) {
    const [first] = await ctx.db.find('books/books', {
        where: { slug: { _eq: MAIN_BOOK.slug } },
        fields: ['name', 'created_by'],
        limit: 1,
    })
    if (!first || first.id === ctx.id(MAIN_BOOK.slug)) return
    if (first.created_by || first.name !== MAIN_BOOK.name) return
    const [settings] = await ctx.db.find('books/settings', {
        where: { book: { _eq: first.id } },
        fields: ['business_name'],
        limit: 1,
    })
    if (!settings?.business_name) await ctx.db.delete('books/books', first.id)
}

/** The id of the book that has the slug, or null. */
async function bookWithSlug(ctx: SeedContext, slug: string) {
    const [found] = await ctx.db.find('books/books', {
        where: { slug: { _eq: slug } },
        fields: ['slug'],
        limit: 1,
    })
    return found?.id ?? null
}

async function putBook(
    ctx: SeedContext,
    book: { slug: string; name: string; default_level: 'none' | 'read_only' | 'bookkeeper' },
    sort: number,
    settings: Record<string, unknown> = {}
) {
    const id = ctx.id(book.slug)
    const { slug, name, default_level } = book
    await ctx.put('books/books', { id, slug, name, default_level, sort, archived: false })
    await ctx.put('books/settings', { id: ctx.id(`settings-${slug}`), book: id, ...settings })
    for (const [doc_type, fresh] of Object.entries(FRESH_SEQUENCES)) {
        const sequence = ctx.id(`${doc_type}-${slug}`)
        const there = await ctx.db.get('books/doc_sequences', sequence, { fields: ['doc_type'] })
        // A field that a put does not give keeps its value: a number that a document has must not be given again. The
        // row is still put, because a run deletes a seeded row that it does not put
        const values = there ? {} : fresh
        await ctx.put('books/doc_sequences', { id: sequence, book: id, doc_type, ...values })
    }
}

const ACCOUNTS_AT_ONCE = 100

/**
 * The hooks and the job of `server/access/bind.ts` write the rows of `book_access` too, but for a new user only after
 * the seed. The seed writes them itself, with the same code, so each row is there when the server takes a request.
 */
async function writeAccess(ctx: SeedContext, books: string[]) {
    for (let after: string | undefined; ; ) {
        const page = await ctx.users.list({ after, limit: ACCOUNTS_AT_ONCE })
        const users = page.map(user => user.id)
        if (users.length > 0) {
            await ctx.db.transaction(tx => rebuildAccess(tx, { users, books }))
        }
        if (page.length < ACCOUNTS_AT_ONCE) return
        after = users.at(-1)
    }
}

// With full authority: no user can write an entry or a sum
async function putLedger(ctx: SeedContext, book: string) {
    const idOf = (kind: string, key: string) => ctx.id(`${kind}-${key}`)
    const currency = 'USD'
    for (const { key, parent, inactive = false, ...account } of SEEDED_ACCOUNTS) {
        await ctx.put('books/accounts', {
            ...account,
            id: idOf('account', key),
            book,
            parent: parent ? idOf('account', parent) : null,
            inactive,
        })
    }
    for (const { key, date, lines, doc_type = 'journal', memo = '' } of SEEDED_ENTRIES) {
        const entry = idOf('entry', key)
        const total = lines.reduce((sum, each) => sum + each.debit, 0)
        const values = {
            id: entry,
            book,
            date,
            origin: 'manual',
            total,
            doc_type,
            memo,
            currency,
        }
        // The lines of a posted entry cannot change, so a new entry is a draft until its lines are there. A later run
        // keeps it posted, and its puts change nothing
        const there = await ctx.db.get('books/journal_entries', entry, { fields: ['status'] })
        const status = there?.status === 'posted' ? 'posted' : 'draft'
        await ctx.put('books/journal_entries', { ...values, status })
        for (const [position, { account, debit, credit }] of lines.entries()) {
            await ctx.put('books/journal_lines', {
                id: idOf('line', `${key}-${position}`),
                book,
                entry,
                account: idOf('account', account),
                debit,
                credit,
                position: position + 1,
                posted: true,
                date,
                doc_type,
                currency,
            })
        }
        await ctx.put('books/journal_entries', { ...values, status: 'posted' })
    }
    const { months, totals } = seededSums()
    for (const { account, period, ...sums } of months) {
        await ctx.put('books/account_balances', {
            id: idOf('balance', `${account}-${period}`),
            book,
            account: idOf('account', account),
            period,
            month_start: `${period}-01`,
            currency,
            ...sums,
        })
    }
    for (const [account, sums] of totals) {
        await ctx.put('books/account_totals', {
            id: idOf('total', account),
            book,
            account: idOf('account', account),
            currency,
            ...sums,
        })
    }
}

// The hooks of the parties set their keys, as for a write of a person
async function putParties(ctx: SeedContext, book: string) {
    const idOf = (kind: string, key: string) => ctx.id(`${kind}-${key}`)
    for (const { key, parent, ...customer } of SEEDED_CUSTOMERS) {
        await ctx.put('books/customers', {
            ...customer,
            id: idOf('customer', key),
            book,
            parent: parent ? idOf('customer', parent) : null,
        })
    }
    for (const { key, ...vendor } of SEEDED_VENDORS) {
        await ctx.put('books/vendors', { ...vendor, id: idOf('vendor', key), book })
    }
    for (const { key, ...contact } of SEEDED_CONTACTS) {
        const party =
            'customer' in contact
                ? { customer: idOf('customer', contact.customer) }
                : { vendor: idOf('vendor', contact.vendor) }
        await ctx.put('books/party_contacts', {
            id: idOf('contact', key),
            book,
            name: contact.name,
            ...party,
        })
    }
}

async function seededBooks(ctx: SeedContext) {
    await dropFirstBook(ctx)
    const books: string[] = []
    for (const book of SEED_BOOKS) {
        // A slug is unique. A book of a run with another environment has another id, and stays as it is
        const there = await bookWithSlug(ctx, book.slug)
        const own = ctx.id(book.slug)
        if (there === null || there === own) {
            await putBook(ctx, book, book.sort, book.settings)
            if (book.slug === SECOND_BOOK.slug) {
                await putLedger(ctx, own)
                await putParties(ctx, own)
            }
        }
        books.push(there ?? own)
    }
    await writeAccess(ctx, books)
}

/** `test-books-large`, or that and `-<lines>`. */
const isLargeEnv = (env: string) =>
    env === LARGE_ENV ||
    (env.startsWith(`${LARGE_ENV}-`) && /^\d+$/.test(env.slice(LARGE_ENV.length + 1)))

/**
 * The large book of the measures of the reports, in the book `main` of the test books. `test-books-large-<lines>` has
 * less than 500,000 lines. The accounts are normal writes, the ledger is the raw SQL of `server/reports/large-book.ts`.
 */
async function largeBook(ctx: SeedContext) {
    const book = ctx.id('main')
    const lines = Number(ctx.env.slice(LARGE_ENV.length + 1) || 500_000)
    const accounts: string[] = []
    for (const [at, account] of LARGE_CHART.entries()) {
        const id = ctx.id(`large-${at}`)
        await ctx.put('books/accounts', { id, book, ...account })
        accounts.push(id)
    }
    await ctx.put('books/accounts', { id: ctx.id('large-retained'), book, ...RETAINED_EARNINGS })
    // A later run keeps the rows: the ids of the entries are fixed
    const [there] = await ctx.db.find('books/journal_entries', {
        where: { book: { _eq: book } },
        fields: ['date'],
        limit: 1,
    })
    if (!there) await writeLargeBook(ctx.db, { book, accounts, lines })
}

export default defineSeed(async ctx => {
    // A server that nobody has set up
    if (ctx.env === 'firstrun') return
    if (ctx.env === TEST_ENV) {
        await testBooks(ctx)
        await writePostedLine(ctx)
    } else if (isLargeEnv(ctx.env)) {
        await testBooks(ctx)
        await largeBook(ctx)
    } else if (ctx.env === ACCOUNTS_ENV) {
        await testBooks(ctx)
        await ensureAccounts(ctx, ctx.id('third'))
    } else {
        await seededBooks(ctx)
        if (ctx.env === REGISTER_ENV || ctx.env === REGISTER_LIVE_ENV) {
            const withBulk = ctx.env === REGISTER_LIVE_ENV
            await putRegister(ctx, ctx.id(SECOND_BOOK.slug), withBulk)
        }
    }
})
