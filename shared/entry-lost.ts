// After a write that got no answer, only the stored rows say what happened. The content decides, not the revision:
// another person can have made the same number of writes
import type { EntryLineRecord, LineParty } from './entry-lines'

/** What one write of the form sends, and the parties that its lines then have. */
export interface EntryContent {
    date: string
    memo: string
    autoReverseOn: string
    lines: (EntryLineRecord & LineParty)[]
}

export interface StoredEntry extends EntryContent {
    status: string
    revision: number
}

export type LostVerdict = 'absent' | 'posted' | 'ours' | 'untouched' | 'other'

const FIELDS = ['id', 'account', 'debit', 'credit', 'memo', 'position'] as const

const PARTIES = ['customer', 'vendor'] as const

export function sameContent(a: EntryContent, b: EntryContent): boolean {
    if (a.date !== b.date || a.memo !== b.memo || a.autoReverseOn !== b.autoReverseOn) return false
    if (a.lines.length !== b.lines.length) return false
    const byId = new Map(b.lines.map(line => [line.id, line]))
    return a.lines.every(line => {
        const other = byId.get(line.id)
        return (
            other !== undefined &&
            FIELDS.every(field => line[field] === other[field]) &&
            // An empty field and an absent one both say: no party
            PARTIES.every(field => (line[field] || '') === (other[field] || ''))
        )
    })
}

/** `revision` is the one that the entry had before the write, 0 for an entry that it was to make. */
export function judgeLost(
    stored: StoredEntry | null,
    sent: EntryContent,
    revision: number
): LostVerdict {
    if (stored === null) return 'absent'
    if (stored.status === 'posted') return 'posted'
    if (stored.status !== 'draft') return 'other'
    if (sameContent(stored, sent)) return 'ours'
    return stored.revision === revision ? 'untouched' : 'other'
}
