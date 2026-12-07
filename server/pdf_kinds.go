package books

import (
	"context"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// documentKind is one kind of printed document, the {kind} in
// /api/books/pdf/{kind}[/{id}].
type documentKind struct {
	// Collection is the collection the document prints a record of; the route
	// checks that record's view rule. "" is a kind printed from no record,
	// served at /api/books/pdf/{kind} with no id.
	Collection string
	// Build makes the document. When Collection is "", record is the
	// books_settings row of the book the request names (pdfBookSettings).
	Build func(app core.App, record *core.Record) (pdfDocument, error)
	// BuildAs makes the document as the reader who asks, for a kind whose
	// content is a report run under the reader's rules (a statement). writePDF
	// calls it, when set, with the request's auth; the public estimate and
	// invoice routes never reach a kind that sets it.
	BuildAs func(ctx context.Context, app core.App, auth *core.Record, record *core.Record) (pdfDocument, error)
	// FileName names the download, without ".pdf"; the route sanitizes it.
	FileName func(doc pdfDocument) string
}

// documentKinds are the documents Books prints. A unit that prints a record
// (invoice, estimate, statement) adds its kind here.
var documentKinds = map[string]documentKind{
	"sample": {
		Build:    buildSampleDocument,
		FileName: func(pdfDocument) string { return "sample-invoice" },
	},
	"invoice": {
		Collection: "books_invoices",
		Build:      buildInvoiceDocument,
		FileName:   invoiceFileName,
	},
	"sales_receipt": {
		Collection: "books_sales_receipts",
		Build:      buildSalesReceiptDocument,
		FileName:   salesReceiptFileName,
	},
	"estimate": {
		Collection: "books_estimates",
		Build:      buildEstimateDocument,
		FileName:   estimateFileName,
	},
	"credit_memo": {
		Collection: "books_credit_memos",
		Build:      buildCreditMemoDocument,
		FileName:   creditMemoFileName,
	},
	"refund_receipt": {
		Collection: "books_refund_receipts",
		Build:      buildRefundReceiptDocument,
		FileName:   refundReceiptFileName,
	},
	docTypePurchaseOrder: {
		Collection: purchaseOrdersCollection,
		Build:      buildPurchaseOrderDocument,
		FileName:   purchaseOrderFileName,
	},
	"statement": {
		Collection: statementsCollection,
		BuildAs:    buildStatementDocument,
		FileName:   func(doc pdfDocument) string { return doc.FileStem },
	},
}
