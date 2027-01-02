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
    await ledger.draft(both(bank, sales, 9999), { date: '2030-05-10' })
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

    test('of the chosen accounts has only these', async () => {
        const bank = (await world.ledger.raw<{ id: string }>(
            "SELECT id FROM books_accounts WHERE name = 'Bank'"
        )[0]?.id) as string
        const sections = await runOf({ accounts: [bank] })
        expect(Object.keys(sections)).toEqual(['Bank'])
    })
})
