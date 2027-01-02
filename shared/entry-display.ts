// The texts of an entry in the list and on its page, and the state of its automatic reversal
import { formatMoney } from '@tinycld/core/shared/lib/money'
import { formatDay } from './register'

const STATUS_LABELS: Record<string, string> = { draft: 'Draft', posted: 'Posted', void: 'Void' }

/** A draft has no number yet; a void entry keeps the number it was posted with */
export function entryNumberText(entry: { number?: string | null; status: string }): string {
    if (!entry.number && entry.status === 'draft') return 'Draft'
    return entry.number ?? ''
}

/** A dash until the server has stamped the total of a new row */
export function entryTotalText(entry: { total?: number | null }, currency: string): string {
    if (entry.total === undefined || entry.total === null) return '\u2014'
    return formatMoney(entry.total, currency)
}

export const entryStatusText = (status: string) => STATUS_LABELS[status] ?? status

export function reversesText(number: string | null | undefined): string {
    return number ? `Reverses ${number}` : 'Reverses …'
}

/** A time in milliseconds, in the local time of the reader */
export function formatDateTime(at: number | null | undefined): string {
    if (at === null || at === undefined || Number.isNaN(at)) return ''
    return new Date(at).toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    })
}

export function stampText(userName: string | undefined, at: number | null | undefined): string {
    const when = formatDateTime(at)
    if (when === '') return ''
    return userName ? `${userName}, ${when}` : when
}

// Only a posted entry with a date is reversed. A posted reversal or a void one settles it: a void one is the void of a
// person, which the server does not undo by reversing again. A draft reversal settles nothing
export type AutoReversalState = 'none' | 'reversed' | 'canceled' | 'scheduled' | 'overdue'

export const OVERDUE_MARK_TEXT = 'Reversal overdue'

const HOUR_MS = 60 * 60 * 1000
// Time for the run to post and for its rows to reach the client
const RUN_GRACE_MS = 5 * 60 * 1000

interface Reversing {
    auto_reverse_on?: string | null
    posted_at?: number | null
}

/**
 * The first moment at which the reversal is overdue, or null with no date. The server runs at each full hour, UTC, and
 * posts a reversal whose day has come. So the run that can post it is the first full hour at or after the later of the
 * start of that day and the time of the post
 */
export function autoReversalOverdueAt(entry: Reversing): number | null {
    if (!entry.auto_reverse_on) return null
    const dayStart = Date.parse(`${entry.auto_reverse_on}T00:00:00Z`)
    if (Number.isNaN(dayStart)) return null
    const postedAt = entry.posted_at ?? 0
    // The run of the hour of the post can start before the post
    const runAt = postedAt > dayStart ? (Math.floor(postedAt / HOUR_MS) + 1) * HOUR_MS : dayStart
    return runAt + RUN_GRACE_MS
}

export function autoReversalState(
    entry: Reversing & { status: string },
    reversals: readonly { status: string }[],
    nowMs: number
): AutoReversalState {
    if (!entry.auto_reverse_on || entry.status !== 'posted') return 'none'
    if (reversals.some(row => row.status === 'posted')) return 'reversed'
    if (reversals.some(row => row.status === 'void')) return 'canceled'
    const overdueAt = autoReversalOverdueAt(entry)
    return overdueAt !== null && nowMs >= overdueAt ? 'overdue' : 'scheduled'
}

export function settledReversal<R extends { status: string }>(reversals: readonly R[]) {
    return {
        posted: reversals.find(row => row.status === 'posted'),
        voided: reversals.find(row => row.status === 'void'),
    }
}

/** "Will reverse on" stands only for a scheduled reversal: the other states do not keep that promise */
export function autoReversalText(
    state: AutoReversalState,
    entry: { status: string; auto_reverse_on?: string | null },
    settled: {
        posted?: { number?: string | null; date: string }
        voided?: { number?: string | null }
    }
): string {
    if (!entry.auto_reverse_on) return 'None'
    const day = formatDay(entry.auto_reverse_on)
    const { posted, voided } = settled
    if (state === 'reversed') {
        return posted ? `Reversed on ${formatDay(posted.date)} by ${posted.number}` : 'Reversed'
    }
    if (state === 'canceled') {
        const name = voided ? `The reversing entry ${voided.number}` : 'The reversing entry'
        return `Not reversed. ${name} was voided, and Books does not reverse this entry again.`
    }
    if (state === 'scheduled') return `Will reverse on ${day}`
    if (state === 'overdue') {
        return `The automatic reversal of ${day} did not post. Reverse or void this entry.`
    }
    if (entry.status === 'draft') return `${day}, after the entry is posted`
    return `${day}. The entry is void, so Books does not reverse it.`
}

/** Only a posted reversal is linked: the server ignores a draft, and a void one frees the entry again */
export function reversedByText(posted: { number?: string | null } | undefined): string | undefined {
    return posted ? `Reversed by ${posted.number}` : undefined
}
