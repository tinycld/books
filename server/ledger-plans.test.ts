// The plan of each raw statement of a post. The server makes the statistics of its database when it starts, at most one
// time in 24 hours in a process (G215): a table that then had 2 rows keeps those statistics when it has 500,000. With
// them, no statement must read a whole table

import { afterAll, beforeAll, expect, test } from 'vitest'
import { type Ledger, startLedger } from '../tests/ledger-world'
import { allocateNumber } from './access/sequences'
import * as statements from './ledger/sql'
import { balanceStatements } from './masters/balances'

const ASKED = { book: 'b', id: 'p' }

let ledger: Ledger

beforeAll(async () => {
    ledger = await startLedger()
    // The statistics of a database whose tables are small
    ledger.open(db => {
        db.exec('ANALYZE')
        db.exec('DELETE FROM sqlite_stat1')
        db.exec(`INSERT INTO sqlite_stat1 (tbl, idx, stat)
            SELECT m.tbl_name, m.name, '2 1 1 1' FROM sqlite_master AS m
            WHERE m.type = 'index' AND m.tbl_name LIKE 'books\\_%' ESCAPE '\\'`)
    })
})

afterAll(async () => {
    await ledger?.stop()
})

interface Statement {
    text: string
    values: (string | number)[]
}

/** The text and the values of the statement that `run` would send. */
async function sent(run: (db: never) => unknown): Promise<Statement> {
    const found: Statement[] = []
    const sql = async (parts: TemplateStringsArray, ...values: (string | number)[]) => {
        found.push({ text: parts.join('?'), values })
        // `lineSums` asks for its one row
        return [{}]
    }
    await run({ sql } as never)
    return found[0] as Statement
}

const checked = { entry: 'e', book: 'b', currency: 'USD', allowInactive: false }
const month = { entry: 'e', period: '2030-05' }
const rows = { entry: 'e', book: 'b', currency: 'USD', prefix: 'p' }

const STATEMENTS: Record<string, (db: never) => unknown> = {
    draftSum: db => statements.draftSum(db, 'e'),
    lineSums: db => statements.lineSums(db, checked),
    firstBadLine: db => statements.firstBadLine(db, checked),
    firstBadOpeningLine: db => statements.firstBadOpeningLine(db, 'e'),
    partiesById: db => statements.partiesById(db, { customers: '["c"]', vendors: '["v"]' }),
    partiesOfEntries: db => statements.partiesOfEntries(db, '["e"]'),
    isCustomerOnLines: db => statements.isCustomerOnLines(db, 'c'),
    isVendorOnLines: db => statements.isVendorOnLines(db, 'v'),
    transferLines: db => statements.transferLines(db, 'e'),
    openingOf: db => statements.openingOf(db, 'b'),
    stampLines: db =>
        statements.stampLines(db, 'e', {
            day: '2030-05-10',
            currency: 'USD',
            cardPayment: false,
            docType: 'journal',
        }),
    firstOverflow: db => statements.firstOverflow(db, month),
    addToMonths: db => statements.addToMonths(db, { ...rows, ...month, monthStart: '2030-05-01' }),
    addToTotals: db => statements.addToTotals(db, rows),
    setFullNames: db => statements.setFullNames(db, 'b'),
    levelsFrom: db => statements.levelsFrom(db, 'a', 5),
    reversalOf: db => statements.reversalOf(db, 'e'),
    voidReversalOf: db => statements.voidReversalOf(db, { entry: 'e', book: 'b' }),
    unmirrored: db => statements.unmirrored(db, { source: 'e', reversal: 'r' }),
    mirrorLines: db =>
        statements.mirrorLines(db, { source: 'e', reversal: 'r', day: '2030-05-10', prefix: 'p' }),
    dueReversals: db => statements.dueReversals(db, '2030-05-10', { id: '', on: '' }, 200),
    isDue: db => statements.isDue(db, '2030-05-10', 'e'),
    pendingBefore: db => statements.pendingBefore(db, 'b', '2030-05-31'),
    registerSums: db => {
        const may = { month: '2030-05', first: '2030-05-01', date: '2030-05-20' }
        return statements.registerSums(db, 'a', may, may)
    },
    nextMonth: db => statements.nextMonth(db, 'b', '2030-05'),
    staleRuns: db => statements.staleRuns(db, 1, 100),
    monthDrifts: db => statements.monthDrifts(db, 'b', '2030-05'),
    removeStrayMonths: db => statements.removeStrayMonths(db, 'b', '2030-05'),
    writeMonths: db =>
        statements.writeMonths(db, { book: 'b', period: '2030-05', currency: 'USD', prefix: 'p' }),
    totalDrifts: db => statements.totalDrifts(db, 'b'),
    removeStrayTotals: db => statements.removeStrayTotals(db, 'b'),
    writeTotals: db => statements.writeTotals(db, { book: 'b', currency: 'USD', prefix: 'p' }),
    entryDrifts: db => statements.entryDrifts(db, 'b', '2030-05'),
    lineDrifts: db => statements.lineDrifts(db, 'b', '2030-05'),
    // Not of `sql.ts`: a post takes its number with it
    allocateNumber: db => allocateNumber(db, 'b', 'journal').catch(() => undefined),
}

// A new statement needs its case here
test('each statement of the ledger has a case', () => {
    const names = Object.keys(STATEMENTS).filter(name => name !== 'allocateNumber')
    expect(names.sort()).toEqual(Object.keys(statements).sort())
})

function planOf({ text, values }: Statement) {
    return ledger.open(db =>
        db
            .prepare(`EXPLAIN QUERY PLAN ${text}`)
            .all(...values)
            .map(row => String(row.detail))
    )
}

// The other statements that read the lines by their party: each one searches the index of the party
const BY_PARTY: [string, string, (db: never) => unknown][] = [
    ['the balance of a customer', 'customer', db => balanceStatements.customer(db, ASKED)],
    ['the balance of a vendor', 'vendor', db => balanceStatements.vendor(db, ASKED)],
    ['the lines of a customer', 'customer', db => statements.isCustomerOnLines(db, 'c')],
    ['the lines of a vendor', 'vendor', db => statements.isVendorOnLines(db, 'v')],
]

test.each(BY_PARTY)('%s uses the index of the %s', async (_name, party, run) => {
    const plan = planOf(await sent(run))
    expect(plan.join('\n')).toMatch(
        new RegExp(`SEARCH (l|books_journal_lines) USING .*ix_books_journal_lines:${party} `)
    )
    expect(plan.filter(step => step.startsWith('SCAN'))).toEqual([])
})

test.each(Object.entries(STATEMENTS))('%s reads no whole table', async (_name, run) => {
    const plan = planOf(await sent(run))
    // A `SCAN` of a subquery or of a recursive list is its own rows
    const scans = plan.filter(step => /^SCAN (l|a|b|t|c|e|r|books_\w+)\b/.test(step))
    expect(scans, plan.join('\n')).toEqual([])
})
