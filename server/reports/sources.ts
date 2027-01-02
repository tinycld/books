// The collections of books that core's report engine reads. A report is of one book, which the query of its address names

import { ACCOUNT_TYPES } from '@tinycld/books/shared/account-types'
import { ENTRY_TYPE_LABELS } from '@tinycld/books/shared/entry-type-labels'
import {
    ReaderRefused,
    type ReportField,
    type ReportReader,
    type ReportSource,
    type SourceCondition,
} from '@tinycld/core/server/reports/registry'

type Aggregates = NonNullable<ReportField['aggregates']>
type Options = NonNullable<ReportField['options']>

const SUM_ALL: Aggregates = ['sum', 'avg', 'min', 'max', 'count', 'countDistinct']
const MIN_MAX: Aggregates = ['min', 'max', 'count', 'countDistinct']

// Keys and labels of fields are those of the product before this one, so that a definition of it is a copy

const text = (key: string, label: string): ReportField => ({ key, label, type: 'text' })
const ordered = (key: string, label: string): ReportField => ({
    ...text(key, label),
    aggregates: MIN_MAX,
})
const number = (key: string, label: string): ReportField => ({ key, label, type: 'number' })
const yesNo = (key: string, label: string): ReportField => ({ key, label, type: 'bool' })
const day = (key: string, label: string): ReportField => ({
    key,
    label,
    type: 'date',
    textDay: true,
})
const money = (key: string, label: string): ReportField => ({
    key,
    label,
    type: 'money',
    aggregates: SUM_ALL,
    currency: 'currency',
})
const select = (key: string, label: string, options: Options): ReportField => ({
    key,
    label,
    type: 'select',
    options,
})

// Each collection of a source has it, and `scope` names it
const bookField: ReportField = { key: 'book', label: 'Book', type: 'relation' }

const toOne = (key: string, label: string, target: string) =>
    ({ key, label, target, cardinality: 'toOne', field: key }) as const
const toMany = (key: string, label: string, target: string, backField: string) =>
    ({ key, label, target, cardinality: 'toMany', backField }) as const

const FORM_1099_BOXES: Options = [
    { value: 'nec_1', label: 'NEC 1 · Nonemployee compensation' },
    { value: 'misc_1', label: 'MISC 1 · Rents' },
    { value: 'misc_2', label: 'MISC 2 · Royalties' },
    { value: 'misc_3', label: 'MISC 3 · Other income' },
    { value: 'misc_5', label: 'MISC 5 · Fishing boat proceeds' },
    { value: 'misc_6', label: 'MISC 6 · Medical and health care payments' },
    { value: 'misc_8', label: 'MISC 8 · Substitute payments in lieu of dividends or interest' },
    { value: 'misc_9', label: 'MISC 9 · Crop insurance proceeds' },
    { value: 'misc_10', label: 'MISC 10 · Gross proceeds paid to an attorney' },
    { value: 'misc_11', label: 'MISC 11 · Fish purchased for resale' },
]

const docTypes: Options = [
    { value: 'journal', label: ENTRY_TYPE_LABELS.origins.manual },
    ...Object.entries(ENTRY_TYPE_LABELS.docTypes).map(([value, label]) => ({ value, label })),
]

const accounts: ReportSource = {
    key: 'books.accounts',
    label: 'Accounts',
    reads: { collection: 'books/accounts' },
    fields: [
        bookField,
        ordered('name', 'Name'),
        ordered('full_name', 'Full name'),
        ordered('number', 'Number'),
        select(
            'type',
            'Type',
            ACCOUNT_TYPES.map(({ key, label }) => ({ value: key, label }))
        ),
        text('detail_type', 'Detail type'),
        text('description', 'Description'),
        text('currency', 'Currency'),
        yesNo('inactive', 'Inactive'),
        select('form_1099_box', '1099 box', FORM_1099_BOXES),
    ],
    links: [
        toOne('parent', 'Parent account', 'books.accounts'),
        toMany('sub_accounts', 'Sub-accounts', 'books.accounts', 'parent'),
        toMany('lines', 'Journal lines', 'books.journal_lines', 'account'),
        toMany('balances', 'Monthly balances', 'books.account_balances', 'account'),
    ],
}

const journalEntries: ReportSource = {
    key: 'books.journal_entries',
    label: 'Journal entries',
    reads: { collection: 'books/journal_entries' },
    fields: [
        bookField,
        { ...day('date', 'Date'), aggregates: MIN_MAX },
        select('status', 'Status', [
            { value: 'draft', label: 'Draft' },
            { value: 'posted', label: 'Posted' },
            { value: 'void', label: 'Void' },
        ]),
        select('origin', 'Origin', [
            { value: 'manual', label: 'Manual' },
            { value: 'reversal', label: 'Reversal' },
            { value: 'auto_reversal', label: 'Auto-reversal' },
            { value: 'void_reversal', label: 'Void reversal' },
            { value: 'opening_balance', label: 'Opening balance' },
            { value: 'document', label: 'Document' },
        ]),
        select('doc_type', 'Document type', docTypes),
        ordered('number', 'Number'),
        number('sequence', 'Sequence'),
        text('memo', 'Memo'),
        money('total', 'Total'),
        text('currency', 'Currency'),
        day('auto_reverse_on', 'Auto-reverse on'),
        { key: 'posted_at', label: 'Posted at', type: 'datetime', aggregates: MIN_MAX },
        text('document', 'Document'),
        yesNo('card_payment', 'Card payment'),
    ],
    links: [
        toMany('lines', 'Lines', 'books.journal_lines', 'entry'),
        toOne('reverses', 'Reverses', 'books.journal_entries'),
        toOne('replaces', 'Replaces', 'books.journal_entries'),
    ],
}

const journalLines: ReportSource = {
    key: 'books.journal_lines',
    label: 'Journal lines',
    reads: { collection: 'books/journal_lines' },
    // The largest table of books: a report of it runs again only when the person asks
    notLive: true,
    fields: [
        bookField,
        money('debit', 'Debit'),
        money('credit', 'Credit'),
        text('memo', 'Memo'),
        { ...day('date', 'Date'), aggregates: MIN_MAX },
        yesNo('posted', 'Posted'),
        text('currency', 'Currency'),
        number('position', 'Position'),
    ],
    links: [
        toOne('entry', 'Entry', 'books.journal_entries'),
        toOne('account', 'Account', 'books.accounts'),
    ],
}

const accountBalances: ReportSource = {
    key: 'books.account_balances',
    label: 'Monthly account balances',
    reads: { collection: 'books/account_balances' },
    fields: [
        bookField,
        ordered('period', 'Month'),
        { ...day('month_start', 'Month start'), aggregates: MIN_MAX },
        money('debit_total', 'Debit total'),
        money('credit_total', 'Credit total'),
        // A month row is a sum of lines, so a report adds stored months to lines
        { ...text('currency', 'Currency'), sameCurrencyAs: 'books.journal_lines.currency' },
    ],
    links: [toOne('account', 'Account', 'books.accounts')],
}

// What each source does with the book of the query

/** Only the rows of the book of the query. With no book, or an empty one, no row comes. */
const ofBook = (query: ReportReader['query']): readonly SourceCondition[] => [
    { field: 'book', equals: query.book ?? '' },
]

/** For the message only: the read rule of each collection keeps the rows from a person with no access. */
async function admitBook({ db, query }: ReportReader): Promise<void> {
    if (!query.book) throw new ReaderRefused(400, 'Choose a book.')
    const book = await db.get('books/books', query.book, { fields: ['name'] })
    if (book === null) throw new ReaderRefused(403, 'You cannot read this book.')
}

async function settingsOf({ db, query }: ReportReader) {
    const [settings] = await db.find('books/settings', {
        where: { book: { _eq: query.book ?? '' } },
        fields: ['business_name', 'currency', 'fiscal_year_start_month'],
        limit: 1,
    })
    return settings
}

/** The business name of the book, else its name. */
async function headingOf(reader: ReportReader): Promise<string> {
    const named = (await settingsOf(reader))?.business_name?.trim()
    if (named) return named
    const book = await reader.db.get('books/books', reader.query.book ?? '', { fields: ['name'] })
    return book?.name ?? ''
}

const currencyOf = async (reader: ReportReader) => (await settingsOf(reader))?.currency ?? ''

const fiscalStartMonthOf = async (reader: ReportReader) =>
    (await settingsOf(reader))?.fiscal_year_start_month ?? 1

const ofAllSources = {
    scope: ofBook,
    admit: admitBook,
    heading: headingOf,
    currency: currencyOf,
    fiscalStartMonth: fiscalStartMonthOf,
    watch: ['books/settings', 'books/books', 'books/book_access'],
} satisfies Partial<ReportSource>

export const sources: readonly ReportSource[] = [
    accounts,
    journalEntries,
    journalLines,
    accountBalances,
].map(source => ({ ...source, ...ofAllSources }))
