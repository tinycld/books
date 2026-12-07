package books

import (
	"database/sql"
	"errors"
	"fmt"
	"slices"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"
)

// textLink is a text field that holds the id of a Books row: a relation would
// add a cascade lookup to every delete of its target, or the target's
// collection depends on another field of the row. target is the collection
// the field's id names for r, or "" when the field is empty or names no
// book-scoped collection.
type textLink struct {
	field  string
	target func(r *core.Record) string
}

// entryDocumentCollections are the collections an entry's document names, by
// its doc type. A journal entry and a transfer name none.
var entryDocumentCollections = map[string]string{
	docTypeInvoice:             "books_invoices",
	docTypeSalesReceipt:        "books_sales_receipts",
	docTypeBill:                billsCollection,
	docTypeExpense:             expensesCollection,
	docTypePayment:             paymentsCollection,
	docTypeBillPayment:         billPaymentsCollection,
	docTypeCreditMemo:          "books_credit_memos",
	docTypeVendorCredit:        vendorCreditsCollection,
	docTypeVendorRefund:        vendorRefundsCollection,
	docTypeRefundReceipt:       "books_refund_receipts",
	docTypeWriteOff:            writeOffsCollection,
	docTypeDeposit:             depositsCollection,
	docTypeInventoryAdjustment: inventoryAdjustmentsCollection,
}

// scopedOrNone is name when it names a book-scoped collection, else "".
func scopedOrNone(name string) string {
	if isBookScoped(name) {
		return name
	}
	return ""
}

// byField targets the collection that another field of the row names
// through collections.
func byField(field string, collections map[string]string) func(r *core.Record) string {
	return func(r *core.Record) string { return scopedOrNone(collections[r.GetString(field)]) }
}

// sourceTarget is the collection a stock move's or an adjustment's source
// names: the source holds the collection name itself.
func sourceTarget(r *core.Record) string { return scopedOrNone(r.GetString("source")) }

// sourceLineTarget is the line collection of a stock move's source document.
func sourceLineTarget(r *core.Record) string {
	source := r.GetString("source")
	if source == inventoryAdjustmentsCollection {
		return inventoryAdjustmentLinesCollection
	}
	if kind, ok := salesDocKindOf(source); ok {
		return scopedOrNone(kind.LinesCollection)
	}
	return ""
}

func fixedTarget(collection string) func(*core.Record) string {
	return func(*core.Record) string { return collection }
}

// sendTarget is the collection of the document a send sent, by its doc type.
func sendTarget(r *core.Record) string {
	return scopedOrNone(documentKinds[r.GetString("doc_type")].Collection)
}

// bookTextLinks are the text links of each collection that the scope hook
// checks, as it checks a relation: the row a link names must be in the row's
// book. Every one is written by Go, or checked by a guard that refuses an id
// that names no row; the scope hook checks only the book of a row that exists.
var bookTextLinks = map[string][]textLink{
	"books_journal_entries": {
		{field: "document", target: byField("doc_type", entryDocumentCollections)},
	},
	stockMovesCollection: {
		{field: "document", target: sourceTarget},
		{field: "line", target: sourceLineTarget},
		{field: "return_of", target: fixedTarget(stockMovesCollection)},
	},
	inventoryAdjustmentsCollection: {
		{field: "document", target: sourceTarget},
	},
	documentSendsCollection: {
		{field: "document", target: sendTarget},
	},
	reconciliationLinesCollection: {
		{field: "line", target: fixedTarget("books_journal_lines")},
	},
	// An item's document is its entry's, copied by Go (copyDepositItem).
	depositItemsCollection: {
		{field: "document", target: byField("doc_type", entryDocumentCollections)},
	},
}

// addTextLinkBooks adds to books the book of each row that r's text links
// name, under the link's field. With changedOnly, a link whose id and target
// are as stored is not read. A link to no row reaches no book: whether the id
// must name a row is the other guards' check.
func addTextLinkBooks(app core.App, r *core.Record, changedOnly bool, books map[string]string, memo *bookMemo) error {
	for _, l := range bookTextLinks[r.Collection().Name] {
		id := r.GetString(l.field)
		if id == "" {
			continue
		}
		target := l.target(r)
		if target == "" {
			continue
		}
		if changedOnly && id == r.Original().GetString(l.field) && target == l.target(r.Original()) {
			continue
		}
		book, ok := memo.get(target, id)
		if !ok {
			var err error
			if book, err = textLinkBook(app, target, id); err != nil {
				return err
			}
			// "" is also no row, which a later write of the transaction may
			// create, so only a found book is kept.
			if book != "" {
				memo.put(target, id, book)
			}
		}
		if book == "" {
			continue
		}
		if _, seen := books[book]; !seen {
			books[book] = l.field
		}
	}
	return nil
}

// textLinkBook is the book of row id of target, or "" when there is no such
// row. The table name in the SQL text is the entry of bookScopedCollections
// that target equals, never target itself.
func textLinkBook(app core.App, target, id string) (string, error) {
	i := slices.Index(bookScopedCollections, target)
	if i < 0 {
		return "", fmt.Errorf("books: text link target %q is not a book-scoped collection", target)
	}
	var book string
	err := app.DB().NewQuery("SELECT book FROM " + bookScopedCollections[i] + " WHERE id = {:id}").
		Bind(dbx.Params{"id": id}).Row(&book)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return book, err
}
