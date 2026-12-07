package books

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"

	"tinycld.org/core/background"
	"tinycld.org/core/changesignal"
)

// openItemsTable is one stored open-items table: one row per movement of an
// item of one party, written only by Books from Queries, with the day each
// item settles. receivableItems and payableItems are its two values.
//
// Every write of the table is set-based SQL (insert, settle, rebuildBook,
// refresh), not a record save, by design (the human's ruling on the phase 2
// audit). Each skips the field checks, the book-scope hook and per-row
// realtime. That is safe because the table is a projection of validated
// ledger rows: Queries take every value, the book and every relation from
// JOINs of stored journal lines and documents, which their own saves checked;
// registerWriteGuard refuses every REST write; verify and the rebuild route
// find and fix a drift; and changesignal.Touch tells the live queries in
// place of a per-row realtime event.
type openItemsTable struct {
	Collection string   // the stored collection: books_receivable_items or books_payable_items
	Party      string   // the party column: customer or vendor
	Columns    string   // the columns every query gives, in their order
	Queries    []string // the row queries; each ends in its WHERE
	Open       string   // settled while the item is open
	Noun       string   // "receivable": names the table in error texts
	ReadOnly   string   // the refusal of a REST write
}

// openItemDay is settled while an item is open: after every As of day.
const openItemDay = "9999-12-31"

// itemPair names one item of one party: the unit settled is computed for. A
// blank Party is the rows with no party.
type itemPair struct {
	Party string `db:"party"`
	Item  string `db:"item"`
}

// itemPart is one of the queries narrowed to the rows a refresh writes again.
type itemPart struct{ query, where string }

// itemPairChunk bounds the pairs of one settle statement, under SQLite's
// limit of bound values.
const itemPairChunk = 500

// insert stores the rows query gives; where narrows it (" AND
// l.entry = {:entry}"). It returns how many rows it wrote.
//
// An INSERT ... SELECT, past the field checks, the book-scope hook and
// per-row realtime: each value, the book included, comes from JOINs of
// validated ledger rows (see openItemsTable), and the caller signals the
// table.
func (t openItemsTable) insert(tx core.App, query, where string, params dbx.Params) (int64, error) {
	res, err := tx.DB().NewQuery("INSERT INTO " + t.Collection + " (" + t.Columns + ", settled) SELECT " +
		t.Columns + ", '" + t.Open + "' FROM (" + query + where + ")").Bind(params).Execute()
	if err != nil {
		return 0, fmt.Errorf("books: store %s rows: %w", t.Noun, err)
	}
	return res.RowsAffected()
}

// settledSQL gives, for each party and item of the stored rows (where: "" for
// all of them, or a WHERE on the stored rows that keeps or drops each party
// and item whole), the day its balance becomes zero and stays zero: the first
// day with no later day (itself included) whose end-of-day balance is not
// zero. An item whose last balance is not zero is open. The day is the same
// for either sign of the balance, so both tables read SUM(debit - credit).
func (t openItemsTable) settledSQL(where string) string {
	p := t.Party
	return `
	WITH d AS (
		SELECT ` + p + `, item, date, SUM(debit - credit) AS net
		FROM ` + t.Collection + ` ` + where + ` GROUP BY ` + p + `, item, date
	), r AS (
		SELECT ` + p + `, item, date,
		       SUM(net) OVER (PARTITION BY ` + p + `, item ORDER BY date) AS bal
		FROM d
	), z AS (
		SELECT ` + p + `, item, date,
		       SUM(bal != 0) OVER (PARTITION BY ` + p + `, item ORDER BY date
		                           ROWS BETWEEN CURRENT ROW AND UNBOUNDED FOLLOWING) AS later
		FROM r
	)
	SELECT z.` + p + ` AS ` + p + `, z.item AS item,
	       COALESCE(MIN(CASE WHEN z.later = 0 THEN z.date END), '` + t.Open + `') AS settled
	FROM z
	GROUP BY z.` + p + `, z.item`
}

// settleSQL writes settled on the stored rows of the pairs that where (a WHERE
// on the stored rows, or "" for all) selects: only the rows whose day changes
// are written.
func (t openItemsTable) settleSQL(where string) string {
	c := t.Collection
	return "UPDATE " + c + " SET settled = s.settled FROM (" +
		t.settledSQL(where) + ") s WHERE s." + t.Party + " = " + c + "." + t.Party + " AND s.item = " +
		c + ".item AND s.settled != " + c + ".settled"
}

// settle writes settled on the stored rows of pairs (a blank party is the
// rows with no party), or of every item when pairs is nil. It returns how many
// rows it changed.
//
// One UPDATE per chunk, past the field checks, the book-scope hook and
// per-row realtime: it writes only settled, a day computed from the stored
// rows (see openItemsTable), and the caller signals the table.
func (t openItemsTable) settle(tx core.App, pairs []itemPair) (int64, error) {
	update := func(where string, params dbx.Params) (int64, error) {
		res, err := tx.DB().NewQuery(t.settleSQL(where)).Bind(params).Execute()
		if err != nil {
			return 0, fmt.Errorf("books: settle %s items: %w", t.Noun, err)
		}
		return res.RowsAffected()
	}
	if pairs == nil {
		return update("", nil)
	}
	// A row with no party holds '' (PocketBase writes '' for an empty
	// relation), never NULL: a NULL would match neither the comparison nor the
	// join on the party, so the blank party here finds exactly those rows.
	var changed int64
	for start := 0; start < len(pairs); start += itemPairChunk {
		chunk := pairs[start:min(start+itemPairChunk, len(pairs))]
		params := dbx.Params{}
		terms := make([]string, len(chunk))
		for i, p := range chunk {
			c, it := fmt.Sprintf("c%d", i), fmt.Sprintf("i%d", i)
			terms[i], params[c], params[it] = "("+t.Party+" = {:"+c+"} AND item = {:"+it+"})", p.Party, p.Item
		}
		n, err := update("WHERE "+strings.Join(terms, " OR "), params)
		if err != nil {
			return 0, err
		}
		changed += n
	}
	return changed, nil
}

// ItemDrift is one stored open-item row that disagrees with the book. Problem
// is "stale" (stored, and the queries give no such row), "missing" (the
// queries give it, and it is not stored so) or "settled" (its settled day is
// not the day its item's balance stays zero from).
type ItemDrift struct {
	ID      string `db:"id" json:"id"`
	Entry   string `db:"entry" json:"entry"`
	Item    string `db:"item" json:"item"`
	Problem string `db:"problem" json:"problem"`
}

// maxItemDriftsReported bounds the rows the rebuild route lists for one
// table; the route also answers the count of all of them.
const maxItemDriftsReported = 100

// inBook keeps the rows of one book; a party and its items are in one book,
// so it keeps each party and item whole.
const inBook = "WHERE book = {:book}"

// rebuildBook makes the stored rows of one book equal the queries, for a book
// written past the hooks (a repair): the other books' rows stay as they are.
//
// The DELETE, insert and settle UPDATE skip the field checks, the book-scope
// hook and per-row realtime: the rows are the queries' projection of
// validated ledger rows (see openItemsTable), and the Touch below signals the
// table.
func (t openItemsTable) rebuildBook(tx core.App, book string) error {
	params := dbx.Params{"book": book}
	if _, err := tx.DB().NewQuery("DELETE FROM " + t.Collection + " " + inBook).Bind(params).Execute(); err != nil {
		return fmt.Errorf("books: clear %s rows: %w", t.Noun, err)
	}
	for _, query := range t.Queries {
		if _, err := t.insert(tx, "SELECT * FROM ("+query+")", " "+inBook, params); err != nil {
			return err
		}
	}
	if _, err := tx.DB().NewQuery(t.settleSQL(inBook)).Bind(params).Execute(); err != nil {
		return fmt.Errorf("books: settle %s items: %w", t.Noun, err)
	}
	changesignal.Touch(tx, t.Collection)
	return nil
}

// verify compares the stored rows of book with the queries, both ways, and
// each row's settled with the day its item settles. Every write path
// refreshes the rows it changes, so a drift means one missed it.
func (t openItemsTable) verify(app core.App, book string) ([]ItemDrift, error) {
	parts := make([]string, len(t.Queries))
	for i, query := range t.Queries {
		parts[i] = "SELECT " + t.Columns + " FROM (" + query + ")"
	}
	// One SELECT over the union: a bare compound would bind the EXCEPT below to
	// its first query only.
	computed := "SELECT " + t.Columns + " FROM (" + strings.Join(parts, " UNION ALL ") + ") " + inBook
	stored := "SELECT " + t.Columns + " FROM " + t.Collection + " " + inBook
	drifts := []ItemDrift{}
	err := app.DB().NewQuery(`
		SELECT id, entry, item, problem FROM (
			SELECT id, entry, item, 'stale' AS problem FROM (` + stored + ` EXCEPT ` + computed + `)
			UNION ALL
			SELECT id, entry, item, 'missing' AS problem FROM (` + computed + ` EXCEPT ` + stored + `)
			UNION ALL
			SELECT t.id, t.entry, t.item, 'settled' AS problem FROM ` + t.Collection + ` t
			JOIN (` + t.settledSQL(inBook) + `) s ON s.` + t.Party + ` = t.` + t.Party + ` AND s.item = t.item
			WHERE t.book = {:book} AND s.settled != t.settled
		) ORDER BY problem, id`).Bind(dbx.Params{"book": book}).All(&drifts)
	if err != nil {
		return nil, fmt.Errorf("books: compare the %s rows with the book: %w", t.Noun, err)
	}
	return drifts, nil
}

// refresh replaces the stored rows that match stale (a condition on the
// table) with the rows parts give, then settles every party and item that
// lost or gained a row. stale must match every row parts can give, so no row
// is stored twice. It must run in the transaction of the write that changed
// the rows: a refresh outside one could commit without that write.
//
// The DELETE of stale rows, the inserts and the settle skip the field checks,
// the book-scope hook and per-row realtime: the rows are the queries'
// projection of validated ledger rows (see openItemsTable), and the Touch
// below signals the table.
func (t openItemsTable) refresh(tx core.App, stale string, params dbx.Params, parts ...itemPart) error {
	if !tx.IsTransactional() {
		return errors.New("books: " + t.Noun + " rows are refreshed only inside the transaction of the write")
	}
	touched := map[itemPair]bool{}
	collect := func() error {
		var pairs []itemPair
		err := tx.DB().NewQuery("SELECT DISTINCT " + t.Party + " AS party, item FROM " + t.Collection + " WHERE " + stale).Bind(params).All(&pairs)
		if err != nil {
			return fmt.Errorf("books: read the items of %s rows: %w", t.Noun, err)
		}
		for _, p := range pairs {
			touched[p] = true
		}
		return nil
	}
	if err := collect(); err != nil {
		return err
	}
	res, err := tx.DB().NewQuery("DELETE FROM " + t.Collection + " WHERE " + stale).Bind(params).Execute()
	if err != nil {
		return fmt.Errorf("books: clear stale %s rows: %w", t.Noun, err)
	}
	changed, err := res.RowsAffected()
	if err != nil {
		return err
	}
	for _, part := range parts {
		n, err := t.insert(tx, part.query, part.where, params)
		if err != nil {
			return err
		}
		changed += n
	}
	if changed == 0 {
		return nil
	}
	if err := collect(); err != nil {
		return err
	}
	pairs := make([]itemPair, 0, len(touched))
	for p := range touched {
		pairs = append(pairs, p)
	}
	if _, err := t.settle(tx, pairs); err != nil {
		return err
	}
	changesignal.Touch(tx, t.Collection)
	return nil
}

// registerWriteGuard refuses every REST write of the stored rows, a
// superuser's too: the collection's rules stop everyone else, and a row a
// person wrote would disagree with the book until the next rebuild.
func (t openItemsTable) registerWriteGuard(app core.App) {
	refuseWrite := func(e *core.RecordRequestEvent) error { return refuse("%s", t.ReadOnly) }
	app.OnRecordCreateRequest(t.Collection).BindFunc(refuseWrite)
	app.OnRecordUpdateRequest(t.Collection).BindFunc(refuseWrite)
	app.OnRecordDeleteRequest(t.Collection).BindFunc(refuseWrite)
}

// repair rebuilds the stored rows of book when they disagree with it.
func (t openItemsTable) repair(tx core.App, book string) error {
	drifts, err := t.verify(tx, book)
	if err != nil || len(drifts) == 0 {
		return err
	}
	return t.rebuildBook(tx, book)
}

// repairReversalItems rebuilds the stored rows of a book whose rows were
// written before a reversal's line named its root line (reverses_line,
// migration 2100000050): a row of such a line can still carry the item the
// old lookup by position gave it. The migration fills reverses_line but cannot
// run the rebuild, so Books runs this when the server starts. Only the books
// that hold such a row are rebuilt, each by itself; it writes nothing once the
// stored rows are right. It reports whether it rebuilt.
func (t openItemsTable) repairReversalItems(app core.App) (bool, error) {
	var books []string
	err := app.DB().NewQuery("SELECT DISTINCT i.book FROM " + t.Collection + " i " +
		"JOIN books_journal_lines l ON l.id = i.id " +
		"WHERE i.source = 'line' AND i.item_kind = 'entry' AND l.reverses_line != '' AND i.item != l.reverses_line").Column(&books)
	if err != nil {
		return false, fmt.Errorf("books: read the %s rows of reversal lines: %w", t.Noun, err)
	}
	if len(books) == 0 {
		return false, nil
	}
	return true, app.RunInTransaction(func(tx core.App) error {
		for _, book := range books {
			if err := t.rebuildBook(tx, book); err != nil {
				return err
			}
		}
		return nil
	})
}

// registerReversalItemRepair runs repairReversalItems for both tables when
// the server starts, as a background job: the app's terminate waits for it.
func registerReversalItemRepair(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		background.For(app, "books").Run("books reversal items repair", func(ctx context.Context) {
			for _, t := range []openItemsTable{receivableItems, payableItems} {
				rebuilt, err := t.repairReversalItems(app)
				if err != nil {
					log.ErrorContext(ctx, "reversal items repair failed", "table", t.Collection, "err", err)
					continue
				}
				if rebuilt {
					log.InfoContext(ctx, "rebuilt the stored rows of reversal lines", "table", t.Collection)
				}
			}
		})
		return e.Next()
	})
}

// bindItemRefresh binds refresh after each update of collection. Bind it
// after the collection's serialized guard: e.App is then the guard's
// transaction and the record is written.
func bindItemRefresh(app core.App, collection string, refresh func(tx core.App, r *core.Record) error) {
	app.OnRecordUpdate(collection).BindFunc(func(e *core.RecordEvent) error {
		if err := e.Next(); err != nil {
			return err
		}
		return refresh(e.App, e.Record)
	})
}
