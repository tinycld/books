// The Balance Sheet: the balance of each account of assets, liabilities and equity on a day and on the same day a year
// before, in sections, classes and kinds, with retained earnings and net income computed in equity. Accrual only: the
// cash basis comes with its own source

import { ACCOUNT_TYPES } from '@tinycld/books/shared/account-types'
import type { ShippedReport } from '@tinycld/core/server/reports/registry'
import { col, fld, link, lit, lookup, type Node, op, prm, rec, sumOf } from './build'
import { accountLabel } from './lines'
import { creditNormalTypes, profitAndLossTypes, typesInGroup } from './types'

type Level = readonly [rank: number, label: string]

const CURRENT_ASSETS: Level = [1, 'Current assets']
const CURRENT_LIABILITIES: Level = [4, 'Current liabilities']

/** The class and the kind of each type of the sheet. A type with none sits directly below the level above. */
const PLACES: Readonly<Record<string, { class?: Level; kind?: Level }>> = {
    bank: { class: CURRENT_ASSETS, kind: [1, 'Bank accounts'] },
    accounts_receivable: { class: CURRENT_ASSETS, kind: [2, 'Accounts receivable'] },
    other_current_asset: { class: CURRENT_ASSETS, kind: [3, 'Other current assets'] },
    fixed_asset: { class: [2, 'Fixed assets'] },
    other_asset: { class: [3, 'Other assets'] },
    accounts_payable: { class: CURRENT_LIABILITIES, kind: [4, 'Accounts payable'] },
    credit_card: { class: CURRENT_LIABILITIES, kind: [5, 'Credit cards'] },
    other_current_liability: {
        class: CURRENT_LIABILITIES,
        kind: [6, 'Other current liabilities'],
    },
    long_term_liability: { class: [5, 'Long-term liabilities'] },
    equity: {},
}

const placed = ACCOUNT_TYPES.filter(({ key }) => key in PLACES)

const accountType = fld('account', 'type')

const placeRank = (level: 'class' | 'kind') =>
    op(
        'case',
        ...placed.flatMap(({ key }) => [
            op('eq', accountType, lit(key)),
            lit(PLACES[key]?.[level]?.[0] ?? null),
        ]),
        lit(null)
    )

function placeLabel(rank: Node, level: 'class' | 'kind') {
    const labels = new Map(
        placed.flatMap(({ key }) => {
            const found = PLACES[key]?.[level]
            return found ? [found] : []
        })
    )
    return op(
        'case',
        ...[...labels].flatMap(([value, label]) => [op('eq', rank, lit(value)), lit(label)]),
        lit(null)
    )
}

/** Debit and credit on the normal side of the account. It reads a line, or a month row. */
const signed = (debit: string, credit: string) =>
    op(
        'if',
        op('in', accountType, lit(creditNormalTypes())),
        op('sub', fld(credit), fld(debit)),
        op('sub', fld(debit), fld(credit))
    )

const day = prm('asOf')
const priorDay = op('addMonths', prm('asOf'), lit(-12))

const ofRow = op('eq', link('account'), rec('byAccount', 'id'))
const storedBefore = (on: Node) => [ofRow, op('lt', fld('month_start'), op('startOfMonth', on))]

/** The balance of the account of the row at the start of the month of `on`, from the month rows. */
const before = (on: Node) =>
    sumOf('books.account_balances', signed('debit_total', 'credit_total'), ...storedBefore(on))

/** The balance on `on`: the month rows before the month, and the lines of the month up to the day. */
const balanceAt = (on: Node) =>
    op(
        'add',
        before(on),
        sumOf(
            'books.journal_lines',
            signed('debit', 'credit'),
            ofRow,
            op('eq', fld('posted'), lit(true)),
            op('gte', fld('date'), op('startOfMonth', on)),
            op('lte', fld('date'), on)
        )
    )

/** Above 0 when the account has a posted line on or before the day of the rows of the report. */
const activity = (on: Node) =>
    op(
        'add',
        op(
            'coalesce',
            lookup('books.account_balances', 'count', fld('id'), ...storedBefore(on)),
            lit(0)
        ),
        op('count', fld('date'))
    )

/**
 * Credits less debits of the posted lines up to `on` that `which` takes: the month rows before the month of `on`, and
 * the lines of that month. `which` gets the name of the field with the day.
 */
function profitSum(on: Node, which: (dayField: string) => Node) {
    const monthStart = op('startOfMonth', on)
    return op(
        'add',
        sumOf(
            'books.account_balances',
            op('sub', fld('credit_total'), fld('debit_total')),
            op('lt', fld('month_start'), monthStart),
            which('month_start')
        ),
        sumOf(
            'books.journal_lines',
            op('sub', fld('credit'), fld('debit')),
            op('eq', fld('posted'), lit(true)),
            op('lte', fld('date'), on),
            op('gte', fld('date'), monthStart),
            which('date')
        )
    )
}

const isProfit = op('in', accountType, lit(profitAndLossTypes()))

/** The account of retained earnings, and the profit of the fiscal years before that of `on`. */
const retainedEarningsAt = (on: Node) =>
    profitSum(on, field =>
        op(
            'or',
            op('eq', fld('account', 'detail_type'), lit('retained_earnings')),
            op('and', isProfit, op('lt', op('fiscalYear', fld(field)), op('fiscalYear', on)))
        )
    )

/** The profit of the fiscal year that holds `on`, up to `on`. */
const netIncomeAt = (on: Node) =>
    profitSum(on, field =>
        op('and', isProfit, op('gte', op('fiscalYear', fld(field)), op('fiscalYear', on)))
    )

/** Change divided by the size of Prior year. The engine has no `abs`: it is the greater of x and 0 - x. */
const percentChange = op(
    'if',
    op('eq', col('prior'), lit(0)),
    lit(null),
    op(
        'mul',
        {
            op: 'div',
            args: [col('change'), op('max', col('prior'), op('sub', lit(0), col('prior')))],
            scale: 4,
        },
        lit(100)
    )
)

const FIGURE = { minWidth: 'max-content' }

const LAYOUTS = [
    {
        width: 'mobile',
        tracks: 3,
        cells: [
            { col: 'account', line: 1, span: 3 },
            { col: 'current', line: 2 },
            { col: 'prior', line: 2 },
            { col: 'change', line: 2 },
        ],
    },
    {
        width: 'tablet',
        minWidth: '600px',
        tracks: 4,
        cells: [
            { col: 'account', line: 1, span: 4 },
            { col: 'current', line: 2 },
            { col: 'prior', line: 2 },
            { col: 'change', line: 2 },
            { col: 'pct', line: 2 },
        ],
    },
]

const group = (id: string, column: string, more: object = {}) => ({
    id,
    col: column,
    open: true,
    subtotals: true,
    ...more,
})
/** A level that an account can have none of. */
const level = (id: string, column: string, of: 'class' | 'kind') =>
    group(id, column, { label: placeLabel(col(column), of), blank: 'skip', hideEmpty: true })

const ofEquity = (cells: (on: Node) => Node) => ({ current: cells(day), prior: cells(priorDay) })

const spec = {
    version: 4,
    source: 'books.journal_lines',
    params: [
        { id: 'asOf', type: 'asOf', label: 'As of', default: { preset: 'today' } },
        {
            id: 'rows',
            type: 'choice',
            label: 'Rows',
            options: [
                { value: 'nonzero', label: 'Non-zero' },
                { value: 'active', label: 'Active' },
            ],
            default: 'nonzero',
        },
    ],
    // Income, expense and retained earnings are read only by the two computed rows
    filter: op(
        'and',
        op('eq', fld('posted'), lit(true)),
        op('gte', fld('date'), op('startOfMonth', day)),
        op('lte', fld('date'), day),
        op('not', isProfit),
        op('ne', fld('account', 'detail_type'), lit('retained_earnings'))
    ),
    columns: [
        { id: 'account', label: 'Account', path: [{ link: 'account' }] },
        // A line shows its own amount, the row of an account the balance, and each row above adds the rows of accounts
        {
            id: 'current',
            label: 'Current',
            heading: day,
            total: 'rows',
            formula: signed('debit', 'credit'),
            rollup: op(
                'add',
                before(day),
                op('coalesce', op('sum', signed('debit', 'credit')), lit(0))
            ),
        },
        // Each line of the report is after the prior day, so its amount there is 0. The formula still reads the amount of
        // the line: a plain 0 has no currency, and core then refuses the percent
        {
            id: 'prior',
            label: 'Prior year',
            heading: priorDay,
            total: 'rows',
            formula: op(
                'coalesce',
                op('if', op('lte', fld('date'), priorDay), signed('debit', 'credit'), lit(null)),
                lit(0)
            ),
            rollup: balanceAt(priorDay),
        },
        {
            id: 'change',
            label: 'Change',
            detail: 'blank',
            formula: op('sub', col('current'), col('prior')),
        },
        {
            id: 'pct',
            label: '% change',
            format: 'percent',
            detail: 'blank',
            formula: percentChange,
        },
        {
            id: 'side',
            hidden: true,
            formula: op(
                'case',
                op('in', accountType, lit(typesInGroup('asset'))),
                lit('asset'),
                op('in', accountType, lit(typesInGroup('liability'))),
                lit('liability'),
                lit('equity')
            ),
        },
        { id: 'cls', hidden: true, formula: placeRank('class') },
        { id: 'knd', hidden: true, formula: placeRank('kind') },
    ],
    groups: [
        group('section', 'side'),
        level('class', 'cls', 'class'),
        level('kind', 'knd', 'kind'),
        {
            id: 'byAccount',
            col: 'account',
            label: accountLabel('byAccount'),
            // An account with no line in the month of the day has no row of its own to start from
            fill: {
                where: op(
                    'and',
                    op('not', op('in', fld('type'), lit(profitAndLossTypes()))),
                    op('ne', fld('detail_type'), lit('retained_earnings'))
                ),
            },
            having: op(
                'or',
                op('and', op('eq', prm('rows'), lit('active')), op('gt', activity(day), lit(0))),
                op('ne', col('current'), lit(0)),
                op('ne', col('prior'), lit(0))
            ),
            opening: {
                label: 'Balance before {value}',
                labelValue: day,
                labelBucket: 'month',
                cells: { current: before(day), prior: balanceAt(priorDay) },
            },
        },
    ],
    layout: [
        { section: 'assets', title: 'Assets', key: 'asset' },
        { section: 'liabilities', title: 'Liabilities', key: 'liability' },
        { section: 'equity', title: 'Equity', key: 'equity' },
        {
            row: 'retainedEarnings',
            label: 'Retained earnings',
            within: 'equity',
            cells: ofEquity(retainedEarningsAt),
        },
        { row: 'netIncome', label: 'Net income', within: 'equity', cells: ofEquity(netIncomeAt) },
        {
            row: 'totalLE',
            label: 'Total liabilities and equity',
            formula: op('add', { subtotal: 'liabilities' }, { subtotal: 'equity' }),
        },
    ],
    sort: [
        { col: 'cls' },
        { col: 'knd' },
        { formula: rec('byAccount', 'number') },
        { formula: rec('byAccount', 'full_name') },
        { formula: fld('date') },
        { formula: fld('entry', 'sequence') },
    ],
    // A line of an opened account reads "<date> · <number> · <memo>"
    detail: {
        label: op(
            'concat',
            fld('date'),
            lit(' · '),
            fld('entry', 'number'),
            lit(' · '),
            op('if', op('isEmpty', fld('memo')), fld('entry', 'memo'), fld('memo'))
        ),
    },
    display: {
        columns: {
            account: { minWidth: '12ch' },
            current: FIGURE,
            prior: FIGURE,
            change: FIGURE,
            pct: FIGURE,
        },
        layouts: LAYOUTS,
    },
}

export const balanceSheet: ShippedReport = {
    key: 'books.balance_sheet',
    title: 'Balance Sheet',
    description: 'What the business owns and owes on one day, beside the same day a year earlier.',
    spec,
    revision: 1,
}
