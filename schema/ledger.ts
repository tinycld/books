// The chart of accounts, the journal and the balances. The longest text of each field is in `shared/field-limits.ts`

import {
    and,
    bool,
    collection,
    date,
    enumOf,
    inList,
    int,
    json,
    relation,
    text,
} from '@ferrobase/client/schema'
import { ACCOUNT_TYPES } from '../shared/account-types'
import { mayRead, mayReadAsAdmin, mayWrite, ofServer } from './shared'

// Each rule of this file for a write of a user comes with the live check of that write

// Set SQL of `removeBook` deletes these rows before the book. An entry or a line blocks the delete instead
const goesWithBook = () => relation('books', { required: true, onDelete: 'cascade' })
const ofBook = () => relation('books', { required: true, onDelete: 'restrict' })
const accountRef = () => relation('accounts', { required: true, onDelete: 'restrict' })
const person = () => relation('users', { onDelete: 'setNull' })

const DOC_TYPES_OF_ENTRIES = [
    'journal',
    'transfer',
    'invoice',
    'sales_receipt',
    'bill',
    'expense',
    'payment',
    'bill_payment',
    'credit_memo',
    'vendor_credit',
    'vendor_refund',
    'refund_receipt',
    'write_off',
    'deposit',
    'inventory_adjustment',
] as const

const accounts = collection({
    fields: {
        book: goesWithBook(),
        parent: relation('accounts', { onDelete: 'restrict' }),
        name: text({ required: true }),
        // The parent and the folded name: one name below one parent
        name_key: text(),
        // The path of the names from the top account
        full_name: text(),
        // Null when there is none, so that two accounts with no number do not clash
        number: text(),
        type: enumOf(
            ACCOUNT_TYPES.map(({ key }) => key),
            { required: true }
        ),
        detail_type: text({ required: true }),
        description: text(),
        inactive: bool({ default: false }),
        currency: text(),
        form_1099_box: enumOf([
            'nec_1',
            'misc_1',
            'misc_2',
            'misc_3',
            'misc_5',
            'misc_6',
            'misc_8',
            'misc_9',
            'misc_10',
            'misc_11',
        ]),
    },
    indexes: [
        { fields: ['book', 'number'], unique: true },
        { fields: ['book', 'name_key'], unique: true },
        { fields: ['parent'] },
        { fields: ['book', 'detail_type'] },
    ],
    fieldRules: { name_key: ofServer, full_name: ofServer, currency: ofServer },
    rules: { read: mayRead, create: mayWrite, update: mayWrite, delete: mayWrite },
})

const journal_entries = collection({
    fields: {
        book: ofBook(),
        date: text({ required: true }),
        status: enumOf(['draft', 'posted', 'void'], { required: true, default: 'draft' }),
        doc_type: enumOf(DOC_TYPES_OF_ENTRIES, { required: true }),
        origin: enumOf(
            ['manual', 'reversal', 'auto_reversal', 'void_reversal', 'opening_balance', 'document'],
            { required: true }
        ),
        // The id of the source document, of an entry with the origin `document`
        document: text(),
        card_payment: bool({ default: false }),
        number: text(),
        sequence: int(),
        // Each key is null when it does not apply: two nulls do not clash in a unique index
        number_key: int(),
        reversal_key: text(),
        opening_key: text(),
        total: int({ default: 0 }),
        revision: int({ default: 0 }),
        // The revision that the writer saw
        seen: int({ default: 0 }),
        // The changed lines, from one hook to the next in one transaction. Null in each committed row.
        // 50 lines with the old and the new memo of 80 characters and the ids can be above 64 KiB
        lines_note: json({ maxBytes: 96 * 1024 }),
        currency: text(),
        memo: text(),
        auto_reverse_on: text(),
        reverses: relation('journal_entries', { onDelete: 'restrict' }),
        replaces: relation('journal_entries', { onDelete: 'restrict' }),
        posted_at: date(),
        voided_at: date(),
        posted_by: person(),
        voided_by: person(),
        created_by: person(),
        close_override: relation('close_overrides', { onDelete: 'restrict' }),
    },
    indexes: [
        { fields: ['book', 'doc_type', 'number_key'], unique: true },
        { fields: ['reversal_key'], unique: true },
        { fields: ['opening_key'], unique: true },
        { fields: ['book', 'date'] },
        { fields: ['book', 'status', 'date'] },
        { fields: ['book', 'doc_type', 'sequence'] },
        { fields: ['reverses'] },
        { fields: ['replaces'] },
        { fields: ['status', 'auto_reverse_on'] },
        { fields: ['document', 'doc_type'] },
        { fields: ['close_override'] },
    ],
    // The search of the list finds the starts of the words of a number and of a memo
    search: { fields: ['number', 'memo'], analyzer: 'words' },
    fieldRules: {
        status: ofServer,
        document: ofServer,
        card_payment: ofServer,
        number: ofServer,
        sequence: ofServer,
        number_key: ofServer,
        reversal_key: ofServer,
        opening_key: ofServer,
        total: ofServer,
        revision: ofServer,
        lines_note: ofServer,
        currency: ofServer,
        reverses: ofServer,
        posted_at: ofServer,
        voided_at: ofServer,
        posted_by: ofServer,
        voided_by: ofServer,
        created_by: ofServer,
        close_override: ofServer,
    },
    rules: {
        read: mayRead,
        // A reversal and the entry of a document are made by server code only
        create: row =>
            and(
                mayWrite(row),
                inList(row.origin, ['manual', 'opening_balance']),
                inList(row.doc_type, ['journal', 'transfer'])
            ),
        // The hooks keep these to drafts
        update: mayWrite,
        delete: mayWrite,
    },
})

// No index starts with `book`: a large write of lines would pay for it, and no read asks for the lines of a book
const journal_lines = collection({
    fields: {
        book: ofBook(),
        entry: relation('journal_entries', { required: true, onDelete: 'cascade' }),
        account: accountRef(),
        // At most one of the two. A party that a line names is not deleted
        customer: relation('customers', { onDelete: 'restrict' }),
        vendor: relation('vendors', { onDelete: 'restrict' }),
        debit: int({ default: 0 }),
        credit: int({ default: 0 }),
        memo: text(),
        position: int({ default: 0 }),
        posted: bool({ default: false }),
        // The day of the entry, of a posted line
        date: text(),
        currency: text(),
        card_payment: bool({ default: false }),
        doc_type: text(),
        // The first line of a chain of reversals
        reverses_line: relation('journal_lines', { onDelete: 'restrict' }),
    },
    indexes: [
        { fields: ['entry', 'position'] },
        { fields: ['account', 'date'] },
        { fields: ['account', 'posted', 'date'] },
        { fields: ['reverses_line'] },
        { fields: ['customer'] },
        { fields: ['vendor'] },
    ],
    fieldRules: {
        posted: ofServer,
        date: ofServer,
        currency: ofServer,
        card_payment: ofServer,
        doc_type: ofServer,
        reverses_line: ofServer,
    },
    rules: { read: mayRead, create: mayWrite, update: mayWrite, delete: mayWrite },
})

// The sums of the posted lines of one account in one month
const account_balances = collection({
    fields: {
        book: goesWithBook(),
        account: accountRef(),
        period: text({ required: true }),
        month_start: text({ required: true }),
        debit_total: int({ required: true, default: 0 }),
        credit_total: int({ required: true, default: 0 }),
        currency: text(),
    },
    indexes: [{ fields: ['account', 'period'], unique: true }, { fields: ['book', 'period'] }],
    rules: { read: mayRead },
})

// The sums of the month rows of one account
const account_totals = collection({
    fields: {
        book: goesWithBook(),
        account: accountRef(),
        debit_total: int({ required: true, default: 0 }),
        credit_total: int({ required: true, default: 0 }),
        currency: text(),
    },
    indexes: [{ fields: ['account'], unique: true }],
    rules: { read: mayRead },
})

const repair_runs = collection({
    fields: {
        book: goesWithBook(),
        state: enumOf(['waiting', 'running', 'done', 'failed'], { required: true }),
        started_by: person(),
        started_at: date(),
        finished_at: date(),
        fixed: int({ default: 0 }),
        // The month where the job goes on
        next_period: text(),
        // The time of the last step of the run. A field of its own, so that a step with nothing new writes no report
        beat_at: date(),
        report: json({ maxBytes: 256 * 1024 }),
    },
    indexes: [{ fields: ['book', 'started_at'] }, { fields: ['state', 'beat_at'] }],
    rules: { read: mayReadAsAdmin },
})

export const ledgerCollections = {
    accounts,
    journal_entries,
    journal_lines,
    account_balances,
    account_totals,
    repair_runs,
}
