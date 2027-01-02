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

describe('the refusals of a post', () => {
    it('holds each text', () => {
        expect([
            messages.REQUEST_NOT_VALID,
            messages.entryCannotMessage('Journal entry 1', 'void', 'posted'),
            messages.openingExistsMessage(messages.A_SAVED_DRAFT),
            messages.postClosedMessage('2030-05-31', '2030-05-10'),
            messages.AUTO_REVERSE_OF_REVERSAL,
            messages.AUTO_REVERSE_NOT_AFTER,
            messages.autoReverseClosedMessage('2030-05-31'),
            messages.TOO_FEW_LINES,
            messages.lineNegativeMessage(1),
            messages.lineBothMessage(1),
            messages.lineEmptyMessage(1),
            messages.lineLargeMessage(1),
            messages.lineNoAccountMessage(1),
            messages.lineInactiveMessage(1, 'Till'),
            messages.lineCurrencyMessage(1, 'USD'),
            messages.unbalancedMessage('10.00', '9.00', '1.00'),
            messages.totalTooLargeMessage('2.00', '1.00'),
            messages.openingRepeatedMessage(3, 'Till'),
            messages.openingProfitAndLossMessage(2, 'Fees'),
            messages.openingPartyMessage(2),
            messages.TRANSFER_TWO_LINES,
            messages.TRANSFER_FROM_CREDIT,
            messages.TRANSFER_TO_DEBIT,
            messages.TRANSFER_SAME_ACCOUNT,
            messages.transferTypeMessage(2, 'Rent'),
            messages.TRANSFER_AUTO_REVERSE,
            messages.EDITED_MISSING,
            messages.balanceOverflowMessage('Till', '2030-05', '1.00'),
        ]).toEqual([
            'The request is not valid.',
            'Journal entry 1 cannot go from void to posted.',
            'Opening balances are already entered (a saved draft). Edit that entry.',
            'The books are closed through 2030-05-31. Ask a Books admin for a close-date override to post on 2030-05-10.',
            'A reversal cannot itself reverse automatically.',
            'The auto-reverse date must be after the entry date.',
            'The books are closed through 2030-05-31, so the auto-reverse date must be after it.',
            'A journal entry needs at least two lines.',
            'Line 1: amounts cannot be negative.',
            'Line 1 has both a debit and a credit. Use one per line.',
            'Line 1 has no amount. Enter an amount or remove the line.',
            'Line 1: the amount is too large.',
            'Line 1: the account does not exist.',
            'Line 1: account Till is inactive.',
            'Line 1: its currency does not match the entry (USD).',
            'Debits (10.00) do not equal credits (9.00). The entry is out of balance by 1.00.',
            'The entry total (2.00) is more than the largest amount Books can store (1.00).',
            'Opening balances: line 3 repeats Till. Enter one amount for each account.',
            'Opening balances: line 2 is on Fees, an income or expense account. Use asset, liability and equity accounts.',
            'Opening balances: line 2 names a customer or a vendor. An opening balance has neither.',
            'A transfer has two lines: the account the money comes from and the account it goes to.',
            'Line 1: a transfer moves money out of this account, so it takes a credit.',
            'Line 2: a transfer moves money into this account, so it takes a debit.',
            'Line 2: choose an account other than the one the money comes from.',
            'Line 2: Rent cannot be used in a transfer. Choose a bank, credit card, asset, liability or equity account.',
            'A transfer cannot reverse automatically.',
            'The entry being edited does not exist.',
            'Posting this entry would take the balance of Till for 2030-05 past the largest amount Books can store (1.00).',
        ])
    })
})

describe('the refusals of a void, a reversal and a close date', () => {
    it('holds each text', () => {
        const name = 'Journal entry 1'
        expect([
            messages.voidOfVoidMessage(name),
            messages.voidReversedMessage(name, '9'),
            messages.voidDocumentMessage('Invoice 1001', 'invoice'),
            messages.reverseNotPostedMessage(name, 'void'),
            messages.reverseVoidMessage(name),
            messages.REVERSE_TRANSFER,
            messages.reverseBeforeMessage('2030-05-10'),
            messages.alreadyReversedMessage(name, '9'),
            messages.REVERSAL_CONFLICT,
            messages.pendingAutoReversalMessage(name, '2030-06-01', '2030-06-30'),
        ]).toEqual([
            'Journal entry 1 records a void. It cannot be voided.',
            'Journal entry 1 is reversed by entry 9. Void that reversal first.',
            'Invoice 1001 is posted and voided from its invoice.',
            'Only a posted entry can be reversed. Journal entry 1 is void.',
            'Journal entry 1 records a void and cannot be reversed.',
            'A transfer cannot be reversed. Void it or edit it instead.',
            'A reversal cannot be dated before the entry it reverses (2030-05-10).',
            'Journal entry 1 is already reversed by entry 9.',
            'This reversal could not be saved. Try again.',
            'Journal entry 1 reverses automatically on 2030-06-01 and has not been reversed yet. Reverse or void it before closing through 2030-06-30.',
        ])
    })
})

describe('the texts of a rebuild of the balances', () => {
    it('holds each text', () => {
        expect([
            messages.REBUILD_ADMIN,
            messages.REPAIR_STOPPED,
            messages.REPAIR_ARCHIVED,
            messages.repairFailedMessage('2030-05', 'overflow'),
            messages.repairFailedMessage('2030-05', 'time'),
            messages.repairFailedMessage(messages.REPAIR_TOTALS, 'other'),
            messages.REPAIR_TOTALS_KEPT,
            messages.repairStuckMessage('2030-05'),
        ]).toEqual([
            'Only a Books admin can rebuild balances.',
            'The rebuild stopped before its end. Start it again.',
            'The book was archived during the rebuild. Take it out of the archive and start again.',
            '2030-05 could not be rebuilt. A sum is above the largest amount Books can store.',
            '2030-05 could not be rebuilt. It took too long.',
            'The totals of the accounts could not be rebuilt. The server had an error. The server log has the details.',
            'The totals of the accounts were not rebuilt, because a month could not be rebuilt.',
            'The rebuild could not go past 2030-05, because a date in it is not valid.',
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
