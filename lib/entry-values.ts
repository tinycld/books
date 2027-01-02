// The values of the entry form, from a stored entry and for a new one
import { newId } from '@ferrobase/client'
import type { EntryFormLine, EntryLineRecord } from '../shared/entry-lines'
import type { EntryFormValues } from '../shared/entry-schema'
import type { EntryMoney } from './entry-money'

export const emptyLine = (): EntryFormLine => ({
    id: newId(),
    account: '',
    debit: '',
    credit: '',
    memo: '',
})

export const newEntryValues = (today: string): EntryFormValues => ({
    date: today,
    memo: '',
    autoReverseOn: '',
    lines: [emptyLine(), emptyLine()],
})

interface StoredHeader {
    date: string
    memo?: string | null
    auto_reverse_on?: string | null
}

interface StoredLine {
    id: string
    account: string
    debit?: number | null
    credit?: number | null
    memo?: string | null
    position?: number | null
}

/** The saved lines as a save compares them. They come sorted by position. */
export const recordsOf = (lines: readonly StoredLine[]): EntryLineRecord[] =>
    lines.map(line => ({
        id: line.id,
        account: line.account,
        debit: line.debit ?? 0,
        credit: line.credit ?? 0,
        memo: line.memo ?? '',
        position: line.position ?? 0,
    }))

export function storedValues(
    entry: StoredHeader,
    lines: readonly StoredLine[],
    money: EntryMoney
): EntryFormValues {
    return {
        date: entry.date,
        memo: entry.memo ?? '',
        autoReverseOn: entry.auto_reverse_on ?? '',
        lines: recordsOf(lines).map(({ position: _position, debit, credit, ...line }) => ({
            ...line,
            debit: money.text(debit),
            credit: money.text(credit),
        })),
    }
}

/** The party of each line that has one, by the id of the line. */
export const partiesOf = (
    lines: readonly { id: string; customer?: string | null; vendor?: string | null }[]
) =>
    Object.fromEntries(
        lines.map(line => [
            line.id,
            { customer: line.customer || undefined, vendor: line.vendor || undefined },
        ])
    )

/** A copy that a change of the form does not write to. */
export const copyValues = (values: EntryFormValues): EntryFormValues => ({
    ...values,
    lines: values.lines.map(line => ({ ...line })),
})

const LINE_FIELDS = ['id', 'account', 'debit', 'credit', 'memo'] as const

export function sameValues(a: EntryFormValues, b: EntryFormValues): boolean {
    if (a.date !== b.date || a.memo !== b.memo || a.autoReverseOn !== b.autoReverseOn) return false
    if (a.lines.length !== b.lines.length) return false
    return a.lines.every((line, index) =>
        LINE_FIELDS.every(field => line[field] === b.lines[index]?.[field])
    )
}
