import { describe, expect, test } from 'vitest'
import schema from '../schema'
import { ENTRY_TYPE_LABELS } from './entry-type-labels'

const valuesOf = (name: 'origin' | 'doc_type') => {
    const field = schema.compiled.collections.journal_entries?.fields[name]
    return field?.type === 'enum' ? field.values : []
}

describe('the labels of the types of an entry', () => {
    test('has the words of each origin and of each document type with a name of its own', () => {
        expect(ENTRY_TYPE_LABELS).toEqual({
            origins: {
                manual: 'Journal entry',
                reversal: 'Reversal',
                void_reversal: 'Void reversal',
                auto_reversal: 'Auto reversal',
                opening_balance: 'Opening balances',
            },
            docTypes: {
                transfer: 'Transfer',
                invoice: 'Invoice',
                sales_receipt: 'Sales receipt',
                credit_memo: 'Credit memo',
                bill: 'Bill',
                expense: 'Expense',
                payment: 'Payment',
                bill_payment: 'Bill payment',
                vendor_credit: 'Vendor credit',
                vendor_refund: 'Vendor refund',
                refund_receipt: 'Refund receipt',
                write_off: 'Write-off',
                deposit: 'Deposit',
                inventory_adjustment: 'Inventory adjustment',
            },
            reversalOrigins: ['reversal', 'void_reversal', 'auto_reversal'],
        })
    })

    // A document's entry has no label of its origin: its document type names it
    test('names each origin of the schema, and no other', () => {
        const origins = valuesOf('origin').filter(origin => origin !== 'document')
        expect(Object.keys(ENTRY_TYPE_LABELS.origins).sort()).toEqual([...origins].sort())
        for (const origin of ENTRY_TYPE_LABELS.reversalOrigins) expect(origins).toContain(origin)
    })

    test('names each document type of an entry but the journal', () => {
        const types = valuesOf('doc_type').filter(type => type !== 'journal')
        expect(Object.keys(ENTRY_TYPE_LABELS.docTypes).sort()).toEqual([...types].sort())
    })
})
