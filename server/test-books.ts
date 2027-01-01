// The books and the people of the server tests of the access rules. `seed.ts` writes them in the environment
// `test-books-access`, and the tests read the names from here.

export const TEST_ENV = 'test-books-access'

export const TEST_PASSWORD = 'books-access-test-password'

/** The owner that the seed of core makes. */
export const OWNER = 'user@tinycld.org'

export const BOOKS_OF_TEST = [
    { slug: 'main', name: 'Main', default_level: 'bookkeeper' },
    { slug: 'second', name: 'Second', default_level: 'none' },
    { slug: 'third', name: 'Third', default_level: 'none' },
] as const

export type BookSlug = (typeof BOOKS_OF_TEST)[number]['slug']

interface TestPerson {
    role: 'member' | 'guest'
    booksAdmin?: true
    member?: Partial<Record<BookSlug, 'read_only' | 'bookkeeper' | 'admin'>>
}

const person = (value: TestPerson) => value

export const PEOPLE = {
    reader: person({ role: 'member', member: { main: 'read_only' } }),
    /** A bookkeeper of `main` by its default level */
    keeper: person({ role: 'member' }),
    manager: person({ role: 'member', member: { main: 'admin' } }),
    other: person({ role: 'member', member: { second: 'admin' } }),
    books: person({ role: 'member', booksAdmin: true }),
    /** A test makes the package access of this person read-only */
    limited: person({ role: 'member', member: { main: 'admin' } }),
    leaver: person({ role: 'member', member: { main: 'admin' } }),
    guest: person({ role: 'guest' }),
}

export type PersonName = keyof typeof PEOPLE

export const emailOf = (name: PersonName) => `books-${name}@tinycld.org`
