import { describe, expect, it } from 'vitest'
import { entryActions, entryChangeNote, isJournalForm } from './entry-actions'

const posted = { status: 'posted', origin: 'manual', doc_type: 'journal', isReversed: false }
const draft = { ...posted, status: 'draft' }
const actionsOf = (entry: typeof posted, canWrite = true) => entryActions(entry, canWrite)

describe('entryActions', () => {
    it('gives a writer on a posted manual entry open, edit, reverse and void', () => {
        expect(actionsOf(posted)).toEqual(['open', 'edit', 'reverse', 'void'])
    })

    it('removes reverse once reversed', () => {
        expect(actionsOf({ ...posted, isReversed: true })).toEqual(['open', 'edit', 'void'])
    })

    it('gives a draft open and delete', () => {
        expect(actionsOf(draft)).toEqual(['open', 'delete'])
    })

    it('gives a void entry and a void reversal open only', () => {
        expect(actionsOf({ ...posted, status: 'void' })).toEqual(['open'])
        expect(actionsOf({ ...posted, origin: 'void_reversal' })).toEqual(['open'])
    })

    it('gives a reader open only for any entry', () => {
        for (const status of ['draft', 'posted', 'void']) {
            expect(actionsOf({ ...posted, status }, false)).toEqual(['open'])
        }
    })

    it('offers no edit of a reversal: a correction keeps the origin', () => {
        for (const origin of ['reversal', 'auto_reversal']) {
            expect(actionsOf({ ...posted, origin })).toEqual(['open', 'reverse', 'void'])
            expect(actionsOf({ ...posted, origin, isReversed: true })).toEqual(['open', 'void'])
        }
    })

    // The screens of a transfer and of the opening balances do not exist yet
    it('offers no edit of a transfer or of an opening entry, and no reversal of a transfer', () => {
        expect(actionsOf({ ...posted, doc_type: 'transfer' })).toEqual(['open', 'void'])
        expect(actionsOf({ ...posted, origin: 'opening_balance' })).toEqual([
            'open',
            'reverse',
            'void',
        ])
    })

    // A document screen does not exist yet, and the server refuses each change here
    it('gives the entry of a document open only', () => {
        for (const doc_type of ['invoice', 'payment', 'write_off', 'inventory_adjustment']) {
            expect(actionsOf({ ...posted, origin: 'document', doc_type })).toEqual(['open'])
        }
    })
})

describe('entryChangeNote', () => {
    it('says that an inventory adjustment changes with its item or document', () => {
        expect(entryChangeNote('inventory_adjustment', 'document')).toBe(
            'Books posts this entry for an inventory item. It changes only when the opening stock of the item or the document it re-costs changes.'
        )
        expect(entryChangeNote('journal', 'manual')).toBeNull()
        expect(entryChangeNote('journal', 'reversal')).toBeNull()
    })

    it.each([
        ['transfer', 'manual', 'This is a transfer.'],
        ['journal', 'opening_balance', 'This is the opening balance entry.'],
        ['invoice', 'document', 'This entry belongs to a document.'],
    ])('says what a %s of origin %s is', (docType, origin, start) => {
        expect(entryChangeNote(docType, origin)).toContain(start)
    })
})

describe('isJournalForm', () => {
    it('is true for a journal entry that a person wrote, and for no other', () => {
        expect(isJournalForm({ doc_type: 'journal', origin: 'manual' })).toBe(true)
        for (const [doc_type, origin] of [
            ['transfer', 'manual'],
            ['journal', 'opening_balance'],
            ['journal', 'reversal'],
            ['invoice', 'document'],
        ] as const) {
            expect(isJournalForm({ doc_type, origin })).toBe(false)
        }
    })
})
