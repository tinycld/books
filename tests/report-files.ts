// The check of an exported General Ledger: both files give the same rows, and each account has the numbers that a run
// of the report gives. Only test files import this file

import { unzipSync } from 'fflate'

/** A row of a file. `label` is a day (`2026-01-31`) on a line. Amounts are in cents. */
export interface FileRow {
    label: string
    type: string
    debit: number | null
    credit: number | null
    balance: number | null
}

/** What the runs of the report say of one account. */
export interface AccountTruth {
    label: string
    opening: unknown
    debit: unknown
    credit: unknown
    ending: unknown
}

const HEADINGS = 'Account / Date'
const COLUMNS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const cents = (value: number) => Math.round(value * 100)

function csvFields(line: string) {
    const fields: string[] = []
    const field = /("(?:[^"]|"")*"|[^,]*)(,|$)/gy
    for (let found = field.exec(line); found; found = field.exec(line)) {
        const [, text = '', comma] = found
        fields.push(text.startsWith('"') ? text.slice(1, -1).replaceAll('""', '"') : text)
        if (comma !== ',') break
    }
    return fields
}

function csvDay(text: string) {
    const found = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/.exec(text)
    if (!found) return text
    const [, month = '', day = '', year] = found
    return `${year}-${String(MONTHS.indexOf(month) + 1).padStart(2, '0')}-${day.padStart(2, '0')}`
}

const csvCents = (text: string) => (text === '' ? null : cents(Number(text)))

/** The rows of the CSV file below its headings. No cell of this report has a line break. */
export function csvRows(file: Uint8Array): FileRow[] {
    const lines = Buffer.from(file)
        .toString('utf8')
        .replace(/^\ufeff/, '')
        .split('\r\n')
    if (lines.pop() !== '') throw new Error('the CSV file does not end with a line end')
    const [headings = '', ...rows] = lines
    if (!headings.startsWith(HEADINGS)) throw new Error(`no headings: ${headings}`)
    return rows.map((line, at) => {
        const fields = csvFields(line)
        if (fields.length !== COLUMNS.length) throw new Error(`line ${at + 2}: ${line}`)
        const [label = '', type = '', , , , debit = '', credit = '', balance = ''] = fields
        return {
            label: csvDay(label),
            type,
            debit: csvCents(debit),
            credit: csvCents(credit),
            balance: csvCents(balance),
        }
    })
}

type Cell = { value: string | number; format: string } | undefined

/** The number format of each style of the book, by the place of the style. */
function formatsOf(styles: string) {
    // 4 is a format that Excel has and that no file declares
    const codes = new Map([['4', '#,##0.00']])
    for (const [, id = '', code = ''] of styles.matchAll(
        /<numFmt numFmtId="(\d+)" formatCode="([^"]*)"/g
    )) {
        codes.set(id, code)
    }
    const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? ''
    return [...xfs.matchAll(/<xf numFmtId="(\d+)"/g)].map(found => codes.get(found[1]) ?? '')
}

function cellsOf(row: string, formats: readonly string[]): Cell[] {
    const cells: Cell[] = []
    for (const found of row.matchAll(/<c r="([A-Z])\d+" s="(\d+)"(?:\/>| ?([^>]*)>(.*?)<\/c>)/g)) {
        const [, column = '', style, attributes = '', body = ''] = found
        const text = /<t[^>]*>(.*?)<\/t>/.exec(body)?.[1]
        const number = /<v>(.*?)<\/v>/.exec(body)?.[1]
        if (text === undefined && number === undefined) continue
        const value = attributes.includes('inlineStr') ? (text ?? '') : Number(number)
        cells[COLUMNS.indexOf(column)] = { value, format: formats[Number(style)] ?? '' }
    }
    return cells
}

/** An amount of a sheet is a number with a money format, and never a text. */
function sheetCents(cell: Cell, place: string) {
    if (cell === undefined) return null
    const { value, format } = cell
    if (typeof value !== 'number' || !format.includes('0.00')) {
        throw new Error(`${place}: not an amount: ${value} (${format})`)
    }
    return cents(value)
}

/**
 * The label of a row. The export of core writes it as a text, also the day of a line, with spaces for the depth: a
 * spreadsheet cannot sort or filter those days. A date cell is read too.
 */
function sheetLabel(cell: Cell, place: string) {
    if (cell === undefined) return ''
    const { value, format } = cell
    if (typeof value === 'string') return csvDay(value.trim())
    if (!format.includes('yy')) throw new Error(`${place}: not a date: ${value} (${format})`)
    return new Date(Date.UTC(1899, 11, 30) + value * 86_400_000).toISOString().slice(0, 10)
}

/** The rows of the sheet below its headings. It reads row by row: the XML of a large sheet is one long text. */
export function xlsxRows(file: Uint8Array): FileRow[] {
    // `unzipSync` refuses a zip that is cut or damaged
    const files = unzipSync(file)
    const text = (name: string) => Buffer.from(files[name] ?? new Uint8Array()).toString('utf8')
    const formats = formatsOf(text('xl/styles.xml'))
    const sheet = Buffer.from(files['xl/worksheets/sheet1.xml'] ?? new Uint8Array())
    if (!sheet.subarray(-24).toString().endsWith('</sheetData></worksheet>')) {
        throw new Error('the sheet has no end')
    }
    const rows: FileRow[] = []
    let isBelow = false
    for (let from = sheet.indexOf('<row '); from >= 0; from = sheet.indexOf('<row ', from + 1)) {
        const row = sheet.toString('utf8', from, sheet.indexOf('</row>', from))
        const cells = cellsOf(row, formats)
        if (!isBelow) {
            isBelow = cells[0]?.value === HEADINGS
            continue
        }
        const place = row.slice(0, 16)
        rows.push({
            label: sheetLabel(cells[0], place),
            type: String(cells[1]?.value ?? ''),
            debit: sheetCents(cells[5], place),
            credit: sheetCents(cells[6], place),
            balance: sheetCents(cells[7], place),
        })
    }
    return rows
}

interface Open {
    truth: AccountTruth
    lines: number
    debit: number
    credit: number
    balance: number
}

interface Expected {
    accounts: readonly AccountTruth[]
    linesOfAccount: number
    from: string
    to: string
}

/** What is wrong in the rows of a file; no text when all is right. */
export function wrongIn(
    rows: readonly FileRow[],
    { accounts, linesOfAccount, ...period }: Expected
) {
    const wrong: string[] = []
    const same = (place: string, found: unknown, expected: unknown) => {
        if (found !== expected && wrong.length < 20) {
            wrong.push(`${place}: ${String(found)}, expected ${String(expected)}`)
        }
    }
    const byLabel = new Map(accounts.map(truth => [truth.label, truth]))
    const done = new Set<string>()
    const all = { debit: 0, credit: 0, lines: 0 }
    let open: Open | undefined
    for (const row of rows.slice(0, -1)) {
        if (open === undefined) {
            const truth = byLabel.get(row.label)
            if (!truth || done.has(row.label)) {
                same('a row with no account', row.label, 'an account that has no rows yet')
                break
            }
            open = { truth, lines: 0, debit: 0, credit: 0, balance: Number.NaN }
            continue
        }
        const { label } = open.truth
        if (row.label === 'Beginning balance') {
            same(`${label}, first balance`, row.balance, open.truth.opening)
            open.balance = row.balance ?? Number.NaN
        } else if (row.label === `Total ${label}`) {
            same(`${label}, lines`, open.lines, linesOfAccount)
            same(`${label}, debit of the lines`, open.debit, open.truth.debit)
            same(`${label}, credit of the lines`, open.credit, open.truth.credit)
            same(`${label}, debit of the total`, row.debit, open.truth.debit)
            same(`${label}, credit of the total`, row.credit, open.truth.credit)
            same(`${label}, ending balance`, row.balance, open.truth.ending)
            same(`${label}, last running balance`, open.balance, open.truth.ending)
            done.add(label)
            all.debit += open.debit
            all.credit += open.credit
            all.lines += open.lines
            open = undefined
        } else {
            const isInPeriod = row.label >= period.from && row.label <= period.to
            same(`${label}, day ${row.label} in the period`, isInPeriod, true)
            const net = (row.debit ?? 0) - (row.credit ?? 0)
            const step = (row.balance ?? Number.NaN) - open.balance
            same(`${label}, running balance on ${row.label}`, Math.abs(step), Math.abs(net))
            open.balance = row.balance ?? Number.NaN
            open.lines += 1
            open.debit += row.debit ?? 0
            open.credit += row.credit ?? 0
        }
    }
    const last = rows.at(-1)
    same('accounts', done.size, accounts.length)
    same('lines', all.lines, linesOfAccount * accounts.length)
    same('last row', last?.label, 'Total')
    same('debit of the last row', last?.debit, all.debit)
    same('credit of the last row', last?.credit, all.credit)
    same('debit total and credit total', all.debit, all.credit)
    return wrong
}
