/// <reference path="../../tinycld/server/pb_data/types.d.ts" />
// Books audits its books and their memberships (server/audit.go), and only an
// admin of the book reads those rows (Q42).
//
// The view files a book's own row under the book itself, and a membership's
// row under the membership's book (or, once it is deleted, the book in its
// delete snapshot, as 2100000055 does for every scoped table). Without these
// branches both would fall to the oldest book.
//
// A row whose book no longer exists (the delete row of a book, and the rows
// of the settings, sequences and memberships its delete removed) is filed
// under the oldest book: audit rows stay (Q39), and an admin of the oldest
// book must read who deleted a book. The check is a seek of books_books by its
// primary key, so it adds no scan for each row.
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
const OPEN = 'CAST(COALESCE(\n    NULLIF(CASE a.resource_type '
const OPEN_LIVE = 'CAST(COALESCE((SELECT bk.id FROM books_books bk WHERE bk.id = COALESCE(\n    NULLIF(CASE a.resource_type '
const CLOSE = "NULLIF(json_extract(a.snapshot, '$.book'), ''),\n    (SELECT b.id"
const CLOSE_LIVE = "NULLIF(json_extract(a.snapshot, '$.book'), ''))),\n    (SELECT b.id"
const QUERY_BOOK = ') && (@request.query.book = "" || @collection.books_access:me.book ?= @request.query.book)'
const ADMIN_ONLY =
    ' && ((record_type != "books_books" && record_type != "books_book_members") || @collection.books_access:me.is_admin ?= true)'
const RULES = ['listRule', 'viewRule']

const holdsOnce = (text, part) => text.split(part).length === 2

migrate(
    app => {
        const view = app.findCollectionByNameOrId('books_audit_log')
        for (const part of [ANCHOR, OPEN, CLOSE]) {
            if (!holdsOnce(view.viewQuery, part)) {
                throw new Error(`2100000062: the books_audit_log query does not hold "${part}" once`)
            }
        }
        view.viewQuery = view.viewQuery
            .replace(OPEN, OPEN_LIVE)
            .replace(CLOSE, CLOSE_LIVE)
            .replace(ANCHOR, ANCHOR + BRANCHES)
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
        view.viewQuery = view.viewQuery
            .replace(ANCHOR + BRANCHES, ANCHOR)
            .replace(CLOSE_LIVE, CLOSE)
            .replace(OPEN_LIVE, OPEN)
        app.save(view)
    }
)
