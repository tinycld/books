import { describe, expect, it } from 'vitest'
import { reportHostOf } from './report-host'

const book = { id: 'bookidbookid001', slug: 'main' }

describe('reportHostOf', () => {
    it('sends the book of the report screen', () => {
        const host = reportHostOf(() => ({ lastSlug: 'main', reportBook: book }))

        expect(host.query?.('books.journal_lines')).toEqual({ book: book.id })
    })

    it('sends no book before a report screen of a book', () => {
        const host = reportHostOf(() => ({ lastSlug: 'main', reportBook: null }))

        expect(host.query?.('books.journal_lines')).toEqual({})
    })

    it('draws the reports in the book that was shown last', () => {
        const host = reportHostOf(() => ({ lastSlug: 'second', reportBook: book }))

        expect(host.routes?.report('r1')).toBe('books/second/reports/r1')
        expect(host.routes?.newReport('books.journal_lines')).toBe(
            'books/second/reports/new?source=books.journal_lines'
        )
    })

    it('names no book when none was shown: Books then opens one', () => {
        const host = reportHostOf(() => ({ lastSlug: null, reportBook: null }))

        expect(host.routes?.report('r1')).toBe('books/reports/r1')
    })

    it('puts the book of the report screen in the target of a row', () => {
        const host = reportHostOf(() => ({ lastSlug: 'second', reportBook: book }))

        expect(host.openTarget?.('books/entries/e1')).toBe('books/main/entries/e1')
    })
})
