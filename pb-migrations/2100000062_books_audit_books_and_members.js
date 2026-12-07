/// <reference path="../../tinycld/server/pb_data/types.d.ts" />
// Books audits its books and their memberships (server/audit.go), and only an
// admin of the book reads those rows (Q42).
//
// The view files a book's own row under the book itself, and a membership's
// row under the membership's book (or, once it is deleted, the book in its
// delete snapshot, as for every scoped table). Without these branches a live
// book's rows and a live membership's rows would have no book.
//
// A row of a deleted record takes the book in the snapshot of that record's
// own delete row, its create and update rows too, which carry no snapshot.
// 2100000055 gave those rows the oldest book, which showed a record of any
// book to the readers of the oldest one. A row with no live row and no delete
// snapshot gets no book, so only a superuser reads it: the settings and
// sequences a book's delete removed (that delete writes no audit row), and a
// record whose delete core did not audit. A deleted book's rows keep the
// deleted book's id; no reader has access to a book that does not exist, so
// only a superuser reads them (the human's ruling on Q39).
//
// One kind of row with no book has an exact one: a row written before the
// first book was made dates from before books were split (2100000053), when
// there was one book, so it is the first book's. The first book is the live
// book made first, unless a deleted book could have been made before it: a
// deleted book with no create row after the live oldest book's (the first
// book is made by 2100000053, which writes no audit row). Then the row gets
// no book, as above, rather than a book that did not hold it.
//
// The delete row is found by idx_audit_resource (resource_type,
// resource_id), one seek for each row, never a read of audit_logs whole. The
// first book's terms do not read the row, so SQLite works each out one time
// per statement; idx_books_books_created makes each a seek.
//
// The query is read from the view and changed in place, as 2100000055 did: it
// was built from line lists a migration would otherwise have to copy.
//
// The list and view rules gain one term on the same `me` alias row as the
// book term, so the admin flag read is the caller's flag in the row's book.
// The term goes inside the parentheses 2100000058 put around the rule, so its
// ?book= term stays last, where its down path and
// TestRules_EveryPerBookListRuleReadsTheQueryBook read it.
const ANCHOR = 'NULLIF(CASE a.resource_type '
const BRANCHES =
    "WHEN 'books_books' THEN a.resource_id " +
    "WHEN 'books_book_members' THEN (SELECT x.book FROM books_book_members x WHERE x.id = a.resource_id) "
const OLDEST = '(SELECT b.id FROM books_books b ORDER BY b.created, b.id LIMIT 1)'
const DELETE_SNAPSHOT_BOOK =
    "(SELECT NULLIF(json_extract(d.snapshot, '$.book'), '') FROM audit_logs d " +
    "WHERE d.resource_type = a.resource_type AND d.resource_id = a.resource_id AND d.action = 'deleted' LIMIT 1)"
const FIRST_CREATED = '(SELECT MIN(f.created) FROM books_books f)'
const FIRST_BOOK = `(SELECT f.id FROM books_books f WHERE f.created = ${FIRST_CREATED} ORDER BY f.id LIMIT 1)`
const NO_EARLIER_DELETED_BOOK =
    "NOT EXISTS (SELECT 1 FROM audit_logs g WHERE g.resource_type = 'books_books' AND g.action = 'deleted' " +
    "AND NOT EXISTS (SELECT 1 FROM audit_logs c WHERE c.resource_type = 'books_books' AND c.resource_id = g.resource_id " +
    `AND c.action = 'created' AND c.created > ${FIRST_CREATED}))`
const BEFORE_SPLIT_BOOK = `CASE WHEN a.created < ${FIRST_CREATED} AND ${NO_EARLIER_DELETED_BOOK} THEN ${FIRST_BOOK} END`
const NO_BOOK_FALLBACK = `${DELETE_SNAPSHOT_BOOK}, ${BEFORE_SPLIT_BOOK}`
const CREATED_INDEX = 'CREATE INDEX idx_books_books_created ON books_books (created, id)'
const QUERY_BOOK = ') && (@request.query.book = "" || @collection.books_access:me.book ?= @request.query.book)'
const ADMIN_ONLY =
    ' && ((record_type != "books_books" && record_type != "books_book_members") || @collection.books_access:me.is_admin ?= true)'
const RULES = ['listRule', 'viewRule']

const holdsOnce = (text, part) => text.split(part).length === 2

migrate(
    app => {
        const books = app.findCollectionByNameOrId('books_books')
        books.indexes = [...books.indexes, CREATED_INDEX]
        app.save(books)

        const view = app.findCollectionByNameOrId('books_audit_log')
        for (const part of [ANCHOR, OLDEST]) {
            if (!holdsOnce(view.viewQuery, part)) {
                throw new Error(`2100000062: the books_audit_log query does not hold "${part}" once`)
            }
        }
        view.viewQuery = view.viewQuery.replace(OLDEST, NO_BOOK_FALLBACK).replace(ANCHOR, ANCHOR + BRANCHES)
        app.save(view)

        const col = app.findCollectionByNameOrId('books_audit_log')
        for (const rule of RULES) {
            const current = col[rule]
            if (!current || !current.includes('@collection.books_access:me.book ?= book') || !current.endsWith(QUERY_BOOK)) {
                throw new Error(`2100000062: the books_audit_log ${rule} is not the per-book read rule of 2100000058`)
            }
            col[rule] = current.slice(0, -QUERY_BOOK.length) + ADMIN_ONLY + QUERY_BOOK
        }
        app.save(col)
    },
    app => {
        const col = app.findCollectionByNameOrId('books_audit_log')
        for (const rule of RULES) {
            if (col[rule]) col[rule] = col[rule].replace(ADMIN_ONLY + QUERY_BOOK, QUERY_BOOK)
        }
        app.save(col)

        const view = app.findCollectionByNameOrId('books_audit_log')
        view.viewQuery = view.viewQuery.replace(ANCHOR + BRANCHES, ANCHOR).replace(NO_BOOK_FALLBACK, OLDEST)
        app.save(view)

        const books = app.findCollectionByNameOrId('books_books')
        books.indexes = books.indexes.filter(i => i !== CREATED_INDEX)
        app.save(books)
    }
)
