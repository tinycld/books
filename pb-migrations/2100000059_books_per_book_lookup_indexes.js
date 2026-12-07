/// <reference path="../../tinycld/server/pb_data/types.d.ts" />
// Indexes for the lookups that now name a book.
//
// The highest number issued (sequences.go) reads MAX(sequence) of one book's
// document type, and of one book's statements. The older indexes lead with
// doc_type or sequence, so with the added book term SQLite can no longer seek
// the last index entry. A close override is found by user and book, a bank
// file by its content hash in a book, and a bank transaction by its dedupe
// hash in a book.
//
// The new indexes go at the end of each collection's list, and the older ones
// stay in this phase.

const INDEXES = [
    [
        'books_journal_entries',
        'idx_books_je_book_doc_sequence',
        'CREATE INDEX idx_books_je_book_doc_sequence ON books_journal_entries (book, doc_type, sequence) WHERE sequence > 0',
    ],
    [
        'books_statements',
        'idx_books_statements_book_sequence',
        'CREATE INDEX idx_books_statements_book_sequence ON books_statements (book, sequence)',
    ],
    [
        'books_close_overrides',
        'idx_books_closeov_user_book',
        'CREATE INDEX idx_books_closeov_user_book ON books_close_overrides (user, book, expires_at)',
    ],
    [
        'books_bank_files',
        'idx_books_bank_files_book_hash',
        'CREATE INDEX idx_books_bank_files_book_hash ON books_bank_files (book, content_hash)',
    ],
    [
        'books_bank_transactions',
        'idx_books_bank_txn_book_dedupe',
        'CREATE INDEX idx_books_bank_txn_book_dedupe ON books_bank_transactions (book, dedupe_hash)',
    ],
]

// The name is matched as a whole word, so a name that starts another name
// never matches the longer one.
function hasIndex(index, indexName) {
    return new RegExp(`[\\s\`"]${indexName}[\\s\`"]`).test(index)
}

migrate(
    app => {
        for (const [name, indexName, sql] of INDEXES) {
            const collection = app.findCollectionByNameOrId(name)
            if (collection.indexes.some(index => hasIndex(index, indexName))) {
                throw new Error(`${name} already has an index ${indexName}`)
            }
            collection.indexes = [...collection.indexes, sql]
            app.save(collection)
        }
    },
    app => {
        for (const [name, indexName] of INDEXES) {
            const collection = app.findCollectionByNameOrId(name)
            collection.indexes = collection.indexes.filter(index => !hasIndex(index, indexName))
            app.save(collection)
        }
    }
)
