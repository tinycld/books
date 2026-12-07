/// <reference path="../../tinycld/server/pb_data/types.d.ts" />
// Books access per book.
//
// books_access becomes one row per (user, book). Resolution, in order: an org
// owner or admin is admin; core access none is none; core readonly gives
// read_only when the member role or the book's default_level gives any access;
// a books_admins row (with core full) is admin in every book; otherwise the
// books_book_members role, else the book's default_level. The default book's
// default_level is bookkeeper, so an upgraded install resolves every user as
// 2100000000 did. server/book_access_test.go pins the table.
//
// Every rule that read the caller's row of books_access now also matches the
// row's book on the SAME alias row (proved by server/rule_alias_test.go), and
// every update rule pins book, so a row cannot move to another book.
const AUTH = '@request.auth.id != "" && @request.auth.disabled != true'
const OLD_ME = '@collection.books_access:me.user ?= @request.auth.id'
const NEW_ME = `${OLD_ME} && @collection.books_access:me.book ?= book`
const ANY_BOOK_READ = `${AUTH} && ${OLD_ME} && @collection.books_access:me.can_read ?= true`
const BOOKS_ADMIN = `${AUTH} && ${OLD_ME} && @collection.books_access:me.is_books_admin ?= true`
const BOOK_ADMIN = `${AUTH} && ${NEW_ME} && @collection.books_access:me.is_admin ?= true`
const PIN_BOOK = ' && @request.body.book:isset = false'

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

// The 2100000000 level and view, restored by the down path.
const OLD_LEVEL = `CASE
        WHEN u.role IN ('owner', 'admin') THEN 'admin'
        WHEN ${CORE_ACCESS} = 'none' THEN 'none'
        WHEN ${CORE_ACCESS} = 'readonly' THEN 'read_only'
        WHEN EXISTS (SELECT 1 FROM books_admins b WHERE b.user = u.id) THEN 'admin'
        ELSE 'bookkeeper'
    END`
const OLD_VIEW = `SELECT
                    u.id AS id,
                    u.id AS user,
                    CAST(${OLD_LEVEL} AS TEXT) AS level,
                    CAST((${OLD_LEVEL}) != 'none' AS BOOLEAN) AS can_read,
                    CAST((${OLD_LEVEL}) IN ('bookkeeper', 'admin') AS BOOLEAN) AS can_write,
                    CAST((${OLD_LEVEL}) = 'admin' AS BOOLEAN) AS is_admin
                FROM users u`
const OLD_READ = `${AUTH} && ${OLD_ME} && @collection.books_access:me.can_read ?= true`
const OLD_ADMIN = `${AUTH} && ${OLD_ME} && @collection.books_access:me.is_admin ?= true`

const ORG_WIDE = ['books_admins', 'books_books', 'books_book_members', 'books_access']
const RULES = ['listRule', 'viewRule', 'createRule', 'updateRule', 'deleteRule']

// The books collections whose rules follow the caller's level in the row's
// book: every one with a book field but the org-wide access tables.
const perBookCollections = app =>
    app
        .findAllCollections()
        .filter(col => col.name.startsWith('books_') && !ORG_WIDE.includes(col.name) && col.fields.getByName('book'))

const isSet = rule => rule !== null && rule !== undefined

migrate(
    app => {
        const access = app.findCollectionByNameOrId('books_access')
        access.viewQuery = `SELECT
                (u.id || b.id) AS id,
                u.id AS user,
                b.id AS book,
                CAST(${LEVEL} AS TEXT) AS level,
                CAST((${LEVEL}) != 'none' AS BOOLEAN) AS can_read,
                CAST((${LEVEL}) IN ('bookkeeper', 'admin') AS BOOLEAN) AS can_write,
                CAST((${LEVEL}) = 'admin' AS BOOLEAN) AS is_admin,
                CAST(${BOOKS_ADMIN_SQL} AS BOOLEAN) AS is_books_admin
            FROM users u CROSS JOIN books_books b`
        app.save(access)

        for (const col of perBookCollections(app)) {
            for (const key of RULES) {
                const rule = col[key]
                if (!isSet(rule) || !rule.includes(OLD_ME)) continue
                col[key] = rule.split(OLD_ME).join(NEW_ME)
            }
            if (col.type === 'base' && isSet(col.updateRule)) {
                col.updateRule = `(${col.updateRule})${PIN_BOOK}`
            }
            app.save(col)
        }

        access.listRule = `${AUTH} && (user = @request.auth.id || (${NEW_ME} && @collection.books_access:me.is_admin ?= true))`
        access.viewRule = access.listRule
        app.save(access)

        const admins = app.findCollectionByNameOrId('books_admins')
        admins.listRule = ANY_BOOK_READ
        admins.viewRule = ANY_BOOK_READ
        admins.createRule = BOOKS_ADMIN
        admins.deleteRule = BOOKS_ADMIN
        app.save(admins)

        const books = app.findCollectionByNameOrId('books_books')
        const BOOK_READ = `${AUTH} && ${OLD_ME} && @collection.books_access:me.book ?= id && @collection.books_access:me.can_read ?= true`
        books.listRule = BOOK_READ
        books.viewRule = BOOK_READ
        books.createRule = null
        books.updateRule = BOOKS_ADMIN
        books.deleteRule = null
        app.save(books)

        const members = app.findCollectionByNameOrId('books_book_members')
        members.listRule = `${AUTH} && (user = @request.auth.id || (${BOOK_ADMIN}))`
        members.viewRule = members.listRule
        members.createRule = BOOK_ADMIN
        members.updateRule = `(${BOOK_ADMIN}) && @request.body.book:isset = false && @request.body.user:isset = false`
        members.deleteRule = BOOK_ADMIN
        app.save(members)
    },
    app => {
        // Rules first: they read the view's book column, which the old view
        // does not have.
        for (const name of ['books_books', 'books_book_members']) {
            const col = app.findCollectionByNameOrId(name)
            for (const key of RULES) col[key] = null
            app.save(col)
        }

        const admins = app.findCollectionByNameOrId('books_admins')
        admins.listRule = OLD_READ
        admins.viewRule = OLD_READ
        admins.createRule = OLD_ADMIN
        admins.deleteRule = OLD_ADMIN
        app.save(admins)

        for (const col of perBookCollections(app)) {
            if (col.type === 'base' && isSet(col.updateRule)) {
                const rule = col.updateRule
                if (rule.startsWith('(') && rule.endsWith(`)${PIN_BOOK}`)) {
                    col.updateRule = rule.slice(1, rule.length - PIN_BOOK.length - 1)
                }
            }
            for (const key of RULES) {
                const rule = col[key]
                if (!isSet(rule)) continue
                col[key] = rule.split(NEW_ME).join(OLD_ME)
            }
            app.save(col)
        }

        const access = app.findCollectionByNameOrId('books_access')
        access.listRule = `${AUTH} && (user = @request.auth.id || (${OLD_ME} && @collection.books_access:me.is_admin ?= true))`
        access.viewRule = access.listRule
        app.save(access)
        access.viewQuery = OLD_VIEW
        app.save(access)
    }
)
