import { defineSeed, type SeedContext } from '@ferrobase/client/seed'
import { DOC_TYPES } from '@tinycld/books/shared/doc-types'
// The server writes the rows of `book_access` from these sources
import {
    BOOKS_OF_TEST,
    emailOf,
    PEOPLE,
    type PersonName,
    TEST_ENV,
    TEST_PASSWORD,
} from './server/test-books'

async function testBooks(ctx: SeedContext) {
    const people = Object.entries(PEOPLE) as [PersonName, (typeof PEOPLE)[PersonName]][]
    const ids = new Map<PersonName, string>()
    for (const [name, { role }] of people) {
        const email = emailOf(name)
        const { id } = await ctx.users.create({ email, role, password: TEST_PASSWORD })
        ids.set(name, id)
    }

    for (const [sort, book] of BOOKS_OF_TEST.entries()) {
        const id = ctx.id(book.slug)
        await ctx.put('books/books', { id, ...book, sort, archived: false })
        await ctx.put('books/settings', { id: ctx.id(`settings-${book.slug}`), book: id })
        for (const doc_type of Object.keys(DOC_TYPES)) {
            const sequence = ctx.id(`${doc_type}-${book.slug}`)
            await ctx.put('books/doc_sequences', {
                id: sequence,
                book: id,
                doc_type,
                next_number: 1,
            })
        }
    }

    for (const [name, { booksAdmin, member }] of people) {
        const user = ids.get(name) ?? ''
        if (booksAdmin) await ctx.put('books/admins', { id: ctx.id(`admin-${name}`), user })
        for (const [slug, role] of Object.entries(member ?? {})) {
            const id = ctx.id(`member-${name}-${slug}`)
            await ctx.put('books/book_members', { id, book: ctx.id(slug), user, role })
        }
    }
}

export default defineSeed(async ctx => {
    if (ctx.env === TEST_ENV) await testBooks(ctx)
})
