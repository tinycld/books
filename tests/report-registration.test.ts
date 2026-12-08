import {
    hostedNewReportPath,
    hostedReportPath,
    reportQueryFor,
} from '@tinycld/core/reports/lib/report-hosts'
import { afterEach, describe, expect, it } from 'vitest'
import { registerBooksReports } from '~/tinycld/books/lib/report-registration'
import { useBookStore } from '~/tinycld/books/stores/book-store'

afterEach(() => useBookStore.setState({ current: null }))

describe('registerBooksReports', () => {
    it('sends the current book and opens reports in Books', () => {
        const undo = registerBooksReports()
        useBookStore.setState({ current: { id: 'bookidbookid001', slug: 'main', userId: 'u1' } })
        expect(reportQueryFor('books.journal_lines')).toEqual({ book: 'bookidbookid001' })
        expect(hostedReportPath('books.journal_lines', 'r1')).toBe('books/reports/r1')
        expect(hostedNewReportPath('books.journal_lines')).toBe(
            'books/reports/new?source=books.journal_lines'
        )
        undo()
    })

    it('sends no book before a book is open', () => {
        const undo = registerBooksReports()
        useBookStore.setState({ current: null })
        expect(reportQueryFor('books.journal_lines')).toBeUndefined()
        undo()
    })
})
