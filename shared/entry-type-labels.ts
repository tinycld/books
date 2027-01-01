// The one table of the labels of the type of an entry, for the register and the reports. An origin names the entry,
// unless its document type has a label and the entry is no reversal. A document's entry has no label of its origin
export const ENTRY_TYPE_LABELS = {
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
    /** The origins whose label names the entry that they reverse: "Reversal of JE-12" */
    reversalOrigins: ['reversal', 'void_reversal', 'auto_reversal'],
} as const
