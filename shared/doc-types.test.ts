import { describe, expect, it } from 'vitest'
import { DOC_TYPES, docTypeLabel, nextNumberPreview, sequenceHelper } from './doc-types'

describe('DOC_TYPES', () => {
    it.each([
        ['journal', 'Journal entries', 'entry'],
        ['transfer', 'Transfers', 'transfer'],
        ['invoice', 'Invoices', 'invoice'],
        ['sales_receipt', 'Sales receipts', 'sales receipt'],
        ['credit_memo', 'Credit memos', 'credit memo'],
        ['refund_receipt', 'Refund receipts', 'refund receipt'],
        ['estimate', 'Estimates', 'estimate'],
        ['bill', 'Bills', 'bill'],
        ['purchase_order', 'Purchase orders', 'purchase order'],
        ['expense', 'Expenses', 'expense'],
        ['vendor_credit', 'Vendor credits', 'vendor credit'],
        ['payment', 'Payments', 'payment'],
        ['bill_payment', 'Bill payments', 'bill payment'],
        ['vendor_refund', 'Vendor refunds', 'vendor refund'],
        ['write_off', 'Write-offs', 'write-off'],
        ['deposit', 'Deposits', 'deposit'],
        ['inventory_adjustment', 'Inventory adjustments', 'inventory adjustment'],
        ['statement', 'Statements', 'statement'],
    ])('%s is "%s"', (docType, label, noun) => {
        expect(DOC_TYPES[docType]).toEqual({ label, noun })
        expect(docTypeLabel(docType)).toBe(label)
        expect(nextNumberPreview(docType, '', '1001')).toBe(`Next ${noun}: 1001`)
    })

    it('has no other type', () => {
        expect(Object.keys(DOC_TYPES)).toHaveLength(18)
    })
})

describe('sequenceHelper', () => {
    // Estimates, purchase orders and statements never post, so a save takes the number
    it.each([
        ['estimate', 'estimates saved'],
        ['purchase_order', 'purchase orders saved'],
        ['statement', 'statements saved'],
        ['bill', 'bills posted'],
        ['invoice', 'invoices posted'],
        ['deposit', 'deposits posted'],
        ['vendor_credit', 'vendor credits posted'],
        ['vendor_refund', 'vendor refunds posted'],
        ['inventory_adjustment', 'inventory adjustments posted'],
    ])('of %s says "%s"', (docType, words) => {
        expect(sequenceHelper(docType)).toContain(`applies to ${words} from now on.`)
    })

    it('says "entries" for the journal', () => {
        expect(sequenceHelper('journal')).toBe(
            'A new prefix applies to entries posted from now on. Numbers already issued do not change. The next number can move forward only.'
        )
    })
})

describe('docTypeLabel', () => {
    it('falls back to the raw doc type', () => {
        expect(docTypeLabel('quote')).toBe('quote')
    })
})

describe('nextNumberPreview', () => {
    it('joins prefix and number with no padding', () => {
        expect(nextNumberPreview('journal', 'JE-', '1001')).toBe('Next entry: JE-1001')
        expect(nextNumberPreview('journal', '', '1001')).toBe('Next entry: 1001')
        expect(nextNumberPreview('journal', 'JE-', '7')).toBe('Next entry: JE-7')
    })

    it('names the next transfer', () => {
        expect(nextNumberPreview('transfer', 'TR-', '4')).toBe('Next transfer: TR-4')
    })

    it('names the next invoice, which has no prefix', () => {
        expect(nextNumberPreview('invoice', '', '1001')).toBe('Next invoice: 1001')
    })

    it('uses a generic noun for an unknown doc type', () => {
        expect(nextNumberPreview('quote', 'Q-', '5')).toBe('Next number: Q-5')
    })

    it('shows no number for an invalid next number and does not throw', () => {
        for (const bad of ['', '1.5', 'abc']) {
            const preview = nextNumberPreview('journal', 'JE-', bad)
            expect(preview).toContain('Next entry')
            expect(preview).not.toMatch(/\d/)
        }
    })

    it('never prints exponent notation for a huge number', () => {
        const preview = nextNumberPreview('journal', 'JE-', '1'.padEnd(25, '0'))
        expect(preview).not.toMatch(/e\+/i)
        expect(preview).toBe('Next entry:')
    })

    it('falls back to the label only above 999999999', () => {
        expect(nextNumberPreview('journal', 'JE-', '1000000000')).toBe('Next entry:')
        expect(nextNumberPreview('journal', 'JE-', '999999999')).toBe('Next entry: JE-999999999')
    })

    it('reads leading zeros as the number', () => {
        expect(nextNumberPreview('journal', 'JE-', '007')).toBe('Next entry: JE-7')
    })
})
