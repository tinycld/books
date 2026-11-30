/// <reference path="../../tinycld/server/pb_data/types.d.ts" />
// The journal line a line settles: a payment line names the invoice line it
// pays. The Go post check (server/line_settles.go) holds every rule; this is
// the field and the index that finds the lines that settle a given line.
// cascadeDelete is off: a delete never removes the settling line. The id of a
// record that does not exist is refused by PocketBase's relation validation.
// The index is full, not partial: PocketBase looks up `settles = ?` for each
// deleted line (its relation reference check), and SQLite cannot prove that
// a bound parameter is not empty, so a partial index would leave that lookup
// a scan of every line.
const SETTLES_INDEX = 'CREATE INDEX idx_books_jlines_settles ON books_journal_lines (settles)'

migrate(
    app => {
        const lines = app.findCollectionByNameOrId('books_journal_lines')
        lines.fields.add(
            new RelationField({
                name: 'settles',
                collectionId: lines.id,
                cascadeDelete: false,
                maxSelect: 1,
            })
        )
        lines.indexes.push(SETTLES_INDEX)
        app.save(lines)
    },
    app => {
        const lines = app.findCollectionByNameOrId('books_journal_lines')
        lines.indexes = lines.indexes.filter(index => !index.includes('idx_books_jlines_settles'))
        lines.fields.removeByName('settles')
        app.save(lines)
    }
)
