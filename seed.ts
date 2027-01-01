import { defineSeed, type SeedContext } from '@ferrobase/client/seed'
import { levelInBook } from '@tinycld/books/shared/access-level'
import { DOC_TYPES } from '@tinycld/books/shared/doc-types'
import {
    BOOKS_OF_TEST,
    emailOf,
    OWNER,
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
    const owner = await ctx.users.get(OWNER)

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

    const access = [
        ...people.map(([name, person]) => ({ key: name, user: ids.get(name) ?? '', ...person })),
        { key: 'owner', user: owner?.id ?? '', role: 'owner', booksAdmin: false, member: {} },
    ]
    for (const { key, user, role, booksAdmin, member } of access) {
        const isManager = role === 'owner' || role === 'admin'
        for (const book of BOOKS_OF_TEST) {
            const level = levelInBook({
                role,
                disabled: false,
                packageAccess: role === 'guest' ? 'none' : 'full',
                isBooksAdmin: booksAdmin === true,
                memberRole: member?.[book.slug] ?? null,
                defaultLevel: book.default_level,
                isArchived: false,
            })
            if (level === null) continue
            await ctx.put('books/book_access', {
                id: ctx.id(`access-${key}-${book.slug}`),
                user,
                book: ctx.id(book.slug),
                level,
                can_write: level !== 'read_only',
                is_admin: level === 'admin',
                is_books_admin: isManager || booksAdmin === true,
            })
        }
    }
}

export default defineSeed(async ctx => {
    if (ctx.env === TEST_ENV) await testBooks(ctx)
})
