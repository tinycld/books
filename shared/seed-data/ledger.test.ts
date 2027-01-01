import { describe, expect, test } from 'vitest'
import { SEEDED_ACCOUNTS, SEEDED_ENTRIES, seededSums } from './ledger'

describe('the posted rows of the seed', () => {
    test('each entry balances, and its lines name accounts of the seed', () => {
        const keys = new Set(SEEDED_ACCOUNTS.map(account => account.key))
        for (const entry of SEEDED_ENTRIES) {
            const debit = entry.lines.reduce((sum, line) => sum + line.debit, 0)
            const credit = entry.lines.reduce((sum, line) => sum + line.credit, 0)
            expect([entry.key, debit]).toEqual([entry.key, credit])
            expect(entry.lines.every(line => keys.has(line.account))).toBe(true)
        }
    })

    test('a transfer moves money between two active bank accounts, from line 1 to line 2', () => {
        const banks = new Set(
            SEEDED_ACCOUNTS.filter(account => account.type === 'bank' && !account.inactive).map(
                account => account.key
            )
        )
        const transfers = SEEDED_ENTRIES.filter(entry => entry.doc_type === 'transfer')
        expect(transfers).not.toEqual([])
        for (const { memo, lines } of transfers) {
            const [from, to, more] = lines
            expect(memo).toBeTruthy()
            expect(more).toBeUndefined()
            expect(from?.debit).toBe(0)
            expect(to?.debit).toBe(from?.credit)
            expect(from?.credit).toBeGreaterThan(0)
            expect(from?.account).not.toBe(to?.account)
            expect([from, to].every(line => banks.has(line?.account ?? ''))).toBe(true)
        }
    })

    test('the month rows and the totals are the sums of the lines', () => {
        const { months, totals } = seededSums()
        expect(totals.get('checking')).toEqual({ debit_total: 250_000, credit_total: 149_500 })
        expect(months.filter(month => month.account === 'checking')).toEqual([
            { account: 'checking', period: '2026-03', debit_total: 250_000, credit_total: 0 },
            { account: 'checking', period: '2026-04', debit_total: 0, credit_total: 149_500 },
        ])
        const sum = (rows: Iterable<{ debit_total: number; credit_total: number }>) =>
            [...rows].reduce((all, row) => all + row.debit_total - row.credit_total, 0)
        expect(sum(totals.values())).toBe(0)
        expect(sum(months)).toBe(0)
    })

    test('a parent comes before its child', () => {
        const seen = new Set<string>()
        for (const account of SEEDED_ACCOUNTS) {
            if (account.parent) expect(seen.has(account.parent)).toBe(true)
            seen.add(account.key)
        }
    })
})
