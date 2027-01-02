// The General Ledger: each posted line of a period, one open section for each account in the order of the chart. A
// section starts with the balance before the period, runs a balance after each line and ends with the ending balance, all
// on the normal side of the account. The column Name waits for the customer and the vendor of a line

import type { ShippedReport } from '@tinycld/core/server/reports/registry'
import { bound, col, fld, link, lit, type Node, op, prm, rec, sumOf } from './build'
import { accountLabel, lineDescription, lineSplit, lineType } from './lines'
import { creditNormalTypes, profitAndLossTypes, typeRank } from './types'

const net = op('sub', fld('debit'), fld('credit'))
const storedNet = op('sub', fld('debit_total'), fld('credit_total'))

/** A debit less credit amount as the balance of the account of the section, on its normal side. */
const byNormal = (amount: Node) =>
    op(
        'if',
        op('in', rec('byAccount', 'type'), lit(creditNormalTypes())),
        op('sub', lit(0), amount),
        amount
    )

/**
 * The net of the account before the period: whole months from the month rows, and the lines of the first month of the
 * period before its first day, so that the cost does not grow with the history. An income or expense account counts the
 * fiscal year only, and the account of retained earnings adds the income and expense of the years before.
 */
function openingNet(): Node {
    const from = bound('period', 'from')
    const monthStart = op('startOfMonth', from)
    const pl = lit(profitAndLossTypes())
    const ofAccount = op('eq', link('account'), rec('byAccount', 'id'))
    const months = sumOf(
        'books.account_balances',
        storedNet,
        ofAccount,
        op('lt', fld('month_start'), monthStart),
        op(
            'or',
            op('not', op('in', fld('account', 'type'), pl)),
            op('gte', op('fiscalYear', fld('month_start')), op('fiscalYear', from))
        )
    )
    const monthToDate = sumOf(
        'books.journal_lines',
        net,
        ofAccount,
        op('eq', fld('posted'), lit(true)),
        op('gte', fld('date'), monthStart),
        op('lt', fld('date'), from)
    )
    const earlierProfit = sumOf(
        'books.account_balances',
        storedNet,
        op('in', fld('account', 'type'), pl),
        op('lt', op('fiscalYear', fld('month_start')), op('fiscalYear', from))
    )
    return op(
        'add',
        op('add', months, monthToDate),
        op(
            'if',
            op('eq', rec('byAccount', 'detail_type'), lit('retained_earnings')),
            earlierProfit,
            lit(0)
        )
    )
}

const blankZero = (amount: Node) => op('if', op('eq', amount, lit(0)), lit(null), amount)

const ACCOUNTS_PARAM = {
    id: 'accounts',
    type: 'choice',
    label: 'Accounts',
    multiple: true,
    optionsFrom: {
        source: 'books.accounts',
        value: [{ field: 'id' }],
        label: [{ field: 'full_name' }],
        group: [{ field: 'type' }],
        groupLabel: 'All {group} accounts',
        // The order of the chart, and not of the alphabet
        groupOrder: { by: 'declared' },
    },
}

const opening = openingNet()

const LAYOUTS = [
    {
        width: 'mobile',
        tracks: 3,
        cells: [
            { col: 'account', line: 1 },
            { col: 'type', line: 1 },
            { col: 'number', line: 1 },
            { col: 'description', line: 2, span: 3 },
            { col: 'split', line: 3, span: 3 },
            { col: 'debit', line: 4 },
            { col: 'credit', line: 4 },
            { col: 'balance', line: 4 },
        ],
    },
    {
        width: 'tablet',
        minWidth: '600px',
        tracks: 12,
        cells: [
            { col: 'account', line: 1, span: 2 },
            { col: 'type', line: 1, span: 2 },
            { col: 'number', line: 1, span: 2 },
            { col: 'debit', line: 1, span: 2 },
            { col: 'credit', line: 1, span: 2 },
            { col: 'balance', line: 1, span: 2 },
            { col: 'description', line: 2, span: 8 },
            { col: 'split', line: 2, span: 4 },
        ],
    },
]

const spec = {
    version: 4,
    source: 'books.journal_lines',
    params: [
        {
            id: 'period',
            type: 'dateRange',
            label: 'Period',
            default: { preset: 'thisMonthToDate' },
        },
        {
            id: 'rows',
            type: 'choice',
            label: 'Rows',
            options: [
                { value: 'active', label: 'With activity' },
                { value: 'all', label: 'All' },
            ],
            default: 'active',
        },
        ACCOUNTS_PARAM,
    ],
    filter: op(
        'and',
        op('eq', fld('posted'), lit(true)),
        op('between', fld('date'), prm('period')),
        op('in', col('account'), prm('accounts'))
    ),
    columns: [
        { id: 'account', label: 'Account / Date', path: [{ link: 'account' }] },
        { id: 'type', label: 'Type', formula: lineType },
        { id: 'number', label: 'No.', formula: fld('entry', 'number') },
        { id: 'description', label: 'Description', formula: lineDescription },
        { id: 'split', label: 'Split', formula: lineSplit() },
        // A side of 0 is blank on a line, and a row of a group adds the side
        {
            id: 'debit',
            label: 'Debit',
            formula: blankZero(fld('debit')),
            rollup: op('sum', fld('debit')),
        },
        {
            id: 'credit',
            label: 'Credit',
            formula: blankZero(fld('credit')),
            rollup: op('sum', fld('credit')),
        },
        {
            id: 'balance',
            label: 'Balance',
            formula: byNormal(op('add', opening, op('runningSum', net))),
            // `coalesce`: a section with no line in the period ends with its first balance
            rollup: byNormal(op('add', opening, op('coalesce', op('sum', net), lit(0)))),
        },
    ],
    groups: [
        {
            id: 'byAccount',
            col: 'account',
            open: true,
            subtotals: true,
            label: accountLabel('byAccount'),
            fill: { where: op('in', fld('id'), prm('accounts')) },
            having: op(
                'or',
                op('gt', op('count', fld('id')), lit(0)),
                op('ne', opening, lit(0)),
                op(
                    'and',
                    op('eq', prm('rows'), lit('all')),
                    op('eq', rec('byAccount', 'inactive'), lit(false))
                )
            ),
            opening: { label: 'Beginning balance', cells: { balance: byNormal(opening) } },
        },
    ],
    sort: [
        { formula: typeRank(rec('byAccount', 'type')) },
        { formula: rec('byAccount', 'number') },
        { formula: rec('byAccount', 'full_name') },
        // A key that reads a line orders the lines of each section
        { formula: fld('date') },
        { formula: fld('entry', 'posted_at') },
        { formula: fld('position') },
    ],
    // No `open`: the app has no page of an entry yet
    detail: { label: fld('date') },
    display: {
        oneLine: { minWidth: '1040px' },
        columns: {
            type: { minWidth: '12ch' },
            number: { minWidth: 'max-content' },
            split: { minWidth: '20ch' },
            description: { flexGrow: 2 },
            debit: { minWidth: 'max-content' },
            credit: { minWidth: 'max-content' },
            balance: { minWidth: 'max-content' },
        },
        layouts: LAYOUTS,
    },
}

export const generalLedger: ShippedReport = {
    key: 'books.general_ledger',
    title: 'General Ledger',
    description: 'Every posted line, grouped by account, for a period.',
    spec,
    revision: 1,
}
