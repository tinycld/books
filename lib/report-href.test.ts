import { describe, expect, it, vi } from 'vitest'
import { reportHref } from './report-href'

// The build of the app says where a package is
vi.mock('ferrobase:packages', () => ({ packages: [{ name: 'books', mount: '/a/books' }] }))

describe('reportHref', () => {
    it('is the address of the report in the book', () => {
        expect(reportHref('main', 'r1')).toBe('/a/books/main/reports/r1')
    })

    it('has each param with the prefix of the address of a report', () => {
        expect(reportHref('main', 'r1', { asOf: '2030-05-31', rows: 'active' })).toBe(
            '/a/books/main/reports/r1?p-asOf=2030-05-31&p-rows=active'
        )
    })
})
