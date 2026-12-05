/// <reference path="../../tinycld/server/pb_data/types.d.ts" />
// The journal line a line settles: a payment line names the invoice line it
// pays. The Go post check (server/line_settles.go) holds every rule, the
// refusal of an id of no line too; this is the field and the index that finds
// the lines that settle a given line.
// The field is text, not a relation to the lines: PocketBase looks up
// `settles = ?` for each deleted line of a relation to its own collection, and
// no index serves that lookup once PRAGMA optimize has written statistics (a
// full index holds one value, '', for almost every line; a partial index
// cannot serve a bound value). A text field has no delete lookup.
// The index is partial: it holds only the lines that settle a line, so its
// statistics stay honest. A query repeats `settles != ''` to use it.
const SETTLES_INDEX = "CREATE INDEX idx_books_jlines_settles ON books_journal_lines (settles) WHERE settles != ''"

const ID = '^[a-z0-9]{15}$'

migrate(
    app => {
        const lines = app.findCollectionByNameOrId('books_journal_lines')
        lines.fields.add(new TextField({ name: 'settles', max: 15, pattern: ID }))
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
