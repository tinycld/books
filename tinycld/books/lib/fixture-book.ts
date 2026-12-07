import type { BooksBooks } from '../types'

// The one book every fixture row is filed under.
export const FIXTURE_BOOK_ID = 'fixturebook0001'

export const FIXTURE_BOOK: BooksBooks = {
    id: FIXTURE_BOOK_ID,
    name: 'Fixture Books',
    slug: 'fixture-books',
    default_level: 'bookkeeper',
    archived: false,
    sort: 0,
    copy_from: '',
    copy_kinds: [],
    created: '2026-01-01 00:00:00.000Z',
    updated: '2026-01-01 00:00:00.000Z',
}
