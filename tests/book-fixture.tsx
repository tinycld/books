import { render } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'
import { BookProvider, type CurrentBook } from '../tinycld/books/hooks/useBook'
import { FIXTURE_BOOK } from '../tinycld/books/lib/fixture-book'

// The book a unit test renders Books code in: the fixture book that seedBooks puts in the
// store and that every fixture row is filed under.
export const TEST_BOOK: CurrentBook = {
    id: FIXTURE_BOOK.id,
    slug: FIXTURE_BOOK.slug,
    name: FIXTURE_BOOK.name,
    archived: FIXTURE_BOOK.archived,
    default_level: FIXTURE_BOOK.default_level,
}

export function InTestBook({ children }: { children: ReactNode }) {
    return <BookProvider book={TEST_BOOK}>{children}</BookProvider>
}

// A Books component rendered in the test book, for a test that needs no other wrapper.
export function renderInBook(ui: ReactElement) {
    return render(ui, { wrapper: InTestBook })
}
