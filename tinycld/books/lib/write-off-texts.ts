// The texts of the write-off screens. No imports: the fixtures and the plain-Node seed
// read this module too.

// The words the reference shows (spec §3.2–§3.6). `{number}`, `{customer}`, `{date}` and
// the amounts stand where the screens fill them in.
export const WRITE_OFF_TEXTS = {
    amountLabel: 'Amount to write off',
    amountWrittenOffLabel: 'Amount written off',
    reasonPlaceholder: 'Why the balance will not be collected',
    staysPosted: 'The invoice stays posted. Its balance due becomes $0.00.',
    taxStaysOwed: 'Its sales tax of $80.00 stays owed to the tax agency.',
    dateRequired: 'Enter a date',
    dateBeforeInvoice: 'Date the write-off on or after the invoice date, Sep 14, 2026.',
    accountRequired: 'Choose an account',
    noAccount: 'Add an expense account to the chart of accounts',
    loadFailed: 'Books could not load the accounts for the write-off.',
    balanceChanged:
        'The open balance of invoice 1009 is now $300.00. Check it and write it off again.',
    toast: 'Invoice 1009 written off: $400.00',
    invoiceRefused: 'This invoice is written off. Void the write-off first.',
    sectionLoadFailed: 'Books could not load the write-offs of this invoice.',
    voidBody: "The invoice's balance due rises by $400.00 again.",
    voidConfirm: 'Void write-off',
    loadError: 'Books could not load this write-off.',
    notFound: 'This write-off does not exist',
    notChanged: 'A write-off is not changed. Void it and write the invoice off again.',
    transactionsEmpty: 'No write-offs for this customer',
} as const
