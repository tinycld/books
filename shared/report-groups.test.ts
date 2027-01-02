import { describe, expect, it } from 'vitest'
import { groupReports, isOfBooks, reportGroup } from './report-groups'

const report = (title: string, shipped_key: string | null) => ({ id: title, title, shipped_key })

describe('isOfBooks', () => {
    it('takes a source of books only', () => {
        expect(isOfBooks('books.accounts')).toBe(true)
        expect(isOfBooks('bookshop.sales')).toBe(false)
    })
})

describe('reportGroup', () => {
    it('puts the statements in Overview', () => {
        expect(reportGroup('books.balance_sheet')).toBe('overview')
        expect(reportGroup('books.profit_and_loss')).toBe('overview')
        expect(reportGroup('books.profit_and_loss_by_month')).toBe('overview')
    })

    it('puts each other shipped report in Accounting', () => {
        expect(reportGroup('books.general_ledger')).toBe('accounting')
        expect(reportGroup('books.some_new_report')).toBe('accounting')
    })

    it('puts a report with no shipped key in Saved', () => {
        expect(reportGroup('')).toBe('saved')
        expect(reportGroup(null)).toBe('saved')
    })
})

describe('groupReports', () => {
    it('orders the groups, and the reports of a group by title', () => {
        const groups = groupReports([
            report('Zebra', null),
            report('General Ledger', 'books.general_ledger'),
            report('Apple', null),
            report('Balance Sheet', 'books.balance_sheet'),
        ])

        expect(groups.map(group => group.title)).toEqual(['Overview', 'Accounting', 'Saved'])
        expect(groups[2]?.reports.map(({ title }) => title)).toEqual(['Apple', 'Zebra'])
    })

    it('leaves out a group with no report', () => {
        expect(groupReports([report('Apple', null)]).map(group => group.key)).toEqual(['saved'])
    })
})
