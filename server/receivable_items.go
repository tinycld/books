package books

// receivableItemsCollection stores the rows of every receivable item: one row
// per posted Accounts receivable journal line (source line), one per
// application of a posted payment and two per application of a posted credit
// memo (source application). Only Books writes it, with raw SQL from the three
// queries below (receivableQueries), inside the transaction of the write
// that changes a row. settled is the day the balance of the row's customer
// and item becomes zero and stays zero, or receivableOpen while the item is
// open: the A/R Aging reads only the rows with settled after its As of day.
const (
	receivableItemsCollection   = "books_receivable_items"
	receivableSourceLine        = "line"
	receivableSourceApplication = "application"
	receivableOpen              = openItemDay
)

// receivableColumns are the columns the three queries give, in their order.
// The rows are written by SQL, past the book scope hook, so each query gives
// the book of the row it reads.
const receivableColumns = "id, source, customer, entry, date, currency, debit, credit, item, item_kind, item_number, item_seq, due_date, book"

// A line's entry names its document (e), or the entry it reverses names it
// (r); a reversal carries the doc_type of what it reverses.
const (
	receivableIsDoc = "COALESCE(e.doc_type, '') IN ('invoice', 'payment', 'credit_memo') AND COALESCE(NULLIF(e.document, ''), NULLIF(r.document, '')) IS NOT NULL"
	receivableDocID = "COALESCE(NULLIF(e.document, ''), r.document)"
	// A write-off (w) and its void reversal change the invoice they name (wi,
	// whose entry is wie): their line is a row of that invoice's item.
	receivableIsWriteOff = "w.id IS NOT NULL"
	// A line that settles another line is a row of that line's item; a
	// manual line's item is the line itself; a reversal's line is the item
	// of its root line (reverses_line), the line of the first entry of the
	// reversal chain.
	receivableLineItem = "CASE WHEN " + receivableIsWriteOff + " THEN w.invoice WHEN " + receivableIsDoc + " THEN " + receivableDocID +
		" WHEN tl.id IS NOT NULL THEN tl.id" +
		" WHEN l.reverses_line != '' THEN l.reverses_line ELSE l.id END"
)

// receivableLastCreditPosition is the position of the last A/R credit line of
// l's entry: the line that holds a payment's unapplied part (paymentCredits).
const receivableLastCreditPosition = "(SELECT MAX(pl.position) FROM books_journal_lines pl JOIN books_accounts pa ON pa.id = pl.account " +
	"WHERE pl.entry = l.entry AND pa.type = 'accounts_receivable' AND pl.credit > 0)"

// settledLineID is the id of the line that line l settles, or NULL: its own
// settles, or, on a reversal's line, the settles of its root line (ol, joined
// on reverses_line before settledLineJoins; a reversal does not copy settles).
// Both line queries join that line (tl) and its entry (te) with
// settledLineJoins, so a settling line takes the number, sequence and date of
// the entry it settles. The item reads tl.id.
const (
	settledLineID    = "COALESCE(NULLIF(l.settles, ''), NULLIF(ol.settles, ''))"
	settledLineJoins = "LEFT JOIN books_journal_lines tl ON tl.id = " + settledLineID + " " +
		"LEFT JOIN books_journal_entries te ON te.id = tl.entry "
)

// receivableLinesSQL is one row per posted journal line on an
// accounts-receivable account. A reversal's line belongs to the item of its
// root line and takes the number and the due day of that line's entry (oe),
// so the void of a reversal reopens the first entry's item at its own age. A write-off's line and
// its void reversal's belong to the invoice it writes off, with that invoice's
// number and due day, so the write-off settles the invoice. A line that
// settles another line, and its void reversal's line, belong to the settled
// line's item, with the number of that line's entry (te) and its date as due
// day. On the last A/R line of a posted payment's own entry, credit is the
// payment's credited (its unapplied part, 0 when it has none); its other A/R
// lines, one per other receivable account of the invoices it pays, give 0: its
// applications are the other query's rows. It ends in its WHERE, so a refresh
// adds " AND l.entry = {:entry}".
const receivableLinesSQL = "SELECT l.id AS id, '" + receivableSourceLine + "' AS source, l.customer AS customer, l.entry AS entry, l.date AS date, l.currency AS currency, l.debit AS debit, " +
	"CAST(CASE WHEN p.id IS NULL OR l.credit = 0 THEN l.credit WHEN l.position = " + receivableLastCreditPosition + " THEN p.credited ELSE 0 END AS INTEGER) AS credit, " +
	"CAST(" + receivableLineItem + " AS TEXT) AS item, " +
	"CAST(CASE WHEN " + receivableIsWriteOff + " THEN 'invoice' WHEN " + receivableIsDoc + " THEN e.doc_type ELSE 'entry' END AS TEXT) AS item_kind, " +
	"CAST(CASE WHEN " + receivableIsWriteOff + " THEN wie.number ELSE COALESCE(te.number, oe.number, r.number, e.number) END AS TEXT) AS item_number, " +
	"CAST(CASE WHEN " + receivableIsWriteOff + " THEN wie.sequence ELSE COALESCE(te.sequence, oe.sequence, r.sequence, e.sequence) END AS INTEGER) AS item_seq, " +
	"CAST(CASE WHEN " + receivableIsWriteOff + " THEN wi.due_date WHEN " + receivableIsDoc + " AND e.doc_type = 'invoice' THEN i.due_date ELSE COALESCE(te.date, oe.date, r.date, e.date) END AS TEXT) AS due_date, l.book AS book " +
	"FROM books_journal_lines l " +
	"JOIN books_accounts a ON a.id = l.account " +
	"JOIN books_journal_entries e ON e.id = l.entry " +
	"LEFT JOIN books_journal_entries r ON r.id = e.reverses " +
	"LEFT JOIN books_journal_lines ol ON ol.id = l.reverses_line " +
	"LEFT JOIN books_journal_entries oe ON oe.id = ol.entry " +
	"LEFT JOIN books_payments p ON p.id = e.document AND e.doc_type = 'payment' AND p.entry = e.id AND p.status = 'posted' " +
	"LEFT JOIN books_invoices i ON e.doc_type = 'invoice' AND i.id = " + receivableDocID + " " +
	"LEFT JOIN books_write_offs w ON e.doc_type = 'write_off' AND w.id = " + receivableDocID + " " +
	"LEFT JOIN books_invoices wi ON wi.id = w.invoice " +
	"LEFT JOIN books_journal_entries wie ON wie.id = wi.entry " +
	settledLineJoins +
	"WHERE l.posted = TRUE AND a.type = 'accounts_receivable'"

// receivableApplicationsSQL is one row per application of a posted payment, a
// credit on the invoice it pays. It ends in its WHERE, so a refresh adds
// " AND pa.payment = {:payment}" or " AND pa.invoice = {:invoice}".
const receivableApplicationsSQL = "SELECT pa.id AS id, '" + receivableSourceApplication + "' AS source, p.customer AS customer, p.entry AS entry, p.date AS date, p.currency AS currency, " +
	"CAST(0 AS INTEGER) AS debit, pa.amount AS credit, " +
	"CAST(pa.invoice AS TEXT) AS item, " +
	"CAST('invoice' AS TEXT) AS item_kind, " +
	"CAST(ie.number AS TEXT) AS item_number, " +
	"CAST(ie.sequence AS INTEGER) AS item_seq, " +
	"i.due_date AS due_date, p.book AS book " +
	"FROM books_payment_applications pa " +
	"JOIN books_payments p ON p.id = pa.payment " +
	"JOIN books_invoices i ON i.id = pa.invoice " +
	"JOIN books_journal_entries ie ON ie.id = i.entry " +
	"WHERE p.status = 'posted'"

// receivableCreditApplicationsSQL is two rows per application of a posted
// credit memo, both at the apply date with the memo's customer, currency and
// entry: a credit of the amount on the invoice's item (the application's id)
// and a debit of the amount on the memo's item (the application's id in upper
// case: 15 characters, the same on every run, and never a PocketBase id, which
// is lower case). The memo's own line keeps its full credit at its date, so
// the memo's item is its unapplied rest from the apply date, and the two rows
// add to zero. It is wrapped, so a refresh adds " AND ca.entry = {:entry}" or
// " AND ca.item = {:invoice}" on its own columns; the extra credit_memo column
// is not stored (receivableItems.insert selects receivableColumns).
const receivableCreditApplicationsSQL = "SELECT * FROM (" +
	"SELECT ca.id AS id, '" + receivableSourceApplication + "' AS source, m.customer AS customer, m.entry AS entry, ca.date AS date, m.currency AS currency, " +
	"CAST(0 AS INTEGER) AS debit, ca.amount AS credit, CAST(ca.invoice AS TEXT) AS item, CAST('invoice' AS TEXT) AS item_kind, " +
	"CAST(ie.number AS TEXT) AS item_number, CAST(ie.sequence AS INTEGER) AS item_seq, CAST(i.due_date AS TEXT) AS due_date, m.book AS book, ca.credit_memo AS credit_memo " +
	"FROM " + creditMemoApplicationsCollection + " ca JOIN books_credit_memos m ON m.id = ca.credit_memo " +
	"JOIN books_invoices i ON i.id = ca.invoice JOIN books_journal_entries ie ON ie.id = i.entry WHERE m.status = 'posted' " +
	"UNION ALL " +
	"SELECT UPPER(ca.id) AS id, '" + receivableSourceApplication + "' AS source, m.customer, m.entry, ca.date, m.currency, " +
	"ca.amount AS debit, CAST(0 AS INTEGER) AS credit, CAST(ca.credit_memo AS TEXT), CAST('credit_memo' AS TEXT), " +
	"CAST(me.number AS TEXT), CAST(me.sequence AS INTEGER), CAST(m.date AS TEXT), m.book, ca.credit_memo " +
	"FROM " + creditMemoApplicationsCollection + " ca JOIN books_credit_memos m ON m.id = ca.credit_memo " +
	"JOIN books_journal_entries me ON me.id = m.entry WHERE m.status = 'posted'" +
	") ca WHERE TRUE"

// receivableQueries are the three queries of the stored rows.
var receivableQueries = []string{receivableLinesSQL, receivableApplicationsSQL, receivableCreditApplicationsSQL}

// receivableItems is the stored receivable table: its rows, settled days,
// refresh, verify and rebuild are the open-items engine's (open_items.go).
var receivableItems = openItemsTable{
	Collection: receivableItemsCollection, Party: "customer", Columns: receivableColumns,
	Queries: receivableQueries, Open: receivableOpen, Noun: "receivable", ReadOnly: msgReceivableItemsReadOnly,
}
