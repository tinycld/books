/// <reference path="../../tinycld/server/pb_data/types.d.ts" />
// Adds book to the end of the two covering indexes of migration 2100000036.
//
// Those indexes hold every column the Expenses by Vendor and 1099 reads take
// from a line, so the reads touch no table row. Since migration 2100000056,
// every rule keeps a reader in their books, and the report engine reads a
// line only when `+COALESCE(book, '') IN (...)` passes. book was not in the
// indexes, so each line found by the index also needed its table row. Under
// the sqlite_stat4 samples of a real ANALYZE (random record ids), the planner
// then often chose
//   SCAN books_journal_lines
// over the index search (TestExpensesByVendorScaleSChecksPlanBars, run 2), and
// the 1099 run 3 lost its covering read. With book at the end, both read by
//   SEARCH ... USING COVERING INDEX ..._account_date_covering (ANY(account) AND date>? AND date<?)
// again. book goes last, so the columns the reads seek on stay the same.
//
// Each index keeps its place in the collection's list. PocketBase drops and
// creates every index of a table in list order when one changes, and SQLite's
// planner meets the indexes in that order: when two plans cost the same, the
// order picks one. On the small book of the plan checks, the Expenses by
// Vendor's run 7 ("vendor opened") reads the cash-basis rows by an index
// search with the covering index before the (account, posted, vendor, date)
// index, as migration 2100000036 made them, and by
//   SCAN books_cash_basis_lines
// with the two the other way round.

const INDEXES = [
    [
        'books_journal_lines',
        'idx_books_jlines_account_date_covering',
        'CREATE INDEX idx_books_jlines_account_date_covering ON books_journal_lines (account, date, posted, vendor, currency, debit, credit, id, card_payment, doc_type, book)',
        'CREATE INDEX idx_books_jlines_account_date_covering ON books_journal_lines (account, date, posted, vendor, currency, debit, credit, id, card_payment, doc_type)',
    ],
    [
        'books_cash_basis_lines',
        'idx_books_cash_basis_lines_account_date_covering',
        'CREATE INDEX idx_books_cash_basis_lines_account_date_covering ON books_cash_basis_lines (account, date, posted, vendor, currency, debit, credit, id, card_payment, payment_entry, doc_type, book)',
        'CREATE INDEX idx_books_cash_basis_lines_account_date_covering ON books_cash_basis_lines (account, date, posted, vendor, currency, debit, credit, id, card_payment, payment_entry, doc_type)',
    ],
]

// The name is matched as a whole word, so a name that starts another name
// never matches the longer one.
function hasIndex(index, indexName) {
    return new RegExp(`[\\s\`"]${indexName}[\\s\`"]`).test(index)
}

function replaceIndex(app, name, indexName, next) {
    const collection = app.findCollectionByNameOrId(name)
    const at = collection.indexes.findIndex(index => hasIndex(index, indexName))
    if (at < 0) {
        throw new Error(`${name} has no index ${indexName}`)
    }
    const indexes = collection.indexes.slice()
    indexes[at] = next
    collection.indexes = indexes
    app.save(collection)
}

migrate(
    app => {
        for (const [name, indexName, withBook] of INDEXES) {
            replaceIndex(app, name, indexName, withBook)
        }
    },
    app => {
        for (const [name, indexName, , withoutBook] of INDEXES) {
            replaceIndex(app, name, indexName, withoutBook)
        }
    }
)
