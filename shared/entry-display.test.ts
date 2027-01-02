import { describe, expect, it } from 'vitest'
import {
    autoReversalOverdueAt,
    autoReversalState,
    autoReversalText,
    entryNumberText,
    entryStatusText,
    entryTotalText,
    formatDateTime,
    OVERDUE_MARK_TEXT,
    reversedByText,
    reversesText,
    settledReversal,
    stampText,
} from './entry-display'

describe('entryNumberText', () => {
    it('shows "Draft" for a draft with no number', () => {
        expect(entryNumberText({ number: '', status: 'draft' })).toBe('Draft')
    })

    it('shows the number of a posted entry', () => {
        expect(entryNumberText({ number: 'JE-1046', status: 'posted' })).toBe('JE-1046')
    })

    it('keeps the number of a void entry', () => {
        expect(entryNumberText({ number: 'JE-1046', status: 'void' })).toBe('JE-1046')
    })
})

describe('entryStatusText', () => {
    it('labels each status', () => {
        expect(entryStatusText('draft')).toBe('Draft')
        expect(entryStatusText('posted')).toBe('Posted')
        expect(entryStatusText('void')).toBe('Void')
    })
})

describe('reversesText', () => {
    it('names the reversed entry', () => {
        expect(reversesText('1046')).toBe('Reverses 1046')
    })

    it('does not claim a number that it does not have', () => {
        expect(reversesText(undefined)).toBe('Reverses …')
        expect(reversesText('')).toBe('Reverses …')
        expect(reversesText(null)).toBe('Reverses …')
    })
})

describe('stampText', () => {
    const at = Date.parse('2026-10-21T15:30:00Z')

    it('is empty when there is no time', () => {
        expect(stampText('Alice', null)).toBe('')
        expect(stampText(undefined, null)).toBe('')
    })

    it('shows the time alone when the name is missing or empty', () => {
        expect(stampText(undefined, at)).toBe(formatDateTime(at))
        expect(stampText('', at)).toBe(formatDateTime(at))
        expect(stampText(undefined, at)).toMatch(/^[A-Z][a-z]{2} \d{1,2}, \d{4}/)
    })

    it('shows the name before the time', () => {
        expect(stampText('Alice', at)).toBe(`Alice, ${formatDateTime(at)}`)
    })
})

describe('the state of an automatic reversal', () => {
    const ms = (iso: string) => Date.parse(iso)
    // Posted on May 31; reverses on June 1.
    const entry = {
        status: 'posted',
        auto_reverse_on: '2026-06-01',
        posted_at: Date.parse('2026-05-31T15:20:00Z'),
    }
    const posted = { id: 'r1', number: 'JE-1051', status: 'posted', date: '2026-06-01' }
    const voided = { ...posted, status: 'void' }
    const draft = { ...posted, status: 'draft' }

    it('is none with no date, for a draft, and for a void entry', () => {
        const now = ms('2026-07-01T00:00:00Z')
        expect(autoReversalState({ ...entry, auto_reverse_on: null }, [], now)).toBe('none')
        expect(autoReversalState({ ...entry, status: 'draft' }, [], now)).toBe('none')
        expect(autoReversalState({ ...entry, status: 'void' }, [posted], now)).toBe('none')
    })

    it('is reversed when a posted reversal exists, whatever the clock says', () => {
        expect(autoReversalState(entry, [draft, posted], ms('2026-05-31T16:00:00Z'))).toBe(
            'reversed'
        )
        expect(autoReversalState(entry, [voided, posted], ms('2026-07-01T00:00:00Z'))).toBe(
            'reversed'
        )
    })

    it('is canceled when the reversal was voided: the server does not reverse again', () => {
        expect(autoReversalState(entry, [voided], ms('2026-05-31T16:00:00Z'))).toBe('canceled')
        expect(autoReversalState(entry, [voided], ms('2026-07-01T00:00:00Z'))).toBe('canceled')
    })

    it('is scheduled before the date, and a draft reversal settles nothing', () => {
        expect(autoReversalState(entry, [], ms('2026-05-31T23:59:59Z'))).toBe('scheduled')
        expect(autoReversalState(entry, [draft], ms('2026-05-31T23:59:59Z'))).toBe('scheduled')
    })

    it('becomes overdue 5 minutes after the first sweep that could post it', () => {
        // The day starts at 00:00 UTC, and a sweep runs then.
        expect(autoReversalOverdueAt(entry)).toBe(ms('2026-06-01T00:05:00Z'))
        expect(autoReversalState(entry, [], ms('2026-06-01T00:04:59Z'))).toBe('scheduled')
        expect(autoReversalState(entry, [], ms('2026-06-01T00:05:00Z'))).toBe('overdue')
        expect(autoReversalState(entry, [draft], ms('2026-06-03T00:00:00Z'))).toBe('overdue')
    })

    it('uses the UTC day, not the local day', () => {
        // 23:30 on May 31 in New York is 03:30 UTC on June 1.
        expect(autoReversalState(entry, [], ms('2026-05-31T23:30:00-04:00'))).toBe('overdue')
    })

    it('waits for the sweep after the post when the entry is posted after its day began', () => {
        const late = { ...entry, posted_at: Date.parse('2026-06-03T10:20:00Z') }
        expect(autoReversalOverdueAt(late)).toBe(ms('2026-06-03T11:05:00Z'))
        expect(autoReversalState(late, [], ms('2026-06-03T10:21:00Z'))).toBe('scheduled')
        expect(autoReversalState(late, [], ms('2026-06-03T11:05:00Z'))).toBe('overdue')
    })

    // The sweep of 10:00 can run before a post at 10:00:00.000, so the next one counts.
    it('waits for the next sweep when the entry is posted exactly on a full hour', () => {
        const onTheHour = { ...entry, posted_at: Date.parse('2026-06-03T10:00:00Z') }
        expect(autoReversalOverdueAt(onTheHour)).toBe(ms('2026-06-03T11:05:00Z'))
    })

    it('has no overdue time without a date, and reads a bad stamp as the start of the day', () => {
        expect(autoReversalOverdueAt({ auto_reverse_on: null, posted_at: null })).toBeNull()
        expect(autoReversalOverdueAt({ auto_reverse_on: '2026-06-01', posted_at: null })).toBe(
            ms('2026-06-01T00:05:00Z')
        )
        expect(autoReversalOverdueAt({ auto_reverse_on: 'soon', posted_at: null })).toBeNull()
    })

    // A row this session just created has no field that the server stamps yet
    it('reads a row with no stamped fields without failing', () => {
        expect(autoReversalOverdueAt({})).toBeNull()
        expect(autoReversalOverdueAt({ auto_reverse_on: '2026-06-01' })).toBe(
            ms('2026-06-01T00:05:00Z')
        )
        expect(autoReversalState({ status: 'draft' }, [], ms('2026-07-01T00:00:00Z'))).toBe('none')
        expect(
            autoReversalState(
                { status: 'posted', auto_reverse_on: '2026-06-01' },
                [],
                ms('2026-07-01T00:00:00Z')
            )
        ).toBe('overdue')
    })
})

describe('the text of an automatic reversal', () => {
    const entry = { status: 'posted', auto_reverse_on: '2026-11-01' }
    const posted = { number: 'JE-1051', date: '2026-11-01' }

    it('is None with no date', () => {
        expect(autoReversalText('none', { status: 'posted', auto_reverse_on: null }, {})).toBe(
            'None'
        )
    })

    it('says Will reverse on only for a scheduled reversal', () => {
        expect(autoReversalText('scheduled', entry, {})).toBe('Will reverse on Nov 1, 2026')
        for (const state of ['none', 'reversed', 'canceled', 'overdue'] as const) {
            expect(autoReversalText(state, entry, { posted })).not.toContain('Will reverse')
        }
    })

    it('names the reversal that posted', () => {
        expect(autoReversalText('reversed', entry, { posted })).toBe(
            'Reversed on Nov 1, 2026 by JE-1051'
        )
    })

    it('tells the person what to do for an overdue reversal', () => {
        expect(autoReversalText('overdue', entry, {})).toBe(
            'The automatic reversal of Nov 1, 2026 did not post. Reverse or void this entry.'
        )
    })

    // The voided reversal can be one a person made on another day, so the text names
    // the reversing entry, not the auto-reverse date.
    it('names the voided reversing entry, and says it is not made again', () => {
        expect(autoReversalText('canceled', entry, { voided: { number: 'JE-1040' } })).toBe(
            'Not reversed. The reversing entry JE-1040 was voided, and Books does not reverse this entry again.'
        )
        expect(autoReversalText('canceled', entry, {})).toBe(
            'Not reversed. The reversing entry was voided, and Books does not reverse this entry again.'
        )
    })

    it('explains a date on a draft and on a void entry', () => {
        expect(autoReversalText('none', { ...entry, status: 'draft' }, {})).toBe(
            'Nov 1, 2026, after the entry is posted'
        )
        expect(autoReversalText('none', { ...entry, status: 'void' }, {})).toBe(
            'Nov 1, 2026. The entry is void, so Books does not reverse it.'
        )
    })
})

describe('settledReversal and reversedByText', () => {
    const posted = { id: 'r1', number: 'JE-1051', status: 'posted', date: '2026-11-01' }
    const voided = { id: 'r0', number: 'JE-1040', status: 'void', date: '2026-10-01' }
    const draft = { id: 'r2', number: '', status: 'draft', date: '2026-11-02' }

    it('picks the posted and the void reversal, never a draft', () => {
        expect(settledReversal([draft, voided, posted])).toEqual({ posted, voided })
        expect(settledReversal([draft])).toEqual({ posted: undefined, voided: undefined })
    })

    it('links only a posted reversal', () => {
        expect(reversedByText(posted)).toBe('Reversed by JE-1051')
        expect(reversedByText(undefined)).toBeUndefined()
    })

    it('has a short mark for the journal list', () => {
        expect(OVERDUE_MARK_TEXT).toBe('Reversal overdue')
    })
})

describe('stampText with an stamp that is no time', () => {
    it('returns an empty string, with no trailing comma', () => {
        expect(stampText('Test User', Number.NaN)).toBe('')
        expect(stampText(undefined, Number.NaN)).toBe('')
    })
})

describe('entryTotalText', () => {
    it('shows a dash for a row the server has not stamped a total on yet', () => {
        expect(entryTotalText({}, 'USD')).toBe('\u2014')
    })

    it('formats a stamped total, including zero', () => {
        expect(entryTotalText({ total: 123456 }, 'USD')).toBe('$1,234.56')
        expect(entryTotalText({ total: 0 }, 'USD')).toBe('$0.00')
    })
})
