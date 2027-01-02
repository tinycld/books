// The General Ledger and the Balance Sheet against sums that the test makes itself from the posted lines, on random
// entries with voids, reversals and drafts, in a book whose fiscal year starts in July

import { newId } from '@ferrobase/client'
import { ACCOUNT_TYPES } from '@tinycld/books/shared/account-types'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import type { LineOf } from '../../tests/ledger-world'
import { type ReportBook, startReportBook } from '../../tests/report-book'
import type { RunAnswer } from '../../tests/report-calls'
import { balanceSheet } from './balance-sheet'
import { generalLedger } from './general-ledger'
import { creditNormalTypes, profitAndLossTypes, typesInGroup } from './types'

const CHART = [
    'bank',
    'bank',
    'other_asset',
    'credit_card',
    'equity',
    'income',
    'other_income',
    'expense',
    'cost_of_goods_sold',
]
const EDGE_DAYS = [
    '2028-07-01',
    '2029-02-28',
    '2029-05-20',
    '2029-05-21',
    '2029-06-01',
    '2029-06-30',
    '2029-07-01',
    '2030-04-30',
    '2030-05-01',
    '2030-05-05',
    '2030-05-20',
    '2030-05-25',
    '2030-05-31',
    '2030-06-30',
    '2030-07-01',
]

interface Account {
    id: string
    label: string
    type: string
    detail_type: string
}
interface Line {
    account: string
    date: string
    debit: number
    credit: number
}

let world: ReportBook
let accounts: Account[] = []
/** The posted lines, in the order of the General Ledger. */
let lines: Line[] = []

/** The same numbers on each run. */
let state = 11
const below = (count: number) => {
    state = (state * 48271) % 2147483647
    return state % count
}
const oneOf = <T>(list: readonly T[]) => list[below(list.length)] as T
const randomDay = () =>
    below(2) === 0
        ? oneOf(EDGE_DAYS)
        : new Date(Date.UTC(2028, 6 + below(25), 1 + below(28))).toISOString().slice(0, 10)

beforeAll(async () => {
    world = await startReportBook()
    const { ledger, main } = world
    const [settings] = ledger.raw<{ id: string }>(
        'SELECT id FROM books_settings WHERE book = ?',
        main
    )
    await ledger.server.records.update('books/settings', settings?.id ?? '', {
        fiscal_year_start_month: 7,
    })
    const ids: string[] = []
    for (const [at, type] of CHART.entries()) {
        const detail_type = ACCOUNT_TYPES.find(one => one.key === type)?.detailTypes[0]?.key ?? ''
        const name = `${type} ${at}`
        const set = { type, detail_type, name, full_name: name, name_key: `:${name}` }
        ids.push(await ledger.account('bank', set))
    }

    const randomLines = (): LineOf[] => {
        const first = oneOf(ids)
        const other = () => oneOf(ids.filter(id => id !== first))
        const cents = 1 + below(100_000)
        if (below(3) > 0) {
            return [
                [first, cents, 0],
                [other(), 0, cents],
            ]
        }
        const part = below(cents)
        return [
            [first, cents + 1, 0],
            [other(), 0, part + 1],
            [other(), 0, cents - part],
        ]
    }
    const posted: string[] = []
    async function post(made: LineOf[], date: string) {
        const draft = await ledger.draft(made, { date })
        await ledger.post(draft)
        posted.push(draft.id)
    }
    for (let at = 0; at < 50; at++) await post(randomLines(), randomDay())
    // The post of a line of income or expense makes the account of retained earnings
    const [retained] = ledger.raw<{ id: string }>(
        "SELECT id FROM books_accounts WHERE book = ? AND detail_type = 'retained_earnings'",
        main
    )
    await post(
        [
            [ids[0] ?? '', 70, 0],
            [retained?.id ?? '', 0, 70],
        ],
        '2029-03-01'
    )
    for (const id of posted.slice(1, 5)) {
        await ledger.owner.connection.call('books.voidEntry', { id })
    }
    for (const id of posted.slice(5, 8)) {
        const args = { id, newId: newId(), date: '2030-07-01' }
        await ledger.owner.connection.call('books.reverseEntry', args)
    }
    for (const date of ['2029-05-10', '2030-05-02', '2030-05-10']) {
        const draft = await ledger.draft(randomLines(), { date })
        // No write path gives the line of a draft a date, and `posted` is the second guard
        ledger.raw('UPDATE books_journal_lines SET date = ? WHERE entry = ?', date, draft.id)
    }

    accounts = ledger
        .raw<{ id: string; number: string; full_name: string; type: string; detail_type: string }>(
            'SELECT id, number, full_name, type, detail_type FROM books_accounts WHERE book = ?',
            main
        )
        .map(({ number, full_name, ...one }) => ({
            ...one,
            label: number ? `${number} ${full_name}` : full_name,
        }))
    lines = ledger.raw<Line>(
        `SELECT l.account, l.date, l.debit, l.credit FROM books_journal_lines l
         JOIN books_journal_entries e ON e.id = l.entry
         WHERE l.book = ? AND l.posted = 1 ORDER BY l.date, e.posted_at, l.position`,
        main
    )
})

afterAll(async () => {
    await world?.ledger.stop()
})

const isProfit = (type: string) => (profitAndLossTypes() as string[]).includes(type)
const onSide = ({ type }: Account, { debit, credit }: Line) =>
    (creditNormalTypes() as string[]).includes(type) ? credit - debit : debit - credit
const fiscalYear = (day: string) => Number(day.slice(0, 4)) + (day.slice(5, 7) >= '07' ? 1 : 0)
const total = (list: number[]) => list.reduce((sum, one) => sum + one, 0)
const typeOf = (id: string) => accounts.find(one => one.id === id) as Account

/** Credits less debits of the lines of income and expense that `takes` takes. */
const profit = (takes: (line: Line) => boolean) =>
    total(
        lines
            .filter(line => isProfit(typeOf(line.account).type) && takes(line))
            .map(line => line.credit - line.debit)
    )

const ownLines = (account: Account) => lines.filter(line => line.account === account.id)

function balanceSheetOf(day: string) {
    const retained = accounts.find(one => one.detail_type === 'retained_earnings') as Account
    const sheet = accounts.filter(one => !isProfit(one.type) && one !== retained)
    const balance = (account: Account) =>
        total(
            ownLines(account)
                .filter(line => line.date <= day)
                .map(line => onSide(account, line))
        )
    const ofGroup = (...types: string[]) =>
        total(sheet.filter(one => types.includes(one.type)).map(balance))
    const earnings =
        total(
            ownLines(retained)
                .filter(line => line.date <= day)
                .map(line => onSide(retained, line))
        ) + profit(line => fiscalYear(line.date) < fiscalYear(day))
    const income = profit(line => fiscalYear(line.date) === fiscalYear(day) && line.date <= day)
    return {
        ...Object.fromEntries(sheet.map(one => [one.label, balance(one)])),
        'Total Assets': ofGroup(...typesInGroup('asset')),
        'Retained earnings': earnings,
        'Net income': income,
        'Total liabilities and equity':
            ofGroup(...typesInGroup('liability'), ...typesInGroup('equity')) + earnings + income,
    } as Record<string, number>
}

function generalLedgerOf(from: string, to: string) {
    const sections: Record<string, unknown> = {}
    for (const account of accounts) {
        const ofYear = (line: Line) =>
            !isProfit(account.type) || fiscalYear(line.date) === fiscalYear(from)
        let running = total(
            ownLines(account)
                .filter(line => line.date < from && ofYear(line))
                .map(line => onSide(account, line))
        )
        if (account.detail_type === 'retained_earnings') {
            const earlier = profit(line => fiscalYear(line.date) < fiscalYear(from))
            running += earlier
        }
        const opening = running
        const rows = ownLines(account)
            .filter(line => line.date >= from && line.date <= to)
            .map(line => {
                running += onSide(account, line)
                return [line.debit || null, line.credit || null, running]
            })
        if (rows.length > 0 || opening !== 0) {
            sections[account.label] = { opening, lines: rows, ending: running }
        }
    }
    return sections
}

async function run(spec: object, params: object): Promise<RunAnswer> {
    const answer = await world.calls.run('reader', world.main, spec, params)
    expect(answer.status, answer.text.slice(0, 1000)).toBe(200)
    expect(answer.body.rows?.length, 'one page has all rows').toBeLessThan(200)
    return answer.body
}

describe('the reports against the sums of the posted lines', () => {
    test.each([
        '2029-02-28',
        '2029-06-30',
        '2030-05-20',
        '2030-06-30',
        '2030-07-01',
    ])('the Balance Sheet of %s', async asOf => {
        const body = await run(balanceSheet.spec as object, { asOf })
        const found = new Map(
            (body.rows ?? [])
                .filter(({ kind }) => kind !== 'detail' && kind !== 'opening')
                .map(({ label, cells }) => [label, [cells.current, cells.prior]])
        )
        const priorDay = `${Number(asOf.slice(0, 4)) - 1}${asOf.slice(4)}`
        const [current, prior] = [balanceSheetOf(asOf), balanceSheetOf(priorDay)]
        for (const label of Object.keys(current)) {
            const want = [current[label], prior[label]]
            // An account with no balance on both days has no row
            expect(found.get(label) ?? [0, 0], label).toEqual(want)
        }
    })

    test.each([
        ['2030-05-06', '2030-05-20'],
        ['2030-05-01', '2030-05-31'],
        ['2029-06-15', '2029-07-15'],
        ['2030-06-30', '2030-06-30'],
    ])('the General Ledger from %s to %s', async (from, to) => {
        const body = await run(generalLedger.spec as object, { period: { from, to } })
        const sections: Record<string, { opening: unknown; lines: unknown[][]; ending: unknown }> =
            {}
        let open = {
            opening: undefined as unknown,
            lines: [] as unknown[][],
            ending: undefined as unknown,
        }
        for (const { kind, label, cells } of body.rows ?? []) {
            if (kind === 'group') {
                open = { opening: undefined, lines: [], ending: undefined }
                sections[label ?? ''] = open
            } else if (kind === 'opening') open.opening = cells.balance
            else if (kind === 'detail') open.lines.push([cells.debit, cells.credit, cells.balance])
            else if (kind === 'subtotal') open.ending = cells.balance
        }
        expect(sections).toEqual(generalLedgerOf(from, to))
    })
})
