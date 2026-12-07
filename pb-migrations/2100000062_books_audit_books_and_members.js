/// <reference path="../../tinycld/server/pb_data/types.d.ts" />
// Books audits its books and their memberships (server/audit.go), and only an
// admin of the book reads those rows (Q42).
//
// The view files a book's own row under the book itself, and a membership's
// row under the membership's book (or, once it is deleted, the book in its
// delete snapshot, as 2100000055 does for every scoped table). Without these
// branches both would fall to the oldest book.
//
// A deleted book's rows keep the deleted book's id: its own delete row, and
// the rows of the settings and number sequences its delete removed. No
// reader has access to a book that does not exist, so only a superuser reads
// them (the human's ruling on Q39). Settings and sequences are deleted only
// with their book (settings.go, sequences.go), and that delete writes no
// audit row and leaves no snapshot, so their rows that find no live row get
// no book, not the oldest book 2100000055 gives a row of an older install.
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
const NO_OLDEST_FOR_START_ROWS = `CASE WHEN a.resource_type IN ('books_settings', 'books_doc_sequences') THEN NULL ELSE ${OLDEST} END`
const QUERY_BOOK = ') && (@request.query.book = "" || @collection.books_access:me.book ?= @request.query.book)'
const ADMIN_ONLY =
    ' && ((record_type != "books_books" && record_type != "books_book_members") || @collection.books_access:me.is_admin ?= true)'
const RULES = ['listRule', 'viewRule']

const holdsOnce = (text, part) => text.split(part).length === 2

migrate(
    app => {
        const view = app.findCollectionByNameOrId('books_audit_log')
        for (const part of [ANCHOR, OLDEST]) {
            if (!holdsOnce(view.viewQuery, part)) {
                throw new Error(`2100000062: the books_audit_log query does not hold "${part}" once`)
            }
        }
        view.viewQuery = view.viewQuery.replace(OLDEST, NO_OLDEST_FOR_START_ROWS).replace(ANCHOR, ANCHOR + BRANCHES)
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
        view.viewQuery = view.viewQuery.replace(ANCHOR + BRANCHES, ANCHOR).replace(NO_OLDEST_FOR_START_ROWS, OLDEST)
        app.save(view)
    }
)
