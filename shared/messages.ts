// The refusals of books that a person reads. Server code sends them and client code can compare them.

export const NO_ACCESS = 'You do not have access to this book.'
export const READ_ONLY_ACCESS = 'Your access to this book is read-only.'

export const BOOK_NAME_REQUIRED = 'Name the book.'
export const SLUG_NOT_USABLE = 'Choose another slug.'
export const SLUG_FIXED = "A book's slug cannot change."
export const BOOK_NOT_EMPTY = 'Only an empty book can be deleted.'
export const LAST_BOOK = 'The last book cannot be deleted.'
export const COPY_SOURCE_MISSING = 'The book to copy from does not exist.'
export const BOOK_ID_TAKEN = 'A book with this id is already there.'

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

export const balanceOverflowMessage = (account: string, period: string, most: string) =>
    `Posting this entry would take the balance of ${account} for ${period} past the largest amount Books can store (${most}).`
