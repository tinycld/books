package books

import (
	"database/sql"
	"errors"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/apis"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"
	validation "github.com/pocketbase/ozzo-validation/v4"
	"tinycld.org/core/forms"
)

// The lifecycles of a sales document kind (the client's DocumentLifecycle,
// lib/sales-document-kinds.ts). A posting document is a draft, then posted,
// then void; a quote is pending, accepted or rejected while the customer
// decides, and closed once an invoice is made from it. A quote never posts. An
// order (a purchase order) is open, then closed by an admin or when its bills
// receive every line; it never posts either.
const (
	lifecyclePosting = "posting"
	lifecycleQuote   = "quote"
	lifecycleOrder   = "order"
)

// The parties a document names: the header field that holds it and the field
// of each journal line that names it.
const (
	partyCustomer = "customer"
	partyVendor   = "vendor"
)

// salesDocKind is one kind of document of the shared layer: the sales
// documents (an invoice, a sales receipt, an estimate, a credit memo, a refund
// receipt) and the purchase documents (a bill, an expense). It holds the
// collections the kind writes, the forms host of its lines, its doc type, its
// lifecycle, its party, its refusal texts and the parts of its guards and
// posting that differ by kind. Every guard and the posting below take a kind;
// invoiceKind (invoices.go), salesReceiptKind (sales_receipts.go),
// estimateKind (estimates.go), creditMemoKind (credit_memos.go),
// refundReceiptKind (refund_receipts.go), billKind (bills.go), expenseKind
// (expenses.go), vendorCreditKind (vendor_credits.go) and purchaseOrderKind
// (purchase_orders.go) are the kinds.
type salesDocKind struct {
	// DocType is the doc type of the kind's sequence and of the entry it posts.
	DocType string
	// Lifecycle is lifecyclePosting, lifecycleQuote or lifecycleOrder: which
	// statuses a person edits, and whether the document posts.
	Lifecycle string
	// Collection, LinesCollection and TaxLinesCollection are the header, line
	// and posted tax line collections; ParentField is the field of a line and
	// of a tax line that names its document.
	Collection, LinesCollection, TaxLinesCollection, ParentField string
	// HostKey is the forms host whose line table built-ins say which cells
	// each kind of line needs (forms/hosts.ts).
	HostKey string
	// LineTables are the host's table built-ins whose row kinds a line may
	// take: a line's kind is looked up in each of them.
	LineTables []string
	// LineRowLabels names a line in a refusal by its kind ("Account line"),
	// numbered among the document's lines of that kind. nil numbers every line
	// across the document as "Line n" (the sales kinds' one table).
	LineRowLabels map[string]string
	// Party is the header field that names the document's party, partyCustomer
	// or partyVendor; the entry's lines name it in the field of the same name.
	// PartyCollection is the party's collection.
	Party, PartyCollection string
	// AddressField is the header's address snapshot of the party (an
	// invoice's bill_to, a bill's mailing_address); "" for a kind with no
	// address (an expense).
	AddressField string
	// CustomerRequired records the schema's rule that the party is required:
	// the invoice's `customer` and the bill's `vendor` relations are required
	// in their migrations, the sales receipt's and the expense's are not. No Go code reads it:
	// the shared guard checks a party only when one is chosen, and the schema
	// refuses an empty one. It mirrors the client kind's `customerRequired`
	// (lib/sales-document-kinds.ts).
	CustomerRequired bool
	// PartyCheckedOnPost leaves an inactive party to the Post check: a draft
	// write may name one (an expense), and checkPostParty refuses it when the
	// document posts. false refuses it on the write that chooses it too.
	PartyCheckedOnPost bool
	// HasTax is false for a kind with no sales tax: no tax-rate guard, no tax
	// in its totals and no tax snapshot when it posts.
	HasTax bool
	// TracksBalance is true for a kind with an open balance that payments pay
	// (an invoice, a bill; its balanceKind in document_balance.go): posting
	// writes balance (its total less what payments already apply), a void
	// writes 0, and only document_balance.go changes it in between.
	TracksBalance bool
	// Credit is true for a kind that posts the mirror of its document: a
	// credit memo, the mirror of an invoice, credits the total to
	// CreditAccount, debits the income accounts and each tax component's
	// liability account, and its tax snapshot holds the gross, taxable and tax
	// figures negated; a vendor credit, the mirror of a bill, debits the total
	// to DebitAccount and credits its expense accounts.
	Credit bool
	// Stock is how the kind's item lines move the stock of an Inventory item
	// (document_stock.go); "" is a kind that moves none.
	Stock stockRole
	// ReturnOfField is the field of a stockCustomerReturn kind's document that
	// names the sale it returns (a credit memo's invoice), a row of
	// ReturnOfCollection; "" is a kind with no such link.
	ReturnOfField, ReturnOfCollection string
	Msgs                              salesDocMessages
	// CheckHeader runs the kind's own header guards on a draft write; stored
	// is the row before an update, nil on a create.
	CheckHeader func(tx core.App, stored, r *core.Record) error
	// AfterCreate runs after a create's write, in its transaction, so a
	// failure rolls the create back (an invoice closes the estimate it is made
	// from); nil is no step.
	AfterCreate func(tx core.App, r *core.Record) error
	// CheckDelete runs inside a delete's transaction before the status check
	// (an estimate an invoice names is refused); nil is no check.
	CheckDelete func(tx core.App, stored *core.Record) error
	// CheckLine runs the kind's own rules of a line write of an editable
	// document, after its cells and product are checked; place names the line
	// (lineRowPlace). stored is the line before an update, nil on a create. A
	// purchase order refuses an inactive account and an edit that a bill's
	// lines forbid. nil is no check.
	CheckLine func(tx core.App, stored, r *core.Record, place linePlace) error
	// CheckLineDelete runs the kind's own rule of a line delete of an editable
	// document (a purchase order keeps a line a bill line names); nil is no
	// check.
	CheckLineDelete func(tx core.App, line *core.Record, place linePlace) error
	// AfterLines runs in the transaction of a line write, after Books restated
	// the document from its lines (restateSalesDoc): a purchase order refreshes
	// its open values and the quantity on purchase orders of its products. nil
	// is no step.
	AfterLines func(tx core.App, docID string) error
	// Withdraw runs when a posting document stops standing: its draft is
	// deleted, or it is voided (an invoice reopens its estimate). It does not
	// run when a correction's post replaces the document (Replace does); nil
	// is no step.
	Withdraw func(tx core.App, doc *core.Record) error
	// CheckVoid runs in a void's transaction before the void (an invoice that
	// a posted payment pays is refused); nil is no check. A correction's post
	// does not run it: its Replace step hands on what the original held.
	CheckVoid func(tx core.App, doc *core.Record) error
	// Replace runs when a correction's post sets its original void (an
	// invoice moves its estimate to the correction, a bill or an expense its
	// attachments); nil is no step.
	Replace func(tx core.App, original, correction *core.Record) error
	// BeforePost runs in the posting transaction before the lines are read;
	// nil is no step, and a quote has none.
	BeforePost func(tx core.App, doc *core.Record) error
	// DebitAccount is the account the posting debits for the total (a sales
	// kind's control account); CreditAccount the account it credits for the
	// total (a bill's Accounts payable, an expense's Paid from, a credit memo's
	// Accounts receivable). A posting kind sets exactly one of them; a quote,
	// which never posts, sets neither.
	DebitAccount  func(tx core.App, doc *core.Record) (string, error)
	CreditAccount func(tx core.App, doc *core.Record) (string, error)
	// LineAccounts are the entry's lines for the document's lines, on the side
	// opposite the total's; nil is incomeByAccount (the sales kinds' credits,
	// turned to debits on a Credit kind).
	LineAccounts func(tx core.App, lines []*core.Record, totals documentTotalsResult) ([]postingLine, error)
	// PostingLines replaces the whole posting of a document that does not post
	// its lines (a refund receipt that pays out a credit memo posts the total
	// against Accounts receivable): true answers every line of the entry, and
	// postSalesDoc writes no tax snapshot; false keeps salesDocPostingLines and
	// the tax snapshot. nil is false. Only refundReceiptKind sets it.
	PostingLines func(tx core.App, doc *core.Record, totals documentTotalsResult) ([]postingLine, bool, error)
	// AfterPost runs in the posting transaction after the entry is posted and
	// a correction's original is voided, before the cash-basis rows are
	// rebuilt (a payout rebuilds its credit memo's rows, which read the
	// payout's posted entry); original is nil for a first post. nil is no
	// step. Only refundReceiptKind sets it.
	AfterPost func(tx core.App, doc, original *core.Record) error
	// CardPayment answers the card mark of the entry the document posts
	// (isCardPayment; documentPost.CardPayment); nil is false. Only expenseKind
	// sets it.
	CardPayment func(tx core.App, doc *core.Record) (bool, error)
}

// salesDocKinds is every kind, filled by init: a package-level var that names
// the kind vars would make an initialization cycle with the kinds' hooks.
var salesDocKinds []salesDocKind

func init() {
	salesDocKinds = []salesDocKind{
		invoiceKind, salesReceiptKind, estimateKind, creditMemoKind,
		refundReceiptKind, billKind, expenseKind, vendorCreditKind, purchaseOrderKind,
	}
}

// salesDocKindOf is the kind whose header collection is collection. A new kind
// is added to salesDocKinds.
func salesDocKindOf(collection string) (salesDocKind, bool) {
	for _, kind := range salesDocKinds {
		if kind.Collection == collection {
			return kind, true
		}
	}
	return salesDocKind{}, false
}

// isEditableStatus reports whether a person may change a document in status
// and its lines: a posting document only while it is a draft, a quote until
// it is closed, an order while it is open. A kind of no known lifecycle edits
// nothing; registerSalesDocGuards refuses to bind one.
func (k salesDocKind) isEditableStatus(status string) bool {
	switch k.Lifecycle {
	case lifecyclePosting:
		return status == statusDraft
	case lifecycleQuote:
		return status != statusClosed
	case lifecycleOrder:
		return status == statusOpen
	}
	return false
}

// balanceKind is the balance kind of a kind that tracks a balance; a kind
// that tracks none gets the zero kind, whose marks no write ever sets.
func (k salesDocKind) balanceKind() balanceKind {
	kind, _ := balanceKindOf(k.Collection)
	return kind
}

// salesDocMessages are the refusal texts that name the kind ("invoice",
// "sales receipt", "estimate", "bill"). The texts every kind shares are
// constants. On a quote, NotDraft, DeleteNotDraft and LineNotDraft are the
// texts of a closed document; ZeroTotal, PostedFromForm and EditMissing are
// posting texts. PartyInactive refuses an inactive party; %s is its name.
type salesDocMessages struct {
	TotalNegative, TotalTooLarge, TooManyLines, ZeroTotal, PostedFromForm, NotDraft, DeleteNotDraft,
	LineStays, LineNotDraft, LineRestating, LineUnknownKind, EditMissing, CustomerOnDocs, PartyInactive string
	// RevisionConflict refuses a save or a post of a document that changed after
	// the caller loaded it (revision.go), with status 409.
	RevisionConflict string
	// TaxableNegative refuses, at Post, a document whose tax snapshot would
	// hold a taxable amount or a component tax below zero, which its tax lines
	// cannot store (checkTaxableNotNegative). "" is no check: only the refund
	// receipt sets it, whose tax lines hold the figures negated (−MAX..0).
	TaxableNegative string
	// SubtotalNegative refuses, at Post and after the TaxableNegative check, a
	// document with a component tax whose subtotal is below zero, which its tax
	// lines' gross amount (−MAX..0) cannot store. "" is no check: only the
	// refund receipt sets it.
	SubtotalNegative string
}

// The lines built-in of every sales document host, whose row kinds say which
// cells each kind of line needs.
const salesDocLinesKey = "lines"

// Refusal texts every document kind shares. A line's texts start with its
// label (lineRowLabel: "Line 3", "Account line 2"); a product's name is kept
// as typed (refuseNamed).
const (
	msgDocumentDay             = "Enter a date that exists, in the form YYYY-MM-DD."
	msgDocumentDayTooEarly     = "Enter a date in 1900 or later."
	msgDocumentTaxRateInactive = "The tax rate is inactive. Choose an active rate."
	msgLineAmountByBooks       = "Books computes a line's amount."
	msgLineProductInactive     = "%s: %s is inactive. Choose an active product or service."
	msgLineBundle              = "%s: a bundle is never stored on a line. Pick it again to add its items."
	msgLineTooLarge            = "%s: the amount is too large."
	msgLineNoAmountKind        = "%s: A %s line has no product or amount."
	msgLineCell                = "%s: %s."
	msgLineQuantity            = "%s: Enter a quantity more than 0."
	msgLineItemPercent         = "%s: An item line has no percent."
	msgLinePercentCells        = "%s: A percent line has no quantity or rate."
)

// documentDocTypes are the doc types of the documents that post: their entries
// come only from posting the document (entries.go).
var documentDocTypes = map[string]bool{
	docTypeInvoice: true, docTypeSalesReceipt: true, docTypeBill: true, docTypeExpense: true, docTypePayment: true,
	docTypeBillPayment: true, docTypeCreditMemo: true, docTypeVendorCredit: true, docTypeVendorRefund: true,
	docTypeRefundReceipt: true, docTypeWriteOff: true, docTypeDeposit: true, docTypeInventoryAdjustment: true,
}

// maxDocumentLines is the most lines one sales document holds; the client's
// bound is MAX_DOCUMENT_LINES (lib/document-lines.ts).
const maxDocumentLines = 250

// registerSalesDocGuards binds the kind's header and line guards inside
// serialized, so no other write can commit between a check and the write it
// allows. A line create, update or delete then restates the document (each
// line's amount and the three totals) in the same transaction; in a batch the
// document is restated one time, after the batch's last write
// (sales_document_deferral.go).
func registerSalesDocGuards(app core.App, kind salesDocKind) {
	switch kind.Lifecycle {
	case lifecyclePosting, lifecycleQuote, lifecycleOrder:
	default:
		// A programming error: no guard would know which statuses are editable.
		panic(fmt.Sprintf("books: %s has the unknown lifecycle %q", kind.Collection, kind.Lifecycle))
	}
	bindSerializedGuardThen(app, kind.Collection, func(tx core.App, stored, r *core.Record) error {
		return validateSalesDoc(tx, kind, stored, r)
	}, kind.AfterCreate)
	switch kind.Collection {
	case invoiceKind.Collection:
		bindReceivableInvoiceRefresh(app)
	case creditMemoKind.Collection:
		bindReceivableCreditMemoRefresh(app)
	case billKind.Collection:
		bindPayableBillRefresh(app)
	case vendorCreditKind.Collection:
		bindPayableVendorCreditRefresh(app)
	}
	bindSerializedGuard(app, kind.LinesCollection, func(tx core.App, stored, r *core.Record) error {
		return validateSalesDocLine(tx, kind, stored, r)
	})
	if kind.TaxLinesCollection != "" {
		bindTaxLineGuards(app, kind)
	}
	bindSalesDocDeferral(app, kind)
	// Bound after the line guard, so it runs inside the guard's transaction
	// (e.App is the transaction there) and after the write it wraps.
	restateAfter := func(e *core.RecordEvent) error {
		if err := e.Next(); err != nil {
			return err
		}
		docID := e.Record.GetString(kind.ParentField)
		if isRestating(e.App, kind, docID) || isRefreshing(e.App, kind, docID) {
			return nil
		}
		// The owner of the batch restates the document one time (sales_document_deferral.go).
		if isDeferring(e.App, kind, docID) {
			markDirty(e.App, kind, docID)
			return nil
		}
		_, err := restateSalesDoc(e.App, kind, docID)
		return err
	}
	app.OnRecordCreate(kind.LinesCollection).BindFunc(restateAfter)
	app.OnRecordUpdate(kind.LinesCollection).BindFunc(restateAfter)
	app.OnRecordDelete(kind.LinesCollection).BindFunc(func(e *core.RecordEvent) error {
		docID := e.Record.GetString(kind.ParentField)
		if isDeleting(e.App, kind, docID) {
			return e.Next()
		}
		return serializedThen(e,
			func(tx core.App) error { return checkSalesDocLineDelete(tx, kind, e.Record) },
			func(tx core.App) error {
				if isDeferring(tx, kind, docID) {
					markDirty(tx, kind, docID)
					return nil
				}
				_, err := restateSalesDoc(tx, kind, docID)
				return err
			})
	})
	// The cascade deletes the lines one by one; none of them is checked or
	// restates a document that is going away. The status is read from the
	// stored row inside serialized: a post (or a conversion) that commits after
	// the caller loaded the record must not let its delete cascade a posted
	// document (or a closed estimate). The mark is set only after that re-read
	// passes, so a refused delete never lets a line write skip its guard while
	// it runs. The kind's CheckDelete and Withdraw run in the same
	// transaction, before the row goes: Withdraw clears the links that name
	// it (an estimate's invoice), so PocketBase's unlink of the deleted row
	// never writes to a closed estimate or a posted invoice. The document's
	// sends (document_sends.go) go in the same transaction too: they name the
	// document by id, so no relation cascade reaches them.
	app.OnRecordDelete(kind.Collection).BindFunc(func(e *core.RecordEvent) error {
		done := func() {}
		defer func() { done() }()
		return serialized(e, func(tx core.App) error {
			stored, err := tx.FindRecordById(kind.Collection, e.Record.Id)
			if err != nil {
				return err
			}
			if kind.CheckDelete != nil {
				if err := kind.CheckDelete(tx, stored); err != nil {
					return err
				}
			}
			if !kind.isEditableStatus(stored.GetString("status")) {
				return refuse("%s", kind.Msgs.DeleteNotDraft)
			}
			if kind.Withdraw != nil {
				if err := kind.Withdraw(tx, stored); err != nil {
					return err
				}
			}
			if err := deleteDocumentSends(tx, kind.DocType, stored.Id); err != nil {
				return err
			}
			done = markDeleting(tx, kind, e.Record.Id)
			return nil
		})
	})
	// A request that updates a document a person can edit (a draft, a quote
	// that is not closed) states the revision it saw (revision.go). A posting
	// kind also stamps who posted or voided, on the transition only, as
	// entries do: the update rule refuses these fields in a person's body. A
	// quote has neither. An order's status changes only by a Books admin's
	// Close or Reopen, which stamps who closed it (checkOrderStatusRequest).
	app.OnRecordUpdateRequest(kind.Collection).BindFunc(func(e *core.RecordRequestEvent) error {
		from, to := e.Record.Original().GetString("status"), e.Record.GetString("status")
		if kind.Lifecycle == lifecycleOrder && from != to {
			if err := checkOrderStatusRequest(e, to); err != nil {
				return err
			}
		}
		done, err := checkRequestRevision(e, kind.isEditableStatus(from), kind.Msgs.RevisionConflict)
		if err != nil {
			return err
		}
		defer done()
		if kind.Lifecycle == lifecyclePosting && from != to {
			switch to {
			case statusPosted:
				stampActor(e.Record, "posted_by", e.Auth)
			case statusVoid:
				stampActor(e.Record, "voided_by", e.Auth)
			}
		}
		return e.Next()
	})
	if kind.Lifecycle == lifecycleOrder {
		bindPurchaseOrderHooks(app, kind)
	}
	// Bound after the delete guard, so the order of a deleted draft is computed
	// again inside the guard's transaction, after its lines are gone.
	if kind.Collection == billsCollection {
		bindBillOrderRefresh(app)
	}
}

// The marks of a document whose rows Books is writing itself: the restatement
// of its lines' amounts, the cascade of its delete, the void a correction's
// post makes. Each is per doc type and belongs to one transaction
// (txmarks.go), so a write of another request never reads it.
func docMark(kind salesDocKind, what string) string {
	return kind.DocType + "." + what
}

// markRestating marks docID's lines as written by restateSalesDoc, so the line
// guard lets their amounts change; the returned func clears the mark.
func markRestating(tx core.App, kind salesDocKind, docID string) func() {
	return setTxMark(tx, docMark(kind, "restating"), docID)
}

func isRestating(tx core.App, kind salesDocKind, docID string) bool {
	return hasTxMark(tx, docMark(kind, "restating"), docID)
}

func markDeleting(tx core.App, kind salesDocKind, docID string) func() {
	return setTxMark(tx, docMark(kind, "deleting"), docID)
}

// isDeleting is read by a line delete before it opens its own transaction: the
// cascade of a document's delete runs with that delete's transaction app and
// reads the mark; a person's line delete runs with the base app and reads none.
func isDeleting(tx core.App, kind salesDocKind, docID string) bool {
	return hasTxMark(tx, docMark(kind, "deleting"), docID)
}

// refuseNamedField is refuseField for a message that starts with a name people
// typed: the message and the field's message are put back as written, as
// refuseNamed does. The format must end with a period.
func refuseNamedField(field, format string, args ...any) error {
	msg := fmt.Sprintf(format, args...)
	err := apis.NewBadRequestError(msg, validation.Errors{
		field: validation.NewError("validation_books", msg),
	})
	err.Message = msg
	if item, ok := err.Data[field].(map[string]any); ok {
		item["message"] = msg
	}
	return err
}

// refuseDocumentDay refuses a document's day that parseDay refused, under its
// field: a year before 1900 has its own text, because "a date that exists"
// would be false for it.
func refuseDocumentDay(field string, err error) error {
	if isDayTooEarly(err) {
		return refuseField(field, msgDocumentDayTooEarly)
	}
	return refuseField(field, msgDocumentDay)
}

// validateSalesDoc guards a document write. A quote's create and update follow
// the quote lifecycle (createQuote, transitionQuote in estimates.go). A
// posting document's create is a draft: it stamps the id and the currency and
// runs the draft guards; its update follows the posting lifecycle
// (transitionSalesDoc). An order's create and update follow the order
// lifecycle (createOrder, transitionOrder in purchase_orders.go). An
// invoice's create also stamps its public token, and its update keeps the
// stored one (invoice_link.go). stored is the record before an update, nil on
// a create.
func validateSalesDoc(tx core.App, kind salesDocKind, stored, r *core.Record) error {
	switch kind.Lifecycle {
	case lifecycleQuote:
		if stored != nil {
			return transitionQuote(tx, kind, stored, r)
		}
		return createQuote(tx, kind, r)
	case lifecycleOrder:
		if stored != nil {
			return transitionOrder(tx, kind, stored, r, time.Now())
		}
		return createOrder(tx, kind, r)
	}
	if stored != nil {
		if kind.DocType == docTypeInvoice {
			keepInvoiceToken(stored, r)
		}
		return transitionSalesDoc(tx, kind, stored, r, time.Now())
	}
	ensureRecordID(r)
	switch r.GetString("status") {
	case statusPosted, statusVoid:
		return refuse("%s", kind.Msgs.PostedFromForm)
	}
	if err := checkNewSalesDoc(kind, r); err != nil {
		return err
	}
	if kind.DocType == docTypeInvoice {
		if err := stampInvoiceToken(r); err != nil {
			return err
		}
	}
	if err := stampCurrency(tx, r); err != nil {
		return err
	}
	startRevision(tx, kind, r)
	return checkDraftSalesDoc(tx, kind, nil, r)
}

// startRevision gives a new document revision 1, whatever its record carries,
// and records the create for its transaction, so the lines written with it are
// part of the create (revision.go). The create rule refuses the field in a
// person's body.
func startRevision(tx core.App, kind salesDocKind, r *core.Record) {
	r.Set("revision", 1)
	markCreated(tx, kind.Collection, r.Id)
}

// The header fields only Books writes, on the kinds that have them (an
// estimate has no entry and no post). The rules pin them for a person; the
// checks below hold for Go and a superuser too, as checkNewEntry and
// transitionEntry do for a journal entry.
//
// salesDocNewBooksFields must be empty on a new document. number and sequence
// are in the list only for a posting kind: a quote takes them from its
// sequence at create and replaces whatever the record carries.
//
// salesDocKeptBooksFields cannot change while a person edits the document.
// posted_by is not in it: a Go caller names the poster with the post, as for
// an entry. replaces is fixed at create: an invoice's estimate is checked
// against it only then (checkInvoiceEstimate). balance (an invoice's, a
// bill's or a credit memo's open amount) is written only by
// document_balance.go and the posting; an invoice's written_off only with its
// balance, by a write-off's post and void (write_off_posting.go); a credit
// memo's applied only with its balance, by an application's create and delete
// (credit_applications.go), and by a correction's post (replaceCreditMemo).
//
// quoteBooksFields are Books' own on a quote only: an estimate's invoice is
// written by the conversion, while a credit memo's invoice is the link a
// person chooses (checkCreditMemoInvoice holds it).
//
// orderBooksFields are Books' own on an order: the open amount and the close
// stamp are written by the order's Close and Reopen (transitionOrder) and by
// refreshPurchaseOrder. created_by is stamped from the create request
// (stampOrderCreator), so it is kept, not refused, on a new order.
var (
	salesDocNewBooksFields  = []string{"entry", "replaced_by", "posted_at", "posted_by", "voided_at", "voided_by", "balance", "written_off", "applied"}
	salesDocKeptBooksFields = []string{"number", "sequence", "currency", "entry", "replaces", "replaced_by", "posted_at", "voided_at", "voided_by", "balance", "written_off", "applied"}
	quoteBooksFields        = []string{"invoice"}
	orderBooksFields        = []string{"open_amount", "closed_reason", "closed_at", "closed_by"}
	orderKeptBooksFields    = []string{"created_by"}
)

// booksFieldsOf adds the kind's own Books fields to a shared list; kept adds
// those that are only kept (never refused on a new document).
func booksFieldsOf(kind salesDocKind, shared []string, kept bool) []string {
	switch kind.Lifecycle {
	case lifecycleQuote:
		return slices.Concat(shared, quoteBooksFields)
	case lifecycleOrder:
		if kept {
			return slices.Concat(shared, orderBooksFields, orderKeptBooksFields)
		}
		return slices.Concat(shared, orderBooksFields)
	}
	return shared
}

// checkNewSalesDoc refuses a new document that sets a field only Books
// writes. A quote and an order take their number and sequence from their
// sequence at create, over whatever the record carries; a posting document is
// numbered when it posts, so a new one carries none.
func checkNewSalesDoc(kind salesDocKind, r *core.Record) error {
	names := booksFieldsOf(kind, salesDocNewBooksFields, false)
	if kind.Lifecycle == lifecyclePosting {
		names = append([]string{"number", "sequence"}, names...)
	}
	var set []string
	for _, name := range names {
		field := r.Collection().Fields.GetByName(name)
		if field == nil {
			continue
		}
		// An empty number field reads "0". Only there is "0" empty: the text
		// field number can hold the text "0".
		empty := ""
		if field.Type() == core.FieldTypeNumber {
			empty = "0"
		}
		if v := r.GetString(name); v != "" && v != empty {
			set = append(set, name)
		}
	}
	return refuseServerFields(set)
}

func checkSalesDocBooksFieldsKept(kind salesDocKind, stored, r *core.Record) error {
	var changed []string
	for _, name := range booksFieldsOf(kind, salesDocKeptBooksFields, true) {
		if r.Collection().Fields.GetByName(name) == nil {
			continue
		}
		if stored.GetString(name) != r.GetString(name) {
			changed = append(changed, name)
		}
	}
	return refuseServerFields(changed)
}

// msgTaxLineByBooks refuses a write of a posted document's tax lines.
const msgTaxLineByBooks = "Books writes a document's tax lines when the document posts."

// markSnapshotting marks docID while writeTaxSnapshot writes its tax lines;
// the returned func clears the mark, which belongs to the posting transaction.
func markSnapshotting(tx core.App, kind salesDocKind, docID string) func() {
	return setTxMark(tx, docMark(kind, "snapshotting"), docID)
}

func isSnapshotting(tx core.App, kind salesDocKind, docID string) bool {
	return hasTxMark(tx, docMark(kind, "snapshotting"), docID)
}

// bindTaxLineGuards keeps the tax lines the posting snapshot: only the post
// creates them, nothing changes one, and one goes only with its document's
// delete. Their rules are null, so no person reaches these hooks; they hold
// for Go. e.App is the caller's app: the post's and the cascade's transaction.
func bindTaxLineGuards(app core.App, kind salesDocKind) {
	app.OnRecordCreate(kind.TaxLinesCollection).BindFunc(func(e *core.RecordEvent) error {
		if !isSnapshotting(e.App, kind, e.Record.GetString(kind.ParentField)) {
			return refuse(msgTaxLineByBooks)
		}
		return e.Next()
	})
	app.OnRecordUpdate(kind.TaxLinesCollection).BindFunc(func(e *core.RecordEvent) error {
		return refuse(msgTaxLineByBooks)
	})
	app.OnRecordDelete(kind.TaxLinesCollection).BindFunc(func(e *core.RecordEvent) error {
		if !isDeleting(e.App, kind, e.Record.GetString(kind.ParentField)) {
			return refuse(msgTaxLineByBooks)
		}
		return e.Next()
	})
}

// salesDocUnlinks are a document's links PocketBase clears on its own when the
// row they name is deleted (a user, a form), by collection. That unlink is the
// only change a posted or void document accepts besides its void.
// An order's created_by and closed_by are users too.
var salesDocUnlinks = map[string]string{
	"posted_by": "users", "voided_by": "users", "form": "forms", "created_by": "users", "closed_by": "users",
}

// voidSalesDocEditable are the only fields a void changes; a correction's post
// also sets replaced_by on the document it replaces, and the 0 balance (and a
// credit memo's 0 applied) of a kind that tracks one (voidReplacedSalesDoc).
var (
	voidSalesDocEditable    = map[string]bool{"status": true, "voided_by": true, "voided_at": true}
	replaceSalesDocEditable = map[string]bool{"status": true, "voided_by": true, "voided_at": true, "replaced_by": true, "balance": true, "applied": true}
	balanceOnly             = map[string]bool{"balance": true, "written_off": true, "applied": true}
)

// transitionSalesDoc is a document's lifecycle: a draft is edited or posted
// (postSalesDoc), a posted document is voided (voidSalesDoc) or replaced by its
// correction's post, and nothing else changes except PocketBase unlinking a
// deleted user or form, and Books writing the balance of a kind that tracks
// one (document_balance.go).
func transitionSalesDoc(tx core.App, kind salesDocKind, stored, r *core.Record, now time.Time) error {
	from, to := stored.GetString("status"), r.GetString("status")
	if kind.TracksBalance && from == to && isBalancing(tx, kind.balanceKind(), r.Id) &&
		len(changedFields(stored, r, balanceOnly)) == 0 {
		return nil
	}
	switch {
	case from == statusDraft && to == statusDraft:
		// Every draft write, a person's or Books' own save of the totals after
		// a line write, takes the transaction's one increase.
		if err := settleRevision(tx, stored, r, kind.Msgs.RevisionConflict); err != nil {
			return err
		}
		// Books' own save of the totals after a line write: restateSalesDoc
		// computed them from the stored lines and changed no other field.
		if isOwnWrite(tx, kind.Collection, stored.Id) {
			return nil
		}
		if err := checkSalesDocBooksFieldsKept(kind, stored, r); err != nil {
			return err
		}
		return checkDraftSalesDoc(tx, kind, stored, r)
	case from == statusDraft && to == statusPosted:
		if err := settleRevision(tx, stored, r, kind.Msgs.RevisionConflict); err != nil {
			return err
		}
		if err := checkSalesDocBooksFieldsKept(kind, stored, r); err != nil {
			return err
		}
		if err := checkDraftSalesDoc(tx, kind, stored, r); err != nil {
			return err
		}
		return postSalesDoc(tx, kind, r, now)
	case from == statusPosted && to == statusVoid && isReplacing(tx, kind, r.Id):
		if len(changedFields(stored, r, replaceSalesDocEditable)) > 0 {
			return refuse("%s", kind.Msgs.NotDraft)
		}
		return nil
	case from == statusPosted && to == statusVoid:
		if len(changedFields(stored, r, voidSalesDocEditable)) > 0 {
			return refuse("%s", kind.Msgs.NotDraft)
		}
		if kind.CheckVoid != nil {
			if err := kind.CheckVoid(tx, r); err != nil {
				return err
			}
		}
		return voidSalesDoc(tx, kind, r, now)
	case from == to:
		// An invoice correction moves the link of a posted or void credit memo
		// to itself (moveCreditMemoLinks); nothing else may change with it.
		if isMovingCreditMemoLink(tx, r.Id) && len(changedFields(stored, r, invoiceOnly)) == 0 {
			return nil
		}
		// A sales receipt or credit memo correction moves the source link of a
		// posted or void refund receipt to itself (refund_receipt_links.go).
		if isMovingRefundLink(tx, r.Id) && len(changedFields(stored, r, refundLinkFields)) == 0 {
			return nil
		}
		unlinks, err := onlySalesDocUnlinks(tx, stored, r)
		if err != nil || unlinks {
			return err
		}
		return refuse("%s", kind.Msgs.NotDraft)
	}
	return refuse(msgSalesDocCannotGo, salesDocName(kind, stored), from, to)
}

// onlySalesDocUnlinks reports whether every field r changes is one of
// salesDocUnlinks that PocketBase cleared because the row it named is gone. A
// link cleared while its row still exists is a change like any other.
// PocketBase deletes the row before it unlinks the references, inside the same
// transaction, so tx no longer finds it.
func onlySalesDocUnlinks(tx core.App, stored, r *core.Record) (bool, error) {
	for _, name := range changedFields(stored, r, nil) {
		collection, ok := salesDocUnlinks[name]
		if !ok || r.GetString(name) != "" {
			return false, nil
		}
		_, err := tx.FindRecordById(collection, stored.GetString(name))
		if err == nil {
			return false, nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return false, err
		}
	}
	return true, nil
}

// checkDraftSalesDoc runs the header guards of a draft (the kind's own, then
// the party, the tax rate of a kind with tax and the address of a kind with one),
// sets the sort key, and sets the totals from the stored lines and the header
// tax.
func checkDraftSalesDoc(tx core.App, kind salesDocKind, stored, r *core.Record) error {
	if err := kind.CheckHeader(tx, stored, r); err != nil {
		return err
	}
	if err := checkSalesDocParty(tx, kind, stored, r); err != nil {
		return err
	}
	if kind.HasTax {
		if err := checkSalesDocTaxRate(tx, stored, r); err != nil {
			return err
		}
	}
	if kind.AddressField != "" && !isAddress(r.Get(kind.AddressField)) {
		return refuseField(kind.AddressField, msgAddressShape)
	}
	r.Set("sort_key", salesDocSortKey(r))

	lines, err := salesDocLines(tx, kind, r.Id)
	if err != nil {
		return err
	}
	totals, err := salesDocTotals(tx, kind, r, lineInputs(lines))
	if err != nil {
		return err
	}
	if err := checkSalesDocTotals(kind, lines, totals); err != nil {
		return err
	}
	setSalesDocTotals(kind, r, totals)
	return settleLinesWithHeader(tx, kind, r.Id, lines, totals)
}

// settleLinesWithHeader writes the line amounts of a document that a deferred
// line write of this transaction left dirty (sales_document_deferral.go),
// while a header write computes the same totals. The owner then has nothing to
// restate: it would save the header a second time, and it restates no document
// this write closes (an estimate an invoice is made from). Line writes after
// this one mark the document dirty again.
func settleLinesWithHeader(tx core.App, kind salesDocKind, docID string, lines []*core.Record, totals documentTotalsResult) error {
	if !isDirty(tx, kind, docID) {
		return nil
	}
	clearDirty(tx, kind, docID)
	return restateLineAmounts(tx, kind, docID, lines, totals)
}

// checkSalesDocParty refuses an inactive party (customer or vendor) when the
// write chooses it; a draft keeps a party that became inactive after it was
// chosen, and a correction keeps its original's. An empty party passes: the
// invoice's and the bill's schemas require one, the sales receipt's does not.
// A party that does not exist is the schema's refusal. A kind whose party is
// checked on Post only (PartyCheckedOnPost) passes here.
func checkSalesDocParty(tx core.App, kind salesDocKind, stored, r *core.Record) error {
	id := r.GetString(kind.Party)
	if kind.PartyCheckedOnPost || id == "" || (stored != nil && stored.GetString(kind.Party) == id) {
		return nil
	}
	party, err := tx.FindRecordById(kind.PartyCollection, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("books: read the document's %s: %w", kind.Party, err)
	}
	if !party.GetBool("inactive") {
		return nil
	}
	keeps, err := keepsCorrectedParty(tx, kind, r, id)
	if err != nil || keeps {
		return err
	}
	return refuseNamedField(kind.Party, kind.Msgs.PartyInactive, party.GetString("display_name"))
}

// checkSalesDocTaxRate refuses an inactive rate or group when the write
// chooses it, as checkSalesDocParty does for the party.
func checkSalesDocTaxRate(tx core.App, stored, r *core.Record) error {
	id := r.GetString("tax_rate")
	if id == "" || (stored != nil && stored.GetString("tax_rate") == id) {
		return nil
	}
	rate, err := tx.FindRecordById("books_tax_rates", id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("books: read the document's tax rate: %w", err)
	}
	if rate.GetBool("inactive") {
		return refuseField("tax_rate", msgDocumentTaxRateInactive)
	}
	return nil
}

// salesDocSortKey orders documents by date, then number, then id: a draft has
// sequence 0, so it sorts before the numbered documents of its day.
func salesDocSortKey(r *core.Record) string {
	return fmt.Sprintf("%s %010d%s%s", r.GetString("date"), r.GetInt("sequence"), sortIDSep, r.Id)
}

// salesDocLines reads a document's stored lines in their order.
func salesDocLines(tx core.App, kind salesDocKind, docID string) ([]*core.Record, error) {
	return docLineRecords(tx, kind.LinesCollection, kind.ParentField, docID)
}

// docLineRecords is salesDocLines by collection and parent field, for a
// caller (the PDF builders) that names the lines collection itself.
func docLineRecords(tx core.App, linesCollection, parentField, docID string) ([]*core.Record, error) {
	lines, err := tx.FindRecordsByFilter(linesCollection, parentField+" = {:id}", "position,id", 0, 0,
		dbx.Params{"id": docID})
	if err != nil {
		return nil, fmt.Errorf("books: read the document's lines: %w", err)
	}
	return lines, nil
}

// lineInputs reads the lines as the totals math takes them. Amount is the
// stored amount, which the math reads only on an account line (typed there).
func lineInputs(lines []*core.Record) []documentLine {
	out := make([]documentLine, len(lines))
	for i, l := range lines {
		out[i] = documentLine{
			Kind:       l.GetString("kind"),
			Quantity:   l.GetFloat("quantity"),
			Rate:       int64(l.GetInt("rate")),
			PercentPpm: int64(l.GetInt("percent_ppm")),
			Taxable:    l.GetBool("taxable"),
			Amount:     int64(l.GetInt("amount")),
		}
	}
	return out
}

// lineRowLabel is how a refusal names line among the document's lines (in
// their order): "Line 3" for a sales kind, whose lines are numbered across the
// document; "Account line 2" for a kind with LineRowLabels, numbered among
// the lines of the same kind.
func lineRowLabel(kind salesDocKind, lines []*core.Record, line *core.Record) string {
	return lineRowPlace(kind, lines, line).String()
}

// linePlace is a line's label and its number under that label.
type linePlace struct {
	label string
	n     int
}

func (p linePlace) String() string {
	return fmt.Sprintf("%s %d", p.label, p.n)
}

// lineRowPlace is lineRowLabel's label and number apart. A kind with no label
// of its own (every kind of a sales document) names the line "Line" by its
// place among all the lines.
func lineRowPlace(kind salesDocKind, lines []*core.Record, line *core.Record) linePlace {
	label, ok := kind.LineRowLabels[line.GetString("kind")]
	if !ok {
		label = "Line"
	}
	n := 0
	for _, l := range lines {
		if ok && l.GetString("kind") != line.GetString("kind") {
			continue
		}
		n++
		if l.Id == line.Id {
			break
		}
	}
	return linePlace{label, n}
}

// deferredLinePlace is lineRowPlace for a line write in a batch, which reads
// no other line: the line is named by its position, as the client writes the
// positions with no gap. A kind with no LineRowLabels numbers its lines across
// the document ("Line 3"); a kind with LineRowLabels numbers each line kind in
// its own table from 0 (planTableWrites per table), so the position is also the
// line's number among the lines of its kind ("Account line 2"). Only a line
// kind that LineRowLabels does not name is counted over every stored line.
func deferredLinePlace(tx core.App, kind salesDocKind, docID string, r *core.Record) (linePlace, error) {
	if kind.LineRowLabels == nil {
		return linePlace{"Line", r.GetInt("position") + 1}, nil
	}
	if label, ok := kind.LineRowLabels[r.GetString("kind")]; ok {
		return linePlace{label, r.GetInt("position") + 1}, nil
	}
	others, err := salesDocLines(tx, kind, docID)
	if err != nil {
		return linePlace{}, err
	}
	return lineRowPlace(kind, withLine(others, r), r), nil
}

// ownLineAmount is the amount of a line that depends on no other line: an
// item's quantity times its rate, or an account line's typed amount. A percent
// or subtotal line's amount comes from the lines before it, so the restatement
// writes it; until then it is 0.
func ownLineAmount(r *core.Record) int64 {
	if r.GetString("kind") == lineKindAccount {
		return int64(r.GetInt("amount"))
	}
	totals := documentTotals(lineInputs([]*core.Record{r}), nil, nil)
	if r.GetString("kind") != lineKindItem || !totals.HasAmount[0] {
		return 0
	}
	return totals.Amounts[0]
}

// salesDocTotals runs documentTotals over lines with the document's header
// tax: a rate is its own one component, a group its components in the group's
// order. A kind with no tax has none.
func salesDocTotals(tx core.App, kind salesDocKind, doc *core.Record, lines []documentLine) (documentTotalsResult, error) {
	if !kind.HasTax {
		return documentTotals(lines, nil, nil), nil
	}
	ppms, ids, err := taxComponents(tx, doc.GetString("tax_rate"))
	if err != nil {
		return documentTotalsResult{}, err
	}
	return documentTotals(lines, ppms, ids), nil
}

func taxComponents(tx core.App, taxRateID string) ([]int64, []string, error) {
	if taxRateID == "" {
		return nil, nil, nil
	}
	rate, err := tx.FindRecordById("books_tax_rates", taxRateID)
	if errors.Is(err, sql.ErrNoRows) {
		// The schema refuses the write; until then the document has no tax.
		return nil, nil, nil
	}
	if err != nil {
		return nil, nil, fmt.Errorf("books: read the document's tax rate: %w", err)
	}
	if rate.GetString("type") != "group" {
		return []int64{int64(rate.GetInt("rate_ppm"))}, []string{rate.Id}, nil
	}
	ids := rate.GetStringSlice("components")
	components, err := tx.FindRecordsByIds("books_tax_rates", ids)
	if err != nil {
		return nil, nil, fmt.Errorf("books: read the tax group's rates: %w", err)
	}
	ppmOf := make(map[string]int64, len(components))
	for _, c := range components {
		ppmOf[c.Id] = int64(c.GetInt("rate_ppm"))
	}
	var ppms []int64
	var found []string
	for _, id := range ids {
		if ppm, ok := ppmOf[id]; ok {
			ppms = append(ppms, ppm)
			found = append(found, id)
		}
	}
	return ppms, found, nil
}

// checkSalesDocTotals refuses a percent line with no target, a line amount
// past maxAmount and a total below zero or past maxStoredAmount. totals are
// those of lines, in the same order; a line is named by lineRowLabel.
func checkSalesDocTotals(kind salesDocKind, lines []*core.Record, totals documentTotalsResult) error {
	if len(totals.PercentTargetErrors) > 0 {
		line := lines[totals.PercentTargetErrors[0]]
		return refuse("%s: %s", lineRowLabel(kind, lines, line), msgPercentTarget)
	}
	for i, amount := range totals.Amounts {
		if totals.HasAmount[i] && (amount > maxAmount || amount < -maxAmount) {
			return refuse(msgLineTooLarge, lineRowLabel(kind, lines, lines[i]))
		}
	}
	if totals.TooLarge || totals.Total > maxStoredAmount || totals.Subtotal > maxStoredAmount {
		return refuse("%s", kind.Msgs.TotalTooLarge)
	}
	if totals.Total < 0 {
		return refuse("%s", kind.Msgs.TotalNegative)
	}
	return nil
}

// setSalesDocTotals writes the totals; a kind with no tax has no tax_total.
func setSalesDocTotals(kind salesDocKind, r *core.Record, totals documentTotalsResult) {
	r.Set("subtotal", totals.Subtotal)
	if kind.HasTax {
		r.Set("tax_total", totals.TaxTotal)
	}
	r.Set("total", totals.Total)
}

// validateSalesDocLine checks one line write of an editable document (a draft,
// a quote that is not closed): the line stays on its document, the document
// holds at most maxDocumentLines lines, the line's kind has its own cells and
// no others, a product the write chooses is active and not a bundle, and the
// document's lines with this write still have a target for every percent line
// and totals Books can store. It sets the line's amount: Books computes it, so
// a write that sends one is refused, except on an account line, which keeps
// the amount typed. In a batch (the document is deferring,
// sales_document_deferral.go) it does not read the document's other lines: it
// checks the line's own cells, product and amount, and the document's owner
// checks the percent targets and the totals of the lines the batch leaves.
// While restateSalesDoc writes the document's lines, an update that changes
// only the amount passes and any other update is refused. stored is the record
// before an update, nil on a create.
func validateSalesDocLine(tx core.App, kind salesDocKind, stored, r *core.Record) error {
	docID := r.GetString(kind.ParentField)
	if stored != nil && stored.GetString(kind.ParentField) != docID {
		return refuseField(kind.ParentField, "%s", kind.Msgs.LineStays)
	}
	if stored != nil && isRestating(tx, kind, docID) {
		if !onlyAmountChanged(stored, r) {
			return refuse("%s", kind.Msgs.LineRestating)
		}
		return nil
	}
	// refreshPurchaseOrder writes an order line's open values, on an open or a
	// closed order (purchase_order_receipts.go).
	if stored != nil && isRefreshing(tx, kind, docID) {
		return checkRefreshedLine(stored, r)
	}
	typedAmount := r.GetString("kind") == lineKindAccount
	if !typedAmount && stored == nil && r.GetInt("amount") != 0 {
		return refuse(msgLineAmountByBooks)
	}
	if !typedAmount && stored != nil && stored.GetInt("amount") != r.GetInt("amount") {
		return refuse(msgLineAmountByBooks)
	}
	doc, err := tx.FindRecordById(kind.Collection, docID)
	if errors.Is(err, sql.ErrNoRows) {
		// The schema refuses a line whose document does not exist.
		return nil
	}
	if err != nil {
		return fmt.Errorf("books: read the line's document: %w", err)
	}
	if !kind.isEditableStatus(doc.GetString("status")) {
		return refuse("%s", kind.Msgs.LineNotDraft)
	}
	if stored == nil {
		ensureRecordID(r)
		n, err := tx.CountRecords(kind.LinesCollection, dbx.HashExp{kind.ParentField: docID})
		if err != nil {
			return fmt.Errorf("books: count the document's lines: %w", err)
		}
		if n >= maxDocumentLines {
			return refuse("%s", kind.Msgs.TooManyLines)
		}
	}

	// In a batch the owner checks the document one time, after the last write
	// (sales_document_deferral.go): this write checks its own line only and
	// reads no other line (deferredLinePlace).
	if isDeferring(tx, kind, docID) {
		place, err := deferredLinePlace(tx, kind, docID, r)
		if err != nil {
			return err
		}
		if err := checkLineCells(tx, kind, r, place, findAccount(tx)); err != nil {
			return err
		}
		if err := checkLineProduct(tx, stored, r, place.String()); err != nil {
			return err
		}
		if kind.CheckLine != nil {
			if err := kind.CheckLine(tx, stored, r, place); err != nil {
				return err
			}
		}
		// The schema's max would refuse the amount first, with its own text.
		amount := ownLineAmount(r)
		if amount > maxAmount || amount < -maxAmount {
			return refuse(msgLineTooLarge, place.String())
		}
		r.Set("amount", amount)
		return nil
	}

	others, err := salesDocLines(tx, kind, docID)
	if err != nil {
		return err
	}
	lines := withLine(others, r)
	index := slices.IndexFunc(lines, func(l *core.Record) bool { return l.Id == r.Id })
	place := lineRowPlace(kind, lines, r)
	if err := checkLineCells(tx, kind, r, place, findAccount(tx)); err != nil {
		return err
	}
	if err := checkLineProduct(tx, stored, r, place.String()); err != nil {
		return err
	}
	if kind.CheckLine != nil {
		if err := kind.CheckLine(tx, stored, r, place); err != nil {
			return err
		}
	}
	totals, err := salesDocTotals(tx, kind, doc, lineInputs(lines))
	if err != nil {
		return err
	}
	if err := checkSalesDocTotals(kind, lines, totals); err != nil {
		return err
	}
	r.Set("amount", totals.Amounts[index])
	return nil
}

// onlyAmountChanged reports whether r differs from stored in amount and the
// autodate fields alone, the write restateSalesDoc makes.
func onlyAmountChanged(stored, r *core.Record) bool {
	for _, field := range r.Collection().Fields {
		name := field.GetName()
		if name == "amount" || field.Type() == core.FieldTypeAutodate {
			continue
		}
		if !reflect.DeepEqual(stored.Get(name), r.Get(name)) {
			return false
		}
	}
	return true
}

// withLine is the document's lines with r written: r in place of its stored
// row, or added, in position order (id breaks a tie, as salesDocLines sorts).
func withLine(stored []*core.Record, r *core.Record) []*core.Record {
	lines := make([]*core.Record, 0, len(stored)+1)
	for _, l := range stored {
		if l.Id != r.Id {
			lines = append(lines, l)
		}
	}
	lines = append(lines, r)
	slices.SortStableFunc(lines, compareLines)
	return lines
}

func compareLines(a, b *core.Record) int {
	if d := a.GetInt("position") - b.GetInt("position"); d != 0 {
		return d
	}
	return strings.Compare(a.Id, b.Id)
}

// checkLineCells holds line r, named by place among the document's lines, to
// its kind. A kind that no table of the document kind holds is refused.
// The cells each kind requires (an item's and a percent line's product, a
// description line's description, an account line's account) are core's
// check of the document kind's forms host's row kinds, the same rule the form
// runs; a host that is not bound refuses every line rather than let one
// through unchecked. The rest are Books rules core does not make: an item's
// quantity is more than 0 (PocketBase skips the schema's min for a 0 or
// missing number) and it has no percent; a percent line has no quantity or
// rate; a description or subtotal line has no product, rate or percent; a
// purchase document's product line has no account; an account line has no
// product, quantity or rate, and checkPurchaseAccountLine checks its account
// (purchase_lines.go), read through readAccount. A 0% percent line is
// stored: refusing it is the client's rule.
func checkLineCells(tx core.App, kind salesDocKind, r *core.Record, place linePlace, readAccount accountReader) error {
	label, n := place.String(), place.n
	table, err := lineTable(tx, kind, r.GetString("kind"))
	if err != nil {
		return err
	}
	if table == nil {
		// A kind no table holds has no label of its own: n counts every line.
		return refuse(kind.Msgs.LineUnknownKind, n)
	}
	if msg := table.RowError(storedLineCells(r)); msg != "" {
		return refuse(msgLineCell, label, msg)
	}
	lineKind := r.GetString("kind")
	switch lineKind {
	case lineKindItem, lineKindPercent:
		// Only a purchase document's lines have an account cell; a sales line reads "".
		if lineKind == lineKindItem && r.GetString("account") != "" {
			return refuse(msgPurchaseProductLineAccount, label)
		}
		if lineKind == lineKindItem && r.GetFloat("quantity") <= 0 {
			return refuse(msgLineQuantity, label)
		}
		if lineKind == lineKindItem && r.GetInt("percent_ppm") != 0 {
			return refuse(msgLineItemPercent, label)
		}
		if lineKind == lineKindPercent && (r.GetFloat("quantity") != 0 || r.GetInt("rate") != 0) {
			return refuse(msgLinePercentCells, label)
		}
	case lineKindDescription, lineKindSubtotal:
		if r.GetString("product") != "" || r.GetInt("rate") != 0 || r.GetInt("percent_ppm") != 0 {
			return refuse(msgLineNoAmountKind, label, lineKind)
		}
	case lineKindAccount:
		if r.GetString("product") != "" || r.GetFloat("quantity") != 0 || r.GetInt("rate") != 0 {
			return refuse(msgPurchaseAccountLineCells, label)
		}
		return checkPurchaseAccountLine(readAccount, r, n)
	}
	return nil
}

// lineTable is the table built-in of the document kind's forms host, among
// its LineTables, whose row kinds hold lineKind; nil when none does.
func lineTable(tx core.App, kind salesDocKind, lineKind string) (*forms.Builtin, error) {
	host := forms.HostFor(tx, kind.HostKey)
	if host == nil {
		return nil, fmt.Errorf("books: the %s forms host is not bound", kind.HostKey)
	}
	for _, key := range kind.LineTables {
		table := host.Builtin(key)
		if table == nil {
			return nil, fmt.Errorf("books: the %s host has no %s built-in", kind.HostKey, key)
		}
		if slices.ContainsFunc(table.RowKinds, func(k forms.RowKind) bool { return k.Key == lineKind }) {
			return table, nil
		}
	}
	return nil, nil
}

// storedLineCells is a stored line's cells keyed as the form keys them, for
// core's row check: a stored line holds its percent in ppm. `amount` is a cell
// the bill's account row kind requires (its typed amount); a number is never
// blank, so a 0 amount is checkPurchaseAccountLine's refusal, not core's.
func storedLineCells(r *core.Record) map[string]any {
	row := map[string]any{"percent": r.Get("percent_ppm")}
	for _, key := range []string{"kind", "product", "account", "description", "quantity", "rate", "amount", "taxable"} {
		row[key] = r.Get(key)
	}
	return row
}

// checkLineProduct refuses a bundle (the form adds a bundle's items, never the
// bundle) and an inactive product when the write chooses it; a line keeps a
// product that became inactive after it was chosen. A product that does not
// exist is the schema's refusal. label names the line (lineRowLabel).
func checkLineProduct(tx core.App, stored, r *core.Record, label string) error {
	id := r.GetString("product")
	if id == "" || (stored != nil && stored.GetString("product") == id) {
		return nil
	}
	product, err := tx.FindRecordById("books_products", id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("books: read the line's product: %w", err)
	}
	if product.GetString("type") == "bundle" {
		return refuse(msgLineBundle, label)
	}
	if product.GetBool("inactive") {
		return refuseNamed(msgLineProductInactive, label, product.GetString("name"))
	}
	return nil
}

// checkSalesDocLineDelete allows a line of an editable document (a draft, a
// quote that is not closed) to go when the lines left still have a target for
// every percent line and totals Books can store.
func checkSalesDocLineDelete(tx core.App, kind salesDocKind, line *core.Record) error {
	doc, err := tx.FindRecordById(kind.Collection, line.GetString(kind.ParentField))
	if err != nil {
		return fmt.Errorf("books: read the line's document: %w", err)
	}
	if !kind.isEditableStatus(doc.GetString("status")) {
		return refuse("%s", kind.Msgs.LineNotDraft)
	}
	// The owner checks the lines the batch leaves (sales_document_deferral.go);
	// the line is named by its position, as a deferred write is.
	if isDeferring(tx, kind, doc.Id) {
		if kind.CheckLineDelete == nil {
			return nil
		}
		place, err := deferredLinePlace(tx, kind, doc.Id, line)
		if err != nil {
			return err
		}
		return kind.CheckLineDelete(tx, line, place)
	}
	stored, err := salesDocLines(tx, kind, doc.Id)
	if err != nil {
		return err
	}
	if kind.CheckLineDelete != nil {
		if err := kind.CheckLineDelete(tx, line, lineRowPlace(kind, stored, line)); err != nil {
			return err
		}
	}
	left := slices.DeleteFunc(stored, func(l *core.Record) bool { return l.Id == line.Id })
	totals, err := salesDocTotals(tx, kind, doc, lineInputs(left))
	if err != nil {
		return err
	}
	return checkSalesDocTotals(kind, left, totals)
}

// restateSalesDoc recomputes every line amount and the document's totals from
// its stored lines and header tax, and saves each line whose amount changed
// and the document. An account line's amount is the typed one, so it never
// changes here. The line guard lets the amounts through while the document is
// marked restating; the header guard lets Books' own save through. The kind's
// AfterLines then runs in the same transaction.
func restateSalesDoc(tx core.App, kind salesDocKind, docID string) (documentTotalsResult, error) {
	doc, err := tx.FindRecordById(kind.Collection, docID)
	if err != nil {
		return documentTotalsResult{}, fmt.Errorf("books: read the document to restate: %w", err)
	}
	lines, err := salesDocLines(tx, kind, docID)
	if err != nil {
		return documentTotalsResult{}, err
	}
	totals, err := salesDocTotals(tx, kind, doc, lineInputs(lines))
	if err != nil {
		return documentTotalsResult{}, err
	}
	if err := checkSalesDocTotals(kind, lines, totals); err != nil {
		return documentTotalsResult{}, err
	}
	if err := restateLineAmounts(tx, kind, docID, lines, totals); err != nil {
		return documentTotalsResult{}, err
	}
	setSalesDocTotals(kind, doc, totals)
	if err := saveOwnTotals(tx, kind, doc); err != nil {
		return documentTotalsResult{}, err
	}
	if kind.AfterLines != nil {
		if err := kind.AfterLines(tx, docID); err != nil {
			return documentTotalsResult{}, err
		}
	}
	return totals, nil
}

// saveOwnTotals saves the document's restated totals. The header guard would
// read the lines again to set these same totals, so it lets Books' own save
// through (ownWrite).
func saveOwnTotals(tx core.App, kind salesDocKind, doc *core.Record) error {
	defer ownWrite(tx, kind.Collection, doc.Id)()
	return tx.Save(doc)
}
