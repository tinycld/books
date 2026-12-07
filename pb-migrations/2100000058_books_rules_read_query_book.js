/// <reference path="../../tinycld/server/pb_data/types.d.ts" />
// A report run names its book with ?book=<id>. The term reads no column of the
// row, so the report engine keeps its one-row-term fast form; a request with no
// ?book= (every list and realtime call of the client) passes it.
const TERM = '(@request.query.book = "" || @collection.books_access:me.book ?= @request.query.book)'

const ORG_WIDE = ['books_admins', 'books_books', 'books_book_members', 'books_access']

// The books collections whose rules follow the caller's level in the row's
// book, as 2100000056 picks them.
const perBookCollections = app =>
    app
        .findAllCollections()
        .filter(col => col.name.startsWith('books_') && !ORG_WIDE.includes(col.name) && col.fields.getByName('book'))

function wrap(rule) {
    if (rule === null || rule === '' || !rule.includes('@collection.books_access:me.')) return rule
    return `(${rule}) && ${TERM}`
}

function unwrap(rule) {
    if (rule === null || !rule.endsWith(` && ${TERM}`)) return rule
    return rule.slice(1, -(` && ${TERM}`.length + 1))
}

migrate(
    app => {
        for (const col of perBookCollections(app)) {
            col.listRule = wrap(col.listRule)
            col.viewRule = wrap(col.viewRule)
            app.save(col)
        }
    },
    app => {
        for (const col of perBookCollections(app)) {
            col.listRule = unwrap(col.listRule)
            col.viewRule = unwrap(col.viewRule)
            app.save(col)
        }
    }
)
