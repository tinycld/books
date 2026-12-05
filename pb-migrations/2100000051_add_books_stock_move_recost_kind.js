/// <reference path="../../tinycld/server/pb_data/types.d.ts" />
// The stock move kind 'recost': a row of a re-cost that posted on a later day
// than the document it re-costs (server/stock_posting.go, addRecostTiming).
//
// A re-cost of a document whose day is closed posts on the day of its cause.
// The costing replay gives the document's stock moves their new value on
// their own day, so the sum of the moves through the end of the closed month
// changed while the ledger of that month did not, and Inventory Valuation of
// a closed month changed. Two rows of this kind, quantity 0, now name each
// such re-cost: one on the document's day that takes the change out, one on
// the re-cost's day that puts it in.
//
// No backfill: a book holds such a re-cost only when a stock-in after a close
// date re-priced an oversold move of the closed period. Its closed month
// reads as before this migration until that re-cost is posted again.
const KIND = 'recost'

migrate(
    app => {
        const moves = app.findCollectionByNameOrId('books_stock_moves')
        const kind = moves.fields.getByName('kind')
        kind.values = [...kind.values, KIND]
        app.save(moves)
    },
    app => {
        const moves = app.findCollectionByNameOrId('books_stock_moves')
        const kind = moves.fields.getByName('kind')
        kind.values = kind.values.filter(value => value !== KIND)
        app.save(moves)
    }
)
