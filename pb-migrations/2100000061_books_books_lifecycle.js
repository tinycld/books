/// <reference path="../../tinycld/server/pb_data/types.d.ts" />
// Book lifecycle: a books admin creates, archives and deletes books.
//
// Create: a books admin (books_access.is_books_admin) creates a book through
// plain REST. The Go hook (server/book_lifecycle.go) gives it its settings row
// and number sequences in the same transaction, and, when copy_from names a
// book, copies the kinds in copy_kinds from it. copy_from and copy_kinds only
// carry the request: the hook empties them on the saved row. The caller must
// be able to read the source book.
//
// Update: the slug is the first part of every Books URL, so it never changes;
// the copy fields are for a create only.
//
// Delete: a books admin deletes an empty book that is not the last one (the
// Go hook refuses the others and removes the rows every book gets).
//
// Archive: an archived book is read-only for everyone, its admins included.
// books_access caps the level at read_only and can_write at false, so the
// rules and the Go writers (levelInBook reads the same view) agree. is_admin
// stays, so a book admin still manages the members (books_book_members keeps
// its rules); every other per-book write rule that tests is_admin also tests
// can_write on the same row. A books admin unarchives through the books_books
// update rule (is_books_admin).
//
// books_access lists the caller's own rows only for books they can read, so a
// private book's id is not listed to someone who has no access to it.
const AUTH = '@request.auth.id != "" && @request.auth.disabled != true'
const ME = '@collection.books_access:me.user ?= @request.auth.id'
const BOOKS_ADMIN = `${AUTH} && ${ME} && @collection.books_access:me.is_books_admin ?= true`
const SOURCE_READABLE =
    '(@request.body.copy_from:isset = false || @request.body.copy_from = "" || ' +
    '(@collection.books_access:src.user ?= @request.auth.id && ' +
    '@collection.books_access:src.book ?= @request.body.copy_from && ' +
    '@collection.books_access:src.can_read ?= true))'
const PIN_CREATE_ONLY =
    ' && @request.body.slug:isset = false && @request.body.copy_from:isset = false && @request.body.copy_kinds:isset = false'
const BOOK_ADMIN_TERM = `${ME} && @collection.books_access:me.book ?= book && @collection.books_access:me.is_admin ?= true`
const ACCESS_RULE_56 = `${AUTH} && (user = @request.auth.id || (${BOOK_ADMIN_TERM}))`
const ACCESS_RULE = `${AUTH} && ((user = @request.auth.id && can_read = true) || (${BOOK_ADMIN_TERM}))`

// An admin-only write rule (settings, number sequences, close overrides) gains
// can_write on the same alias row, which is false in an archived book.
const IS_ADMIN = '@collection.books_access:me.is_admin ?= true'
const IS_ADMIN_WRITER = `${IS_ADMIN} && @collection.books_access:me.can_write ?= true`
const WRITE_RULES = ['createRule', 'updateRule', 'deleteRule']
const ORG_WIDE = ['books_admins', 'books_books', 'books_book_members', 'books_access']
const perBookCollections = app =>
    app
        .findAllCollections()
        .filter(col => col.name.startsWith('books_') && !ORG_WIDE.includes(col.name) && col.fields.getByName('book'))
const isSet = rule => rule !== null && rule !== undefined
const adminOnlyWrite = rule =>
    isSet(rule) && rule.includes(IS_ADMIN) && !rule.includes('@collection.books_access:me.can_write')

// The level SQL of 2100000056, unchanged.
const CORE_ACCESS = `COALESCE(
        (SELECT a.access FROM org_pkg_access a
            WHERE a.user = u.id AND a.pkg = 'books' ORDER BY a.rowid LIMIT 1),
        CASE WHEN u.role = 'guest' THEN 'none' ELSE 'full' END)`
const GRANT = `COALESCE(
        (SELECT m.role FROM books_book_members m WHERE m.book = b.id AND m.user = u.id),
        b.default_level)`
const BOOKS_ADMIN_SQL = `(u.role IN ('owner', 'admin')
        OR (${CORE_ACCESS} = 'full' AND EXISTS (SELECT 1 FROM books_admins x WHERE x.user = u.id)))`
const LEVEL = `CASE
        WHEN u.role IN ('owner', 'admin') THEN 'admin'
        WHEN ${CORE_ACCESS} = 'none' THEN 'none'
        WHEN ${CORE_ACCESS} = 'readonly' THEN
            CASE WHEN ${GRANT} IN ('read_only', 'bookkeeper', 'admin') THEN 'read_only' ELSE 'none' END
        WHEN EXISTS (SELECT 1 FROM books_admins x WHERE x.user = u.id) THEN 'admin'
        WHEN ${GRANT} IN ('read_only', 'bookkeeper', 'admin') THEN ${GRANT}
        ELSE 'none'
    END`
// An archived book caps every level above read_only at read_only.
const ARCHIVED_LEVEL = `CASE
        WHEN b.archived != 0 AND (${LEVEL}) IN ('bookkeeper', 'admin') THEN 'read_only'
        ELSE ${LEVEL}
    END`

const VIEW_56 = `SELECT
                (u.id || b.id) AS id,
                u.id AS user,
                b.id AS book,
                CAST(${LEVEL} AS TEXT) AS level,
                CAST((${LEVEL}) != 'none' AS BOOLEAN) AS can_read,
                CAST((${LEVEL}) IN ('bookkeeper', 'admin') AS BOOLEAN) AS can_write,
                CAST((${LEVEL}) = 'admin' AS BOOLEAN) AS is_admin,
                CAST(${BOOKS_ADMIN_SQL} AS BOOLEAN) AS is_books_admin
            FROM users u CROSS JOIN books_books b`
const VIEW = `SELECT
                (u.id || b.id) AS id,
                u.id AS user,
                b.id AS book,
                CAST(${ARCHIVED_LEVEL} AS TEXT) AS level,
                CAST((${LEVEL}) != 'none' AS BOOLEAN) AS can_read,
                CAST((${LEVEL}) IN ('bookkeeper', 'admin') AND b.archived = 0 AS BOOLEAN) AS can_write,
                CAST((${LEVEL}) = 'admin' AS BOOLEAN) AS is_admin,
                CAST(${BOOKS_ADMIN_SQL} AS BOOLEAN) AS is_books_admin
            FROM users u CROSS JOIN books_books b`

migrate(
    app => {
        const books = app.findCollectionByNameOrId('books_books')
        books.fields.add(new TextField({ name: 'copy_from', max: 15, pattern: '^[a-z0-9]*$' }))
        books.fields.add(
            new SelectField({ name: 'copy_kinds', maxSelect: 3, values: ['accounts', 'products', 'tax_rates'] })
        )
        books.createRule = `${BOOKS_ADMIN} && ${SOURCE_READABLE}`
        books.updateRule = `${BOOKS_ADMIN}${PIN_CREATE_ONLY}`
        books.deleteRule = BOOKS_ADMIN
        app.save(books)

        const access = app.findCollectionByNameOrId('books_access')
        access.viewQuery = VIEW
        app.save(access)
        access.listRule = ACCESS_RULE
        access.viewRule = ACCESS_RULE
        app.save(access)

        for (const col of perBookCollections(app)) {
            let changed = false
            for (const key of WRITE_RULES) {
                if (!adminOnlyWrite(col[key])) continue
                col[key] = col[key].split(IS_ADMIN).join(IS_ADMIN_WRITER)
                changed = true
            }
            if (changed) app.save(col)
        }
    },
    app => {
        for (const col of perBookCollections(app)) {
            let changed = false
            for (const key of WRITE_RULES) {
                const rule = col[key]
                if (!isSet(rule) || !rule.includes(IS_ADMIN_WRITER)) continue
                col[key] = rule.split(IS_ADMIN_WRITER).join(IS_ADMIN)
                changed = true
            }
            if (changed) app.save(col)
        }

        const access = app.findCollectionByNameOrId('books_access')
        access.listRule = ACCESS_RULE_56
        access.viewRule = ACCESS_RULE_56
        app.save(access)
        access.viewQuery = VIEW_56
        app.save(access)

        // The rules first: the create rule reads copy_from.
        const books = app.findCollectionByNameOrId('books_books')
        books.createRule = null
        books.updateRule = BOOKS_ADMIN
        books.deleteRule = null
        app.save(books)
        books.fields.removeByName('copy_from')
        books.fields.removeByName('copy_kinds')
        app.save(books)
    }
)
