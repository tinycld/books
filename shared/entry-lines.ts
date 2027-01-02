// The lines of a journal entry as its form holds them: each amount is the typed text

/** `id` is the id that the record has, or gets at its first save. */
export interface EntryFormLine {
    id: string
    account: string
    debit: string
    credit: string
    memo: string
}

export type ParseAmount = (text: string) => number | null

/** The customer or the vendor of a line. The form does not show it yet, and a save must not lose it */
export interface LineParty {
    customer?: string
    vendor?: string
}

/** The columns of a line record that a save writes, besides its entry and its book. */
export interface EntryLineRecord {
    id: string
    account: string
    debit: number
    credit: number
    memo: string
    position: number
}

export function isBlankLine(line: EntryFormLine): boolean {
    return [line.account, line.debit, line.credit, line.memo].every(text => text.trim() === '')
}

export function dropBlankLines(lines: readonly EntryFormLine[]): EntryFormLine[] {
    return lines.filter(line => !isBlankLine(line))
}

export const amountOf = (text: string, parse: ParseAmount) => (text.trim() === '' ? 0 : parse(text))

/** What one line adds to the sums */
function lineSum(line: Pick<EntryFormLine, 'debit' | 'credit'>, parse: ParseAmount) {
    const debit = amountOf(line.debit, parse)
    const credit = amountOf(line.credit, parse)
    return {
        debit: BigInt(Math.max(debit ?? 0, 0)),
        credit: BigInt(Math.max(credit ?? 0, 0)),
        // A minus sign is a typing mistake, and a negative side stays out of the sums, so no total goes below zero
        isInvalid: debit === null || credit === null || debit < 0 || credit < 0,
        hasAmount: (debit ?? 0) !== 0 || (credit ?? 0) !== 0,
    }
}

export function sumLines(
    lines: readonly Pick<EntryFormLine, 'debit' | 'credit'>[],
    parse: ParseAmount
) {
    let debits = 0n
    let credits = 0n
    let hasInvalid = false
    for (const line of lines) {
        const sum = lineSum(line, parse)
        debits += sum.debit
        credits += sum.credit
        hasInvalid ||= sum.isInvalid
    }
    return totalsOf(debits, credits, hasInvalid)
}

function totalsOf(debits: bigint, credits: bigint, hasInvalid: boolean) {
    const limit = BigInt(Number.MAX_SAFE_INTEGER)
    const isTooLarge = debits > limit || credits > limit
    const debitCents = debits > limit ? 0 : Number(debits)
    const creditCents = credits > limit ? 0 : Number(credits)
    return {
        debits: debitCents,
        credits: creditCents,
        difference: Math.abs(debitCents - creditCents),
        isBalanced: debitCents === creditCents && !isTooLarge && !hasInvalid,
        isTooLarge,
        hasInvalid,
        bigTotal: Math.max(debitCents, creditCents),
    }
}

export type LineTotals = ReturnType<typeof sumLines>

const kept = (line: EntryFormLine, parse: ParseAmount) => {
    const isTyped = !isBlankLine(line)
    return { ...lineSum(line, parse), isTyped }
}

type Kept = ReturnType<typeof kept>

const NOTHING: Kept = {
    debit: 0n,
    credit: 0n,
    isInvalid: false,
    hasAmount: false,
    isTyped: false,
}

/** The sums of the lines, kept: a change of one line costs the work of that line, not of all lines. */
export function createLineSums(parse: ParseAmount) {
    let rows: Kept[] = []
    let debits = 0n
    let credits = 0n
    let invalid = 0
    let count = 0
    let withAmount = 0
    const listeners = new Set<() => void>()
    const read = () => ({ ...totalsOf(debits, credits, invalid > 0), count, withAmount })
    let snapshot = read()

    const add = (row: Kept, sign: 1 | -1) => {
        debits += sign === 1 ? row.debit : -row.debit
        credits += sign === 1 ? row.credit : -row.credit
        if (row.isInvalid) invalid += sign
        if (row.isTyped) count += sign
        if (row.hasAmount) withAmount += sign
    }
    const tell = () => {
        snapshot = read()
        for (const listener of listeners) listener()
    }
    return {
        reset(lines: readonly EntryFormLine[]) {
            debits = 0n
            credits = 0n
            invalid = 0
            count = 0
            withAmount = 0
            rows = lines.map(line => kept(line, parse))
            for (const row of rows) add(row, 1)
            tell()
        },
        change(index: number, line: EntryFormLine) {
            add(rows[index] ?? NOTHING, -1)
            rows[index] = kept(line, parse)
            add(rows[index], 1)
            tell()
        },
        /** The same object until the next change */
        read: () => snapshot,
        subscribe(listener: () => void) {
            listeners.add(listener)
            return () => {
                listeners.delete(listener)
            }
        },
    }
}

export type LineSums = ReturnType<typeof createLineSums>
export type KeptTotals = ReturnType<LineSums['read']>

export function moveLine<T>(lines: readonly T[], index: number, direction: -1 | 1): T[] {
    const target = index + direction
    const next = [...lines]
    const moved = next[index]
    const other = next[target]
    if (moved === undefined || other === undefined) return next
    next[index] = other
    next[target] = moved
    return next
}

export type LineColumn = 'account' | 'debit' | 'credit' | 'memo'

// Enter walks a line from left to right. The memo goes on to the account of the next line
const NEXT_IN_LINE = { account: 'debit', debit: 'credit', credit: 'memo' } as const

export function nextCell(index: number, column: LineColumn): { index: number; column: LineColumn } {
    if (column === 'memo') return { index: index + 1, column: 'account' }
    return { index, column: NEXT_IN_LINE[column] }
}

/** The server counts the saved lines, and no blank line is saved: "line n" is the n-th line with a value. */
export function formIndexOfLine(lines: readonly EntryFormLine[], lineNumber: number) {
    let seen = 0
    for (const [index, line] of lines.entries()) {
        if (isBlankLine(line)) continue
        seen += 1
        if (seen === lineNumber) return index
    }
    return -1
}

const FIELDS = ['account', 'debit', 'credit', 'memo', 'position'] as const

/** What a save writes to turn the saved lines into the new ones. A line that only moved is an update. */
export function linePlan(saved: readonly EntryLineRecord[], next: readonly EntryLineRecord[]) {
    const before = new Map(saved.map(row => [row.id, row]))
    const kept = new Set(next.map(row => row.id))
    return {
        inserts: next.filter(row => !before.has(row.id)),
        updates: next.filter(row => {
            const old = before.get(row.id)
            return old !== undefined && FIELDS.some(field => old[field] !== row[field])
        }),
        removes: saved.filter(row => !kept.has(row.id)).map(row => row.id),
    }
}
