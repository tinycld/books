// The numbers of the General Ledger, on a book with posted entries in two fiscal years

import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import type { LineOf } from '../../tests/ledger-world'
import { type ReportBook, startReportBook } from '../../tests/report-book'
import type { RunAnswer } from '../../tests/report-calls'
import { generalLedger } from './general-ledger'

let world: ReportBook

beforeAll(async () => {
    world = await startReportBook()
    const { named, post, ledger } = world
    const bank = await named('bank', 'Bank')
    const sales = await named('income', 'Sales')
    const rent = await named('expense', 'Rent')
    const capital = await named('equity', 'Capital')
    const both = (debit: string, credit: string, cents: number): LineOf[] => [
        [debit, cents, 0],
        [credit, 0, cents],
    ]
    await post('2029-03-10', both(bank, sales, 1000))
    await post('2030-04-10', both(bank, sales, 500))
    await post('2030-05-05', both(rent, bank, 200), 'May rent')
    await post('2030-05-10', both(bank, capital, 300))
    for (const date of ['2030-05-02', '2030-05-10']) {
        const draft = await ledger.draft(both(bank, sales, 9999), { date })
        // No write path gives the line of a draft a date, and `posted` is the second guard
        ledger.raw('UPDATE books_journal_lines SET date = ? WHERE entry = ?', date, draft.id)
    }
})

afterAll(async () => {
    await world?.ledger.stop()
})

interface Section {
    opening: unknown
    lines: unknown[][]
    ending: unknown
}

/** The sections of a run by the name of the account: its first balance, its lines and its ending balance. */
function sectionsOf(body: RunAnswer) {
    const sections: Record<string, Section> = {}
    let open: Section | undefined
    for (const { kind, label, cells } of body.rows ?? []) {
        if (kind === 'group') {
            open = { opening: undefined, lines: [], ending: undefined }
            sections[label ?? ''] = open
        } else if (kind === 'opening' && open) open.opening = cells.balance
        else if (kind === 'detail')
            open?.lines.push([cells.debit, cells.credit, cells.balance, cells.split])
        else if (kind === 'subtotal' && open) open.ending = cells.balance
    }
    return sections
}

const runOf = async (params: object = {}) => {
    const answer = await world.calls.run('reader', world.main, generalLedger.spec as object, params)
    expect(answer.status, answer.text.slice(0, 1000)).toBe(200)
    return sectionsOf(answer.body)
}

describe('the General Ledger of the month to date', () => {
    test('has for each account the first balance, the lines and the ending balance', async () => {
        const sections = await runOf()
        expect(sections.Bank).toEqual({
            opening: 1500,
            lines: [
                [null, 200, 1300, 'Rent'],
                [300, null, 1600, 'Capital'],
            ],
            ending: 1600,
        })
        expect(sections.Rent).toEqual({
            opening: 0,
            lines: [[200, null, 200, 'Bank']],
            ending: 200,
        })
        expect(sections.Capital).toEqual({
            opening: 0,
            lines: [[null, 300, 300, 'Bank']],
            ending: 300,
        })
    })

    // The sales of the fiscal year count on the account, and those of the year before on retained earnings
    test('splits the profit by the fiscal year, on the normal side of the account', async () => {
        const sections = await runOf()
        expect(sections.Sales).toEqual({ opening: 500, lines: [], ending: 500 })
        const retained = Object.entries(sections).find(([name]) => name.includes('Retained'))
        expect(retained?.[1]).toEqual({ opening: 1000, lines: [], ending: 1000 })
    })

    test('from the middle of a month starts with the lines of that month before it', async () => {
        const sections = await runOf({ period: { from: '2030-05-06', to: '2030-05-20' } })
        expect(sections.Bank).toEqual({
            opening: 1300,
            lines: [[300, null, 1600, 'Capital']],
            ending: 1600,
        })
        expect(sections.Rent).toEqual({ opening: 200, lines: [], ending: 200 })
    })

    // With no first day there is nothing before the period: the lines of each year are in the sections
    test('of all dates starts each account at 0', async () => {
        const sections = await runOf({ period: { preset: 'allDates' } })
        expect(Object.values(sections).map(section => section.opening)).toEqual(
            Object.values(sections).map(() => 0)
        )
        expect(sections.Bank?.ending).toBe(1600)
        expect(sections.Sales?.ending).toBe(1500)
    })

    test('of the chosen accounts has only these', async () => {
        const bank = (await world.ledger.raw<{ id: string }>(
            "SELECT id FROM books_accounts WHERE name = 'Bank'"
        )[0]?.id) as string
        const sections = await runOf({ accounts: [bank] })
        expect(Object.keys(sections)).toEqual(['Bank'])
    })
})
