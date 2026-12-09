// The texts a sales document's shared layer shows, by kind (SalesDocumentKind.messages).
// Pure data with type imports only: lib/sales-document-kinds.ts reads it, and the
// generator loads that module in Node through forms/hosts.ts.

import type { DocumentPartyKey } from './sales-document-kinds'

// A document saved without a customer (a kind whose customer is optional): the Customer
// picker's clear choice, Bill to's empty text and the read view's Customer.
export const NO_CUSTOMER_TEXT = 'No customer'

// A document saved without a vendor (a kind whose vendor is optional): the Vendor
// picker's clear choice, its empty trigger and the read view's Vendor.
export const NO_VENDOR_TEXT = 'No vendor'

// The none text of a kind whose party is optional, by party: the picker's empty trigger
// and the read view's party name.
export const NO_PARTY_TEXT: Record<DocumentPartyKey, string> = {
    customer: NO_CUSTOMER_TEXT,
    vendor: NO_VENDOR_TEXT,
}

// The hint under a bill's Vendor's bill no.: the bill layout's description
// (forms/hosts.ts), which VendorRefField draws, also when a stored form has none.
export const VENDOR_REF_HINT = "The number on the vendor's bill"

// The hint under a vendor credit's Vendor's credit no.: the vendor credit layout's
// description (forms/hosts.ts), which VendorRefField draws, also when a stored form has
// none.
export const VENDOR_CREDIT_REF_HINT = "The number on the vendor's credit note"

// The hint under an expense's Ref no.: the layout's description (forms/hosts.ts).
export const EXPENSE_REF_HINT = 'Check number or card reference'

// The party address field's muted text when the picked party has no address, by party
// (DocumentPartyKey). An invoice's Bill to draws nothing then; a bill's Mailing address
// says so.
export const EMPTY_ADDRESS_TEXT: Record<'customer' | 'vendor', string> = {
    customer: '',
    vendor: 'No mailing address',
}

// The deposit and reference texts belong to the sales receipt only, so an invoice has
// none of them. `customerOnInvoices` is the kind's "<name> is on <documents>" text.
export type DocumentMessages = {
    percentTarget: string
    totalNegative: string
    totalTooLarge: string
    tooManyLines: string
    customerInactive: string
    customerOnInvoices: string
    needItemLine: string
    quantityNotPositive: string
    quantityDecimals: string
    quantityTooLarge: string
    rateMalformed: string
    rateTooLarge: string
    // A kind whose rate is never below 0 (a bill's: a discount is a negative account
    // line); a sales kind's rate may be negative and has none.
    rateNegative?: string
    percentRange: string
    percentDecimals: string
    noAccess: string
    notFound: string
    cannotEdit: string
    loadFailed: string
    customerLoadFailed: string
    bundleEmpty: string
    bundleLoadFailed: string
    pdfUnsaved: string
    // The button under `pdfUnsaved`: the kind's first save, in the words of its bar.
    pdfUnsavedSave: string
    pdfStale: string
    // Only the posting lifecycle offers Void, so a quote kind has no void text.
    voidBody?: string
    // A quote kind's: the invoice screen's notice at `?estimateId=` of an estimate that does
    // not convert (rejected, closed or already on an invoice).
    cannotConvert?: string
    // A quote kind's delete confirm: its title (`%s` is the number), body and action. A
    // posting kind's Delete draft keeps DeleteDraftDialog's own words.
    deleteTitle?: string
    deleteBody?: string
    deleteAction?: string
    depositInvalid?: string
    depositNone?: string
    depositLoadFailed?: string
    depositRequired?: string
    referenceTooLong?: string
    // A kind with a Vendor's <document> no. (`ref_no`): its text over 40 characters.
    refTooLong?: string
}

// The Amount cell of an account line (a bill's), the same on every kind that has one. The
// server refuses 0 with "Account line <n>: Enter an amount other than 0."
// (server/purchase_lines.go).
export const ACCOUNT_AMOUNT_MESSAGES = {
    zero: 'Enter an amount other than 0',
    malformed: 'Enter an amount like 1,234.50',
    tooLarge: 'The amount is too large',
} as const

// The invoice's texts. The first group is shown by the client and refused by the
// server with the same words (server/invoices.go); tests/document-messages.test.ts
// fails when they drift. PocketBase adds a final period to a server text that has
// none. `%s` is the customer's name: the client fills it with customerInactiveText,
// the server with refuseNamed.
export const INVOICE_MESSAGES = {
    dueBeforeDate: 'The due date cannot be before the invoice date',
    percentTarget: 'A percent line applies to the item or subtotal right above it',
    totalNegative: 'An invoice total cannot be below zero. Use a credit memo.',
    totalTooLarge: 'The invoice total is more than Books can store.',
    tooManyLines: 'An invoice can have at most 250 lines.',
    customerInactive: '%s is inactive. Choose an active customer.',
    customerOnInvoices: '%s is on invoices. Make it inactive instead.',
    // server/invoices.go msgInvoiceCorrectionCreditMemos: a correction that changes the
    // customer while a draft or posted credit memo names the invoice (credit memo spec
    // §3.10, Q18), shown under Customer.
    correctionCreditMemos:
        'Credit memos are made from this invoice, so its customer cannot change.',

    // Client only.
    needItemLine: 'Add at least one product or service line',
    quantityNotPositive: 'Enter a quantity more than 0',
    quantityDecimals: 'A quantity can have at most 2 decimals',
    quantityTooLarge: 'A quantity can be at most 1,000,000',
    rateMalformed: 'Enter a rate like 1,234.50',
    rateTooLarge: 'The rate is too large',
    percentRange: 'Enter a percent from -100 to 1000',
    percentDecimals: 'A percent can have at most 4 decimals',
    noAccess: 'You need bookkeeper access to create invoices',
    notFound: 'This invoice does not exist',
    cannotEdit: 'This invoice cannot be edited',
    loadFailed: 'Books could not load this invoice.',
    customerLoadFailed: 'Books could not load this customer.',
    bundleEmpty: 'This bundle has no active items',
    bundleLoadFailed: "Books could not load this bundle's items.",
    pdfUnsaved: 'Save a draft to see the PDF',
    pdfUnsavedSave: 'Save draft',
    pdfStale: 'Shows the last saved version',
    voidBody: 'A reversing entry is posted in the original period. The number is kept.',
} as const satisfies DocumentMessages & {
    dueBeforeDate: string
    voidBody: string
    correctionCreditMemos: string
}

// The sales receipt's texts. The first group is shown by the client and refused by the
// server with the same words (server/sales_receipts.go); tests/document-messages.test.ts
// fails when they drift. The deposit texts name Deposit to, which only a receipt has.
export const SALES_RECEIPT_MESSAGES = {
    percentTarget: INVOICE_MESSAGES.percentTarget,
    totalNegative: 'A sales receipt total cannot be below zero. Use a refund receipt.',
    totalTooLarge: 'The sales receipt total is more than Books can store.',
    tooManyLines: 'A sales receipt can have at most 250 lines.',
    customerInactive: '%s is inactive. Choose an active customer.',
    customerOnInvoices: '%s is on sales receipts. Make it inactive instead.',
    depositInvalid: 'Choose an active bank or Undeposited funds account',
    depositNone: 'Add a bank account or an Undeposited funds account to the chart of accounts',

    // Client only.
    needItemLine: INVOICE_MESSAGES.needItemLine,
    quantityNotPositive: INVOICE_MESSAGES.quantityNotPositive,
    quantityDecimals: INVOICE_MESSAGES.quantityDecimals,
    quantityTooLarge: INVOICE_MESSAGES.quantityTooLarge,
    rateMalformed: INVOICE_MESSAGES.rateMalformed,
    rateTooLarge: INVOICE_MESSAGES.rateTooLarge,
    percentRange: INVOICE_MESSAGES.percentRange,
    percentDecimals: INVOICE_MESSAGES.percentDecimals,
    noAccess: 'You need bookkeeper access to create sales receipts',
    notFound: 'This sales receipt does not exist',
    cannotEdit: 'This sales receipt cannot be edited',
    loadFailed: 'Books could not load this sales receipt.',
    customerLoadFailed: INVOICE_MESSAGES.customerLoadFailed,
    bundleEmpty: INVOICE_MESSAGES.bundleEmpty,
    bundleLoadFailed: INVOICE_MESSAGES.bundleLoadFailed,
    pdfUnsaved: INVOICE_MESSAGES.pdfUnsaved,
    pdfUnsavedSave: INVOICE_MESSAGES.pdfUnsavedSave,
    pdfStale: INVOICE_MESSAGES.pdfStale,
    voidBody: INVOICE_MESSAGES.voidBody,
    depositLoadFailed: 'Books could not load the deposit accounts.',
    depositRequired: 'Choose where the money was deposited',
    referenceTooLong: 'Reference no. can be at most 40 characters',
} as const satisfies DocumentMessages & { voidBody: string }

// The credit memo's texts. The first group is shown by the client and refused by the
// server with the same words (server/credit_memos.go, and the inactive customer text in
// server/invoices.go); tests/document-messages.test.ts fails when they drift. The
// zero-total Post rule is the server's only: the client shows its refusal. The line texts
// are the invoice's.
export const CREDIT_MEMO_MESSAGES = {
    percentTarget: INVOICE_MESSAGES.percentTarget,
    totalNegative: 'A credit memo total cannot be below zero. Use an invoice.',
    totalTooLarge: 'The credit memo total is more than Books can store.',
    tooManyLines: 'A credit memo can have at most 250 lines.',
    customerInactive: INVOICE_MESSAGES.customerInactive,
    customerOnInvoices: '%s is on credit memos. Make it inactive instead.',
    zeroTotal:
        'A credit memo with a total of zero cannot be posted. Add an amount or keep it as a draft.',

    // Client only.
    needItemLine: INVOICE_MESSAGES.needItemLine,
    quantityNotPositive: INVOICE_MESSAGES.quantityNotPositive,
    quantityDecimals: INVOICE_MESSAGES.quantityDecimals,
    quantityTooLarge: INVOICE_MESSAGES.quantityTooLarge,
    rateMalformed: INVOICE_MESSAGES.rateMalformed,
    rateTooLarge: INVOICE_MESSAGES.rateTooLarge,
    percentRange: INVOICE_MESSAGES.percentRange,
    percentDecimals: INVOICE_MESSAGES.percentDecimals,
    noAccess: 'You need bookkeeper access to create credit memos',
    notFound: 'This credit memo does not exist',
    cannotEdit: 'This credit memo cannot be edited',
    loadFailed: 'Books could not load this credit memo.',
    customerLoadFailed: INVOICE_MESSAGES.customerLoadFailed,
    bundleEmpty: INVOICE_MESSAGES.bundleEmpty,
    bundleLoadFailed: INVOICE_MESSAGES.bundleLoadFailed,
    pdfUnsaved: INVOICE_MESSAGES.pdfUnsaved,
    pdfUnsavedSave: INVOICE_MESSAGES.pdfUnsavedSave,
    pdfStale: INVOICE_MESSAGES.pdfStale,
    voidBody: INVOICE_MESSAGES.voidBody,
    // The notice at `?invoiceId=` of an invoice that is not posted or cannot be read.
    cannotCredit: 'This invoice cannot be credited',
} as const satisfies DocumentMessages & {
    zeroTotal: string
    voidBody: string
    cannotCredit: string
}

// The refund receipt's texts. The first group is shown by the client and refused by the
// server with the same words (server/refund_receipts.go, and the inactive customer text in
// server/invoices.go); tests/document-messages.test.ts fails when they drift. The deposit
// texts are Refund from's: the layer's deposit rule checks `refund_from` for this kind.
// There is no `depositRequired`: Refund from is required by its host, whose "Refund from
// is required" comes first.
export const REFUND_RECEIPT_MESSAGES = {
    percentTarget: INVOICE_MESSAGES.percentTarget,
    totalNegative: 'A refund receipt total cannot be below zero. Use a sales receipt.',
    totalTooLarge: 'The refund receipt total is more than Books can store.',
    tooManyLines: 'A refund receipt can have at most 250 lines.',
    customerInactive: INVOICE_MESSAGES.customerInactive,
    customerOnInvoices: '%s is on refund receipts. Make it inactive instead.',
    zeroTotal:
        'A refund receipt with a total of zero cannot be posted. Add an amount or keep it as a draft.',
    depositInvalid: SALES_RECEIPT_MESSAGES.depositInvalid,
    depositNone: SALES_RECEIPT_MESSAGES.depositNone,

    // Client only.
    needItemLine: INVOICE_MESSAGES.needItemLine,
    quantityNotPositive: INVOICE_MESSAGES.quantityNotPositive,
    quantityDecimals: INVOICE_MESSAGES.quantityDecimals,
    quantityTooLarge: INVOICE_MESSAGES.quantityTooLarge,
    rateMalformed: INVOICE_MESSAGES.rateMalformed,
    rateTooLarge: INVOICE_MESSAGES.rateTooLarge,
    percentRange: INVOICE_MESSAGES.percentRange,
    percentDecimals: INVOICE_MESSAGES.percentDecimals,
    noAccess: 'You need bookkeeper access to create refund receipts',
    notFound: 'This refund receipt does not exist',
    cannotEdit: 'This refund receipt cannot be edited',
    loadFailed: 'Books could not load this refund receipt.',
    customerLoadFailed: INVOICE_MESSAGES.customerLoadFailed,
    bundleEmpty: INVOICE_MESSAGES.bundleEmpty,
    bundleLoadFailed: INVOICE_MESSAGES.bundleLoadFailed,
    pdfUnsaved: INVOICE_MESSAGES.pdfUnsaved,
    pdfUnsavedSave: INVOICE_MESSAGES.pdfUnsavedSave,
    pdfStale: INVOICE_MESSAGES.pdfStale,
    voidBody: INVOICE_MESSAGES.voidBody,
    // The void dialog's body for a refund that pays out a credit memo's credit.
    payoutVoidBody: `${INVOICE_MESSAGES.voidBody} The credit memo's credit is unapplied again.`,
    referenceTooLong: SALES_RECEIPT_MESSAGES.referenceTooLong,
    // The notices at `?salesReceiptId=` and `?creditMemoId=` of a source that cannot be refunded.
    cannotRefundReceipt: 'This sales receipt cannot be refunded',
    cannotRefundMemo: 'This credit memo cannot be refunded',
    // A payout's cap and date rule (spec §3.3; Go msgRefundAboveCredit and
    // msgRefundBeforeCredit, the same words): the unapplied credit as money and the memo's
    // number; the memo's day as "Nov 12, 2026".
    payoutAboveCredit: 'The refund is more than the unapplied credit of %s on credit memo %s.',
    payoutBeforeCredit: "Date the refund on or after the credit memo's date, %s.",
    // The notice under a payout's link row in the form (spec §3.3).
    payoutNotice:
        'This refund pays out a credit. It lowers what Books owes the customer; income and sales tax were lowered by the credit memo.',
} as const satisfies DocumentMessages & {
    zeroTotal: string
    voidBody: string
    payoutVoidBody: string
    cannotRefundReceipt: string
    cannotRefundMemo: string
    payoutAboveCredit: string
    payoutBeforeCredit: string
    payoutNotice: string
}

// The bill's texts. The first group is shown by the client and refused by the server with
// the same words (server/bills.go, and the line texts in server/purchase_lines.go);
// tests/document-messages.test.ts fails when they drift.
// PocketBase adds a final period to a server text that has none, so the field rule
// `dueBeforeDate` has none here. A bill's party is a vendor: the `customer…` keys of the
// shared layer hold the vendor's texts. A bill has no percent lines, bundles or PDF; the
// type's texts for them are the invoice's and never show.
export const BILL_MESSAGES = {
    totalNegative: 'A bill total cannot be below zero. Use a vendor credit.',
    totalZero: 'A bill total must be more than zero to post.',
    totalTooLarge: 'The bill total is more than Books can store.',
    tooManyLines: 'A bill holds at most 250 lines.',
    customerInactive: '%s is inactive. Choose an active vendor.',
    customerOnInvoices: '%s is on bills. Make it inactive instead.',
    dueBeforeDate: "Due date can't be before the bill date",
    // The first `%s` is the vendor's name, the second the bill no., the third the bill
    // that has it: "Bill 1003", or "a draft bill" while it has no number.
    duplicateRef: '%s already has bill no. %s (%s).',
    accountInactive: 'Account line %d: %s is inactive. Choose an active account.',
    accountNotExpense:
        'Account line %d: %s is not an expense account. Choose an expense or cost of goods account.',
    productInactive: 'Product line %d: %s is inactive. Choose an active product or service.',
    productNotPurchased:
        'Product line %d: %s is not purchased. Turn on “I purchase this” for it first.',
    accountAmountZero: 'Account line %d: Enter an amount other than 0.',

    // Client only.
    percentTarget: INVOICE_MESSAGES.percentTarget,
    needItemLine: 'Add at least one account or product line',
    quantityNotPositive: INVOICE_MESSAGES.quantityNotPositive,
    quantityDecimals: INVOICE_MESSAGES.quantityDecimals,
    quantityTooLarge: INVOICE_MESSAGES.quantityTooLarge,
    rateMalformed: INVOICE_MESSAGES.rateMalformed,
    rateTooLarge: INVOICE_MESSAGES.rateTooLarge,
    // books_bill_lines.rate has min 0 (2100000013_create_books_bills.js).
    rateNegative: 'Enter a rate of 0 or more',
    percentRange: INVOICE_MESSAGES.percentRange,
    percentDecimals: INVOICE_MESSAGES.percentDecimals,
    noAccess: 'You need bookkeeper access to create bills',
    notFound: 'This bill does not exist',
    cannotEdit: 'This bill cannot be edited',
    loadFailed: 'Books could not load this bill.',
    customerLoadFailed: 'Books could not load this vendor.',
    bundleEmpty: INVOICE_MESSAGES.bundleEmpty,
    bundleLoadFailed: INVOICE_MESSAGES.bundleLoadFailed,
    pdfUnsaved: INVOICE_MESSAGES.pdfUnsaved,
    pdfUnsavedSave: INVOICE_MESSAGES.pdfUnsavedSave,
    pdfStale: INVOICE_MESSAGES.pdfStale,
    voidBody: INVOICE_MESSAGES.voidBody,
    refTooLong: "Vendor's bill no. can be at most 40 characters",
    // The delete-draft confirm's title and body (the draft dialog's own action and ids).
    deleteTitle: 'Delete this draft bill?',
    deleteBody: "This can't be undone.",
} as const satisfies DocumentMessages & {
    totalZero: string
    dueBeforeDate: string
    duplicateRef: string
    accountInactive: string
    accountNotExpense: string
    productInactive: string
    productNotPurchased: string
    accountAmountZero: string
    voidBody: string
    refTooLong: string
}

// The expense's texts. The first group is shown by the client and refused by the server
// with the same words (server/expenses.go, the vendor text in server/bills.go and the line
// texts in server/purchase_lines.go); tests/document-messages.test.ts fails when they
// drift. The zero-total Post rule is the server's only: the client shows its refusal. An
// expense's party is a vendor: the `customer…` keys of the shared layer hold the vendor's
// texts. An expense has no percent lines, bundles or PDF; the type's texts for them are
// the invoice's and never show.
export const EXPENSE_MESSAGES = {
    totalNegative: 'An expense total cannot be below zero.',
    totalZero: 'An expense total must be more than zero to post.',
    totalTooLarge: 'The expense total is more than Books can store.',
    tooManyLines: 'An expense holds at most 250 lines.',
    customerInactive: BILL_MESSAGES.customerInactive,
    customerOnInvoices: '%s is on expenses. Make it inactive instead.',
    // Under Paid from: an account that is not a bank or credit card account, and an
    // inactive one (`%s` is "<number> <name>").
    paidFromType: 'Choose a bank or credit card account.',
    paidFromInactive: '%s is inactive. Choose an active account.',
    // Under Ref no.: the check number, the Paid from account ("<number> <name>") and the
    // expense that has it: "Expense 1004", or "a draft expense" while it has no number.
    duplicateCheckNo: 'Check no. %s from %s is already on %s.',
    accountInactive: BILL_MESSAGES.accountInactive,
    accountNotExpense: BILL_MESSAGES.accountNotExpense,
    productInactive: BILL_MESSAGES.productInactive,
    productNotPurchased: BILL_MESSAGES.productNotPurchased,
    accountAmountZero: BILL_MESSAGES.accountAmountZero,

    // Client only.
    percentTarget: INVOICE_MESSAGES.percentTarget,
    needItemLine: BILL_MESSAGES.needItemLine,
    quantityNotPositive: INVOICE_MESSAGES.quantityNotPositive,
    quantityDecimals: INVOICE_MESSAGES.quantityDecimals,
    quantityTooLarge: INVOICE_MESSAGES.quantityTooLarge,
    rateMalformed: INVOICE_MESSAGES.rateMalformed,
    rateTooLarge: INVOICE_MESSAGES.rateTooLarge,
    // books_expense_lines.rate has min 0, as a bill line's.
    rateNegative: BILL_MESSAGES.rateNegative,
    percentRange: INVOICE_MESSAGES.percentRange,
    percentDecimals: INVOICE_MESSAGES.percentDecimals,
    noAccess: 'You need bookkeeper access to create expenses',
    notFound: 'This expense does not exist',
    cannotEdit: 'This expense cannot be edited',
    loadFailed: 'Books could not load this expense.',
    customerLoadFailed: BILL_MESSAGES.customerLoadFailed,
    bundleEmpty: INVOICE_MESSAGES.bundleEmpty,
    bundleLoadFailed: INVOICE_MESSAGES.bundleLoadFailed,
    pdfUnsaved: INVOICE_MESSAGES.pdfUnsaved,
    pdfUnsavedSave: INVOICE_MESSAGES.pdfUnsavedSave,
    pdfStale: INVOICE_MESSAGES.pdfStale,
    voidBody: INVOICE_MESSAGES.voidBody,
    referenceTooLong: 'Ref no. can be at most 40 characters',
    // The delete-draft confirm's title and body (the draft dialog's own action and ids).
    deleteTitle: 'Delete this draft expense?',
    deleteBody: "This can't be undone.",
} as const satisfies DocumentMessages & {
    totalZero: string
    paidFromType: string
    paidFromInactive: string
    duplicateCheckNo: string
    accountInactive: string
    accountNotExpense: string
    productInactive: string
    productNotPurchased: string
    accountAmountZero: string
    voidBody: string
    referenceTooLong: string
}

// The vendor credit's texts (vendor credit spec §3.5, §3.6). The first group is shown by
// the client and refused by the server with the same words (server/vendor_credits.go, the
// vendor text in server/bills.go and the line texts in server/purchase_lines.go);
// tests/document-messages.test.ts fails when they drift. The zero-total Post rule is the
// server's only: the client shows its refusal. A vendor credit's party is a vendor: the
// `customer…` keys of the shared layer hold the vendor's texts. It has no percent lines,
// bundles or PDF; the type's texts for them are the invoice's and never show.
export const VENDOR_CREDIT_MESSAGES = {
    totalNegative: 'A vendor credit total cannot be below zero. Use a bill.',
    totalZero: 'A vendor credit total must be more than zero to post.',
    totalTooLarge: 'The vendor credit total is more than Books can store.',
    tooManyLines: 'A vendor credit holds at most 250 lines.',
    customerInactive: BILL_MESSAGES.customerInactive,
    customerOnInvoices: '%s is on vendor credits. Make it inactive instead.',
    // The first `%s` is the vendor's name, the second the credit no., the third the credit
    // that has it: "Vendor credit 1002", or "a draft vendor credit" while it has no number.
    duplicateRef: '%s already has credit no. %s (%s).',
    accountInactive: BILL_MESSAGES.accountInactive,
    accountNotExpense: BILL_MESSAGES.accountNotExpense,
    productInactive: BILL_MESSAGES.productInactive,
    productNotPurchased: BILL_MESSAGES.productNotPurchased,
    accountAmountZero: BILL_MESSAGES.accountAmountZero,

    // Client only.
    percentTarget: INVOICE_MESSAGES.percentTarget,
    needItemLine: BILL_MESSAGES.needItemLine,
    quantityNotPositive: INVOICE_MESSAGES.quantityNotPositive,
    quantityDecimals: INVOICE_MESSAGES.quantityDecimals,
    quantityTooLarge: INVOICE_MESSAGES.quantityTooLarge,
    rateMalformed: INVOICE_MESSAGES.rateMalformed,
    rateTooLarge: INVOICE_MESSAGES.rateTooLarge,
    // books_vendor_credit_lines.rate has min 0, as a bill line's.
    rateNegative: BILL_MESSAGES.rateNegative,
    percentRange: INVOICE_MESSAGES.percentRange,
    percentDecimals: INVOICE_MESSAGES.percentDecimals,
    noAccess: 'You need bookkeeper access to create vendor credits',
    notFound: 'This vendor credit does not exist',
    cannotEdit: 'This vendor credit cannot be edited',
    loadFailed: 'Books could not load this vendor credit.',
    customerLoadFailed: BILL_MESSAGES.customerLoadFailed,
    bundleEmpty: INVOICE_MESSAGES.bundleEmpty,
    bundleLoadFailed: INVOICE_MESSAGES.bundleLoadFailed,
    pdfUnsaved: INVOICE_MESSAGES.pdfUnsaved,
    pdfUnsavedSave: INVOICE_MESSAGES.pdfUnsavedSave,
    pdfStale: INVOICE_MESSAGES.pdfStale,
    voidBody: INVOICE_MESSAGES.voidBody,
    refTooLong: "Vendor's credit no. can be at most 40 characters",
    // The delete-draft confirm's title and body (the draft dialog's own action and ids).
    deleteTitle: 'Delete this draft vendor credit?',
    deleteBody: "This can't be undone.",
} as const satisfies DocumentMessages & {
    totalZero: string
    duplicateRef: string
    accountInactive: string
    accountNotExpense: string
    productInactive: string
    productNotPurchased: string
    accountAmountZero: string
    voidBody: string
    refTooLong: string
}

// The estimate's texts. The first group is shown by the client and refused by the server
// with the same words (server/estimates.go); tests/document-messages.test.ts fails when
// they drift. The line texts are the invoice's. An estimate never posts, so it has no
// void text.
export const ESTIMATE_MESSAGES = {
    percentTarget: INVOICE_MESSAGES.percentTarget,
    totalNegative: 'An estimate total cannot be below zero.',
    totalTooLarge: 'The estimate total is more than Books can store.',
    tooManyLines: 'An estimate can have at most 250 lines.',
    customerInactive: '%s is inactive. Choose an active customer.',
    customerOnInvoices: '%s is on estimates. Make it inactive instead.',
    expirationBeforeDate: "Expiration date can't be before the estimate date",
    acceptedDateRequired: 'Enter the accepted date',
    // The delete refusals of an estimate an invoice names (server/estimates.go). The
    // first `%s` is the estimate's number, the second the invoice's.
    hasInvoice: 'Estimate %s has invoice %s. Set it to Rejected instead.',
    hasDraftInvoice: 'Estimate %s has a draft invoice. Set it to Rejected instead.',
    // The conversion refusals of the invoice made from an estimate
    // (server/estimate_conversion.go). `estimateCustomer` and `estimateCustomerInactive`
    // are refused under `customer`; the latter's `%s` is the customer's name.
    alreadyOnInvoice: 'Estimate %s is already on invoice %s.',
    alreadyOnDraftInvoice: 'Estimate %s is already on a draft invoice.',
    estimateCustomer: "An invoice from an estimate bills the estimate's customer.",
    estimateCustomerInactive: '%s is inactive. Make the customer active to convert this estimate.',

    // Client only.
    needItemLine: INVOICE_MESSAGES.needItemLine,
    quantityNotPositive: INVOICE_MESSAGES.quantityNotPositive,
    quantityDecimals: INVOICE_MESSAGES.quantityDecimals,
    quantityTooLarge: INVOICE_MESSAGES.quantityTooLarge,
    rateMalformed: INVOICE_MESSAGES.rateMalformed,
    rateTooLarge: INVOICE_MESSAGES.rateTooLarge,
    percentRange: INVOICE_MESSAGES.percentRange,
    percentDecimals: INVOICE_MESSAGES.percentDecimals,
    noAccess: 'You need bookkeeper access to create estimates',
    notFound: 'This estimate does not exist',
    cannotEdit: 'This estimate cannot be edited',
    loadFailed: 'Books could not load this estimate.',
    customerLoadFailed: INVOICE_MESSAGES.customerLoadFailed,
    bundleEmpty: INVOICE_MESSAGES.bundleEmpty,
    bundleLoadFailed: INVOICE_MESSAGES.bundleLoadFailed,
    pdfUnsaved: 'Save the estimate to see its PDF',
    // An estimate has no draft: the notice offers its bar's Save.
    pdfUnsavedSave: 'Save',
    pdfStale: INVOICE_MESSAGES.pdfStale,
    acceptedByTooLong: 'Accepted by can be at most 200 characters',
    cannotConvert: 'This estimate cannot be converted to an invoice',
    deleteTitle: 'Delete estimate %s?',
    deleteBody: "This can't be undone.",
    deleteAction: 'Delete estimate',
} as const satisfies DocumentMessages & {
    expirationBeforeDate: string
    acceptedDateRequired: string
    acceptedByTooLong: string
    hasInvoice: string
    hasDraftInvoice: string
    alreadyOnInvoice: string
    alreadyOnDraftInvoice: string
    estimateCustomer: string
    estimateCustomerInactive: string
    cannotConvert: string
    deleteTitle: string
    deleteBody: string
    deleteAction: string
}

// The purchase order's texts (purchase order spec, Messages). The first group is shown by
// the client and refused by the server with the same words (server/purchase_orders.go and
// server/purchase_order_receipts.go; the vendor, account and product texts of a bill's
// post are the bill's, in server/bills.go and server/purchase_lines.go);
// tests/document-messages.test.ts fails when they drift. PocketBase adds a final period
// to a server text that has none. `%d` is the line's number in its table, `%s` an amount,
// a quantity, a bill's number or an order's number as the key's comment says. A
// purchase order's party is a vendor: the `customer…` keys of the shared layer hold the
// vendor's texts. It has no percent lines and no bundles; the type's texts for them are
// the invoice's and never show. It never posts, so it has no void text.
export const PURCHASE_ORDER_MESSAGES = {
    totalNegative: 'A purchase order total cannot be below zero.',
    totalTooLarge: 'The purchase order total is more than Books can store.',
    tooManyLines: 'A purchase order holds at most 250 lines.',
    customerInactive: BILL_MESSAGES.customerInactive,
    // The vendor's delete refusal (server/vendors.go); `%s` is the vendor's name.
    customerOnInvoices: '%s is on purchase orders. Make it inactive instead.',
    accountInactive: BILL_MESSAGES.accountInactive,
    accountNotExpense: BILL_MESSAGES.accountNotExpense,
    productInactive: BILL_MESSAGES.productInactive,
    productNotPurchased: BILL_MESSAGES.productNotPurchased,
    accountAmountZero: BILL_MESSAGES.accountAmountZero,
    // The edit refusals of a line that posted bills name: the first `%s` is what the bills
    // hold (a quantity, or an amount in money text), the second the same bound.
    belowReceived: 'Product line %d: %s are received. The quantity cannot be below %s.',
    belowBilled: 'Account line %d: %s is billed. The amount cannot be below %s.',
    // A line a bill line names is not removed; `%s` is the bill's number.
    productLineOnBill: 'Product line %d is on bill %s and cannot be removed.',
    accountLineOnBill: 'Account line %d is on bill %s and cannot be removed.',
    productLineOnDraftBill: 'Product line %d is on a draft bill and cannot be removed.',
    accountLineOnDraftBill: 'Account line %d is on a draft bill and cannot be removed.',
    productKept: 'Product line %d: a line that a bill names keeps its product.',
    accountKept: 'Account line %d: a line that a bill names keeps its account.',
    vendorKept: 'Bills are made from this purchase order, so its vendor cannot change.',
    // The delete refusal; `%s` is the order's number.
    hasBills: 'Purchase order %s has bills. Close it instead.',
    closedNoEdit: 'A closed purchase order cannot be edited.',
    closedLines: 'The lines of a closed purchase order cannot change.',
    adminOnly: 'Only a Books admin closes or reopens a purchase order.',
    receivedReopen:
        'A purchase order that closed because every line is received opens again from its bills.',

    // Client only.
    percentTarget: INVOICE_MESSAGES.percentTarget,
    needItemLine: BILL_MESSAGES.needItemLine,
    quantityNotPositive: INVOICE_MESSAGES.quantityNotPositive,
    quantityDecimals: INVOICE_MESSAGES.quantityDecimals,
    quantityTooLarge: INVOICE_MESSAGES.quantityTooLarge,
    rateMalformed: INVOICE_MESSAGES.rateMalformed,
    rateTooLarge: INVOICE_MESSAGES.rateTooLarge,
    // books_purchase_order_lines.rate has min 0, as a bill line's.
    rateNegative: BILL_MESSAGES.rateNegative,
    percentRange: INVOICE_MESSAGES.percentRange,
    percentDecimals: INVOICE_MESSAGES.percentDecimals,
    noAccess: 'You need bookkeeper access to create purchase orders',
    notFound: 'This purchase order does not exist',
    // The read view's notice at `?edit=1` of a closed order (spec §3.12).
    cannotEdit: 'A closed purchase order cannot be edited.',
    loadFailed: 'Books could not load this purchase order.',
    // The read of the order's bills failed: the read view's Bills section and the form's
    // row under Vendor (spec §3.6, §3.8).
    billsLoadFailed: 'Books could not load the bills of this purchase order.',
    customerLoadFailed: BILL_MESSAGES.customerLoadFailed,
    bundleEmpty: INVOICE_MESSAGES.bundleEmpty,
    bundleLoadFailed: INVOICE_MESSAGES.bundleLoadFailed,
    pdfUnsaved: 'Save the purchase order to see its PDF',
    // A purchase order has no draft: the notice offers its bar's Save.
    pdfUnsavedSave: 'Save',
    pdfStale: INVOICE_MESSAGES.pdfStale,
    // The bill form's notice at `?purchaseOrderId=` of an order that does not exist, is
    // closed or has no open line (spec §3.12).
    nothingLeft: 'This purchase order has nothing left to copy to a bill.',
    // The Copy to bill dialog (spec §3.7); `%s` is the open quantity or amount.
    chooseLine: 'Choose at least one line.',
    overOpen: 'More than the %s still open.',
    // The delete confirm: its title (`%s` is the number), body and action.
    deleteTitle: 'Delete purchase order %s?',
    deleteBody: "This can't be undone.",
    deleteAction: 'Delete purchase order',
    // The Close confirm's title (`%s` is the number) and action (spec §3.6).
    closeTitle: 'Close purchase order %s?',
    closeAction: 'Close purchase order',
    empty: 'No purchase orders yet',
} as const satisfies DocumentMessages & {
    accountInactive: string
    accountNotExpense: string
    productInactive: string
    productNotPurchased: string
    accountAmountZero: string
    belowReceived: string
    belowBilled: string
    productLineOnBill: string
    accountLineOnBill: string
    productLineOnDraftBill: string
    accountLineOnDraftBill: string
    productKept: string
    accountKept: string
    vendorKept: string
    hasBills: string
    closedNoEdit: string
    closedLines: string
    adminOnly: string
    receivedReopen: string
    nothingLeft: string
    chooseLine: string
    overOpen: string
    billsLoadFailed: string
    deleteTitle: string
    deleteBody: string
    deleteAction: string
    closeTitle: string
    closeAction: string
    empty: string
}
