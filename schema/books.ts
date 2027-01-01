import {
    bool,
    collection,
    date,
    enumOf,
    file,
    int,
    or,
    relation,
    text,
} from '@ferrobase/client/schema'
import { DOC_TYPES } from '../shared/doc-types'
import {
    book_access,
    isBooksAdmin,
    isBooksAdminOf,
    mayAdmin,
    mayRead,
    mayReadAsAdmin,
    mayReadBook,
    mayReadMembership,
    mayReadWithAnyBook,
    ofServer,
} from './shared'

// A row with a book goes with its book: these are the rows that each book has from its start
const ofBook = () => relation('books', { required: true, onDelete: 'cascade' })

// The longest text of each field is in `shared/field-limits.ts`

const books = collection({
    fields: {
        name: text({ required: true }),
        // The first part of each address of the book
        slug: text({ required: true }),
        default_level: enumOf(['none', 'read_only', 'bookkeeper'], { required: true }),
        archived: bool({ default: false }),
        sort: int(),
        // A second call of `createBook` after a lost answer has the same person and the same arguments. Both are null:
        // the server made the book
        created_by: relation('users', { onDelete: 'setNull' }),
        create_request: text(),
    },
    indexes: [{ fields: ['slug'], unique: true }],
    fieldRules: {
        slug: ofServer,
        created_by: ofServer,
        // The arguments name the source of a copy, which a reader of this book need not know
        create_request: { read: () => or(), write: () => or() },
    },
    rules: { read: mayReadBook, update: isBooksAdminOf },
})

const book_members = collection({
    fields: {
        book: ofBook(),
        user: relation('users', { required: true, onDelete: 'cascade' }),
        role: enumOf(['read_only', 'bookkeeper', 'admin'], { required: true }),
    },
    indexes: [{ fields: ['book', 'user'], unique: true }, { fields: ['user'] }],
    rules: { read: mayReadMembership, create: mayAdmin, update: mayAdmin, delete: mayAdmin },
})

/** The admins of the whole package. */
const admins = collection({
    fields: {
        user: relation('users', { required: true, onDelete: 'cascade' }),
    },
    indexes: [{ fields: ['user'], unique: true }],
    rules: {
        read: mayReadWithAnyBook,
        create: isBooksAdmin,
        update: isBooksAdmin,
        delete: isBooksAdmin,
    },
})

const settings = collection({
    fields: {
        book: ofBook(),
        close_date: text(),
        fiscal_year_start_month: int({ required: true, default: 1 }),
        currency: text({ required: true, default: 'USD' }),
        business_name: text(),
        tax_id: text(),
        address: text(),
        phone: text(),
        email: text(),
        website: text(),
        ownership: enumOf(['owners', 'corporation']),
        setup_started: bool({ default: false }),
        setup_completed: bool({ default: false }),
        // In cents
        threshold_1099: int({ default: 200_000 }),
        default_customer_message: text(),
        purchase_lines: enumOf(['both', 'accounts', 'products'], {
            required: true,
            default: 'both',
        }),
        costing_method: enumOf(['fifo', 'average'], { default: 'fifo' }),
        costing_locked: bool({ default: false }),
        // The PDFs of the book print it. The limit is the one of the old app: a larger image would never be printed
        logo: file({
            types: ['image/png', 'image/jpeg', 'image/webp'],
            maxBytes: 2 * 1024 * 1024,
        }),
    },
    indexes: [{ fields: ['book'], unique: true }],
    fieldRules: { book: ofServer, currency: ofServer, costing_locked: ofServer },
    rules: { read: mayRead, update: mayAdmin },
})

const doc_sequences = collection({
    fields: {
        book: ofBook(),
        doc_type: enumOf(Object.keys(DOC_TYPES), { required: true }),
        prefix: text(),
        next_number: int({ required: true }),
        // The highest number that a document has. The next number stays above it
        last_used: int({ default: 0 }),
    },
    indexes: [{ fields: ['book', 'doc_type'], unique: true }],
    fieldRules: { book: ofServer, doc_type: ofServer, last_used: ofServer },
    rules: { read: mayRead, update: mayAdmin },
})

// The log of who could post into a closed period: a row is never deleted
const close_overrides = collection({
    fields: {
        book: ofBook(),
        user: relation('users', { required: true, onDelete: 'restrict' }),
        reason: text({ required: true }),
        expires_at: date({ required: true }),
        granted_by: relation('users', { onDelete: 'setNull' }),
    },
    indexes: [{ fields: ['user', 'book', 'expires_at'] }, { fields: ['book'] }],
    // The server stamps it: a client cannot name another person
    fieldRules: { granted_by: ofServer },
    rules: { read: mayReadAsAdmin, create: mayAdmin, update: mayAdmin },
})

export const bookCollections = {
    books,
    book_members,
    admins,
    book_access,
    settings,
    doc_sequences,
    close_overrides,
}
