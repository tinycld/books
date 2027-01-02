// The refusals of books that a person reads. Server code sends them and client code can compare them.

export const NO_ACCESS = 'You do not have access to this book.'
export const READ_ONLY_ACCESS = 'Your access to this book is read-only.'

export const GUEST_BOOK_ADMIN = 'A guest cannot be an admin of a book.'
export const GUEST_BOOKS_ADMIN = 'A guest cannot be a Books admin.'

export const BOOK_NAME_REQUIRED = 'Name the book.'
export const SLUG_NOT_USABLE = 'Choose another slug.'
export const SLUG_FIXED = "A book's slug cannot change."
export const BOOK_NOT_EMPTY = 'Only an empty book can be deleted.'
export const LAST_BOOK = 'The last book cannot be deleted.'
export const COPY_SOURCE_MISSING = 'The book to copy from does not exist.'
export const BOOK_ID_TAKEN = 'A book with this id is already there.'
export const COPY_FAILED = 'The book was not copied: some data of the book to copy from is damaged.'

export const OVERRIDE_EXPIRED = 'A close-date override must expire in the future.'
export const OVERRIDE_FIXED = "Only an override's expiry can change."
export const OVERRIDE_NOT_EXTENDED =
    'An override can be shortened or revoked, not extended. Grant a new one instead.'

export const sequenceUsedMessage = (highest: number) =>
    `Numbers up to ${highest} are already used. The next number must be ${highest + 1} or higher.`

// The drafts of the journal. `name` is "Journal entry 12", or "This journal entry" with no number

export const ENTRY_CONFLICT =
    'This entry changed after you opened it. Load it again, then review it before you save or post.'
export const entryPostedMessage = (name: string, fields: string) =>
    `${name} is posted and cannot change (${fields}). Void it, or edit it to post a correction.`
export const entryVoidMessage = (name: string) => `${name} is void and cannot change.`
export const entryPostedKeptMessage = (name: string) =>
    `${name} is posted and cannot be deleted. Void it instead.`
export const entryVoidKeptMessage = (name: string) => `${name} is void and cannot be deleted.`
export const linesOfPostedMessage = (name: string) =>
    `${name} is posted, so its lines cannot change. Void the entry or edit it instead.`
export const linesOfVoidMessage = (name: string) => `${name} is void, so its lines cannot change.`
export const LINE_MOVE = 'A line cannot move to another journal entry.'
export const tooManyLinesMessage = (most: number) =>
    `A journal entry can have at most ${most} lines.`
export const LINE_AMOUNT = 'Line amounts are whole numbers from 0 to the largest amount.'
export const OTHER_BOOK = 'This belongs to a different book.'
export const FIELD_FIXED = 'This field cannot change.'
export const OPENING_TRANSFER = 'An opening balance entry cannot be a transfer.'
export const REPLACES_DRAFT =
    'The entry this one replaces is a draft. Post it first, or edit the draft itself.'
export const documentEntryMessage = (name: string, noun: string) =>
    `${name} is changed from its ${noun}: use Edit or Void there.`
export const editedStatusMessage = (name: string, status: string) =>
    `${name} is ${status} and cannot be edited.`
export const editedVoidMessage = (name: string) => `${name} records a void and cannot be edited.`
export const CORRECTION_DOC_TYPE =
    'A correction must have the same document type as the entry it replaces.'
export const CORRECTION_ORIGIN = 'A correction must have the same origin as the entry it replaces.'
export const CORRECTION_OPENING =
    'An opening balance entry can be edited only on the Opening balances screen.'
export const entryDateMessage = (problem: string) => `Date: ${problem}.`
export const autoReverseDateMessage = (problem: string) => `Auto-reverse date: ${problem}.`

// The refusals of a post

export const REQUEST_NOT_VALID = 'The request is not valid.'
export const entryCannotMessage = (name: string, from: string, to: string) =>
    `${name} cannot go from ${from} to ${to}.`
export const openingExistsMessage = (name: string) =>
    `Opening balances are already entered (${name}). Edit that entry.`
export const A_SAVED_DRAFT = 'a saved draft'
export const postClosedMessage = (closeDate: string, day: string) =>
    `The books are closed through ${closeDate}. Ask a Books admin for a close-date override to post on ${day}.`
export const AUTO_REVERSE_OF_REVERSAL = 'A reversal cannot itself reverse automatically.'
export const AUTO_REVERSE_NOT_AFTER = 'The auto-reverse date must be after the entry date.'
export const autoReverseClosedMessage = (closeDate: string) =>
    `The books are closed through ${closeDate}, so the auto-reverse date must be after it.`
export const TOO_FEW_LINES = 'A journal entry needs at least two lines.'
export const lineNegativeMessage = (n: number) => `Line ${n}: amounts cannot be negative.`
export const lineBothMessage = (n: number) =>
    `Line ${n} has both a debit and a credit. Use one per line.`
export const lineEmptyMessage = (n: number) =>
    `Line ${n} has no amount. Enter an amount or remove the line.`
export const lineLargeMessage = (n: number) => `Line ${n}: the amount is too large.`
export const lineNoAccountMessage = (n: number) => `Line ${n}: the account does not exist.`
export const lineInactiveMessage = (n: number, account: string) =>
    `Line ${n}: account ${account} is inactive.`
export const lineCurrencyMessage = (n: number, currency: string) =>
    `Line ${n}: its currency does not match the entry (${currency}).`
export const unbalancedMessage = (debits: string, credits: string, gap: string) =>
    `Debits (${debits}) do not equal credits (${credits}). The entry is out of balance by ${gap}.`
export const totalTooLargeMessage = (total: string, most: string) =>
    `The entry total (${total}) is more than the largest amount Books can store (${most}).`
export const openingRepeatedMessage = (n: number, account: string) =>
    `Opening balances: line ${n} repeats ${account}. Enter one amount for each account.`
export const openingProfitAndLossMessage = (n: number, account: string) =>
    `Opening balances: line ${n} is on ${account}, an income or expense account. Use asset, liability and equity accounts.`
export const openingPartyMessage = (n: number) =>
    `Opening balances: line ${n} names a customer or a vendor. An opening balance has neither.`
export const TRANSFER_TWO_LINES =
    'A transfer has two lines: the account the money comes from and the account it goes to.'
export const TRANSFER_FROM_CREDIT =
    'Line 1: a transfer moves money out of this account, so it takes a credit.'
export const TRANSFER_TO_DEBIT =
    'Line 2: a transfer moves money into this account, so it takes a debit.'
export const TRANSFER_SAME_ACCOUNT =
    'Line 2: choose an account other than the one the money comes from.'
export const transferTypeMessage = (n: number, account: string) =>
    `Line ${n}: ${account} cannot be used in a transfer. Choose a bank, credit card, asset, liability or equity account.`
export const TRANSFER_AUTO_REVERSE = 'A transfer cannot reverse automatically.'
export const EDITED_MISSING = 'The entry being edited does not exist.'
// The refusals of a void and of a reversal

export const voidOfVoidMessage = (name: string) => `${name} records a void. It cannot be voided.`
export const voidReversedMessage = (name: string, number: string) =>
    `${name} is reversed by entry ${number}. Void that reversal first.`
export const voidDocumentMessage = (name: string, noun: string) =>
    `${name} is posted and voided from its ${noun}.`
export const reverseNotPostedMessage = (name: string, status: string) =>
    `Only a posted entry can be reversed. ${name} is ${status}.`
export const reverseVoidMessage = (name: string) => `${name} records a void and cannot be reversed.`
export const REVERSE_TRANSFER = 'A transfer cannot be reversed. Void it or edit it instead.'
export const reverseBeforeMessage = (day: string) =>
    `A reversal cannot be dated before the entry it reverses (${day}).`
export const alreadyReversedMessage = (name: string, number: string) =>
    `${name} is already reversed by entry ${number}.`
export const REVERSAL_CONFLICT = 'This reversal could not be saved. Try again.'
export const pendingAutoReversalMessage = (name: string, day: string, closeDate: string) =>
    `${name} reverses automatically on ${day} and has not been reversed yet. Reverse or void it before closing through ${closeDate}.`
export const balanceOverflowMessage = (account: string, period: string, most: string) =>
    `Posting this entry would take the balance of ${account} for ${period} past the largest amount Books can store (${most}).`

// The rebuild of the balances: its refusal, and why a run did not finish

export const REBUILD_ADMIN = 'Only a Books admin can rebuild balances.'
export const REPAIR_STOPPED = 'The rebuild stopped before its end. Start it again.'
export const REPAIR_ARCHIVED =
    'The book was archived during the rebuild. Take it out of the archive and start again.'
/** What the last step of a run rebuilds, where a month is named for the other steps */
export const REPAIR_TOTALS = 'The totals of the accounts'
export const REPAIR_TOTALS_KEPT =
    'The totals of the accounts were not rebuilt, because a month could not be rebuilt.'
export const repairStuckMessage = (period: string) =>
    `The rebuild could not go past ${period}, because a date in it is not valid.`

const REPAIR_CAUSES = {
    overflow: 'A sum is above the largest amount Books can store.',
    time: 'It took too long.',
    other: 'The server had an error. The server log has the details.',
}
export type RepairCause = keyof typeof REPAIR_CAUSES

export const repairFailedMessage = (what: string, cause: RepairCause) =>
    `${what} could not be rebuilt. ${REPAIR_CAUSES[cause]}`
