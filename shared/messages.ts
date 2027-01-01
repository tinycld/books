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
