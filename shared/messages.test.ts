import { describe, expect, it } from 'vitest'
import * as messages from './messages'
import { sequenceUsedMessage } from './messages'

describe('the refusals of the journal', () => {
    it('holds each text of the drafts', () => {
        const name = 'Journal entry 1'
        expect([
            messages.ENTRY_CONFLICT,
            messages.entryPostedMessage(name, 'memo'),
            messages.entryVoidMessage(name),
            messages.entryPostedKeptMessage(name),
            messages.entryVoidKeptMessage(name),
            messages.linesOfPostedMessage(name),
            messages.linesOfVoidMessage(name),
            messages.LINE_MOVE,
            messages.tooManyLinesMessage(1000),
            messages.LINE_AMOUNT,
            messages.OTHER_BOOK,
            messages.FIELD_FIXED,
            messages.OPENING_TRANSFER,
            messages.REPLACES_DRAFT,
            messages.documentEntryMessage('Invoice 1001', 'invoice'),
            messages.editedStatusMessage(name, 'void'),
            messages.editedVoidMessage(name),
            messages.CORRECTION_DOC_TYPE,
            messages.CORRECTION_ORIGIN,
            messages.CORRECTION_OPENING,
            messages.entryDateMessage('"x" is bad'),
            messages.autoReverseDateMessage('"x" is bad'),
        ]).toEqual([
            'This entry changed after you opened it. Load it again, then review it before you save or post.',
            'Journal entry 1 is posted and cannot change (memo). Void it, or edit it to post a correction.',
            'Journal entry 1 is void and cannot change.',
            'Journal entry 1 is posted and cannot be deleted. Void it instead.',
            'Journal entry 1 is void and cannot be deleted.',
            'Journal entry 1 is posted, so its lines cannot change. Void the entry or edit it instead.',
            'Journal entry 1 is void, so its lines cannot change.',
            'A line cannot move to another journal entry.',
            'A journal entry can have at most 1000 lines.',
            'Line amounts are whole numbers from 0 to the largest amount.',
            'This belongs to a different book.',
            'This field cannot change.',
            'An opening balance entry cannot be a transfer.',
            'The entry this one replaces is a draft. Post it first, or edit the draft itself.',
            'Invoice 1001 is changed from its invoice: use Edit or Void there.',
            'Journal entry 1 is void and cannot be edited.',
            'Journal entry 1 records a void and cannot be edited.',
            'A correction must have the same document type as the entry it replaces.',
            'A correction must have the same origin as the entry it replaces.',
            'An opening balance entry can be edited only on the Opening balances screen.',
            'Date: "x" is bad.',
            'Auto-reverse date: "x" is bad.',
        ])
    })
})

describe('sequenceUsedMessage', () => {
    it('names the highest used number and the first free number', () => {
        expect(sequenceUsedMessage(1004)).toBe(
            'Numbers up to 1004 are already used. The next number must be 1005 or higher.'
        )
    })
})
