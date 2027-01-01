import { defineSeed, type SeedContext } from '@ferrobase/client/seed'
import { allocateNumber, FRESH_SEQUENCES } from './server/access/sequences'
import { ensureAccount } from './server/ledger/ensure-account'
// The server writes the rows of `book_access` from these sources
import {
    BOOKS_OF_TEST,
    emailOf,
    PEOPLE,
    type PersonName,
    TEST_ENV,
    TEST_PASSWORD,
} from './server/test-books'
import { ACCOUNTS_ENV } from './server/test-ensure'

/**
 * Nothing posts yet, so `allocateNumber` has no caller that a test can reach. The seed runs it in the server, and
 * `server/lifecycle.test.ts` reads the result from the settings of the book.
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

async function testBooks(ctx: SeedContext) {
    const people = Object.entries(PEOPLE) as [PersonName, (typeof PEOPLE)[PersonName]][]
    const ids = new Map<PersonName, string>()
    for (const [name, { role }] of people) {
        const email = emailOf(name)
        const { id } = await ctx.users.create({ email, role, password: TEST_PASSWORD })
        ids.set(name, id)
    }

    // The server made the first book of the installation before this seed, with the slug of `main`
    const first = await ctx.db.find('books/books', {
        where: { slug: { _eq: 'main' } },
        fields: ['slug'],
        limit: 1,
    })
    for (const { id } of first) {
        if (id !== ctx.id('main')) await ctx.db.delete('books/books', id)
    }

    for (const [sort, book] of BOOKS_OF_TEST.entries()) {
        const id = ctx.id(book.slug)
        await ctx.put('books/books', { id, ...book, sort, archived: false })
        await ctx.put('books/settings', { id: ctx.id(`settings-${book.slug}`), book: id })
        for (const [doc_type, fresh] of Object.entries(FRESH_SEQUENCES)) {
            const sequence = ctx.id(`${doc_type}-${book.slug}`)
            await ctx.put('books/doc_sequences', { id: sequence, book: id, doc_type, ...fresh })
        }
    }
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
 * Nothing posts yet, so `ensureAccount` has no caller that a test can reach. The seed runs it in the server, on a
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
    await ctx.db.update('books/journal_entries', entry, { status: 'draft', number: null })
    const draft = await asUser('draft')
    await ctx.db.delete('books/journal_entries', entry)
    await ctx.db.delete('books/accounts', account)
    await ctx.put('books/settings', {
        id: ctx.id('settings-second'),
        book: ctx.id('second'),
        default_customer_message: JSON.stringify({ own, posted, draft }),
    })
}

export default defineSeed(async ctx => {
    if (ctx.env === TEST_ENV) {
        await testBooks(ctx)
        await writePostedLine(ctx)
    }
    if (ctx.env === ACCOUNTS_ENV) {
        await testBooks(ctx)
        await ensureAccounts(ctx, ctx.id('third'))
    }
})
