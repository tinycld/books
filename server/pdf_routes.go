package books

import (
	"crypto/subtle"
	"database/sql"
	"errors"
	"net/http"
	"strconv"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"

	"tinycld.org/core/branding"
	"tinycld.org/core/docfonts"
	"tinycld.org/core/pdfrender"
	"tinycld.org/core/reports"
)

// bindPDFRoutes serves printed documents. A PDF is a file, not a data
// endpoint: the records it prints reach clients only through their live
// queries. The /api/books/pdf routes are session only: they are not in the
// OAuth registration, so core's grant middleware default-denies them to every
// token. The public estimate and invoice routes take no session: the
// document's link token in its path is the credential (servePublicEstimatePDF,
// servePublicInvoicePDF), and the same token opens the logo of the document's
// book for its customer page.
func bindPDFRoutes(e *core.ServeEvent) {
	e.Router.GET("/api/books/public/estimates/{token}/pdf", servePublicEstimatePDF)
	e.Router.GET("/api/books/public/invoices/{token}/pdf", servePublicInvoicePDF)
	e.Router.GET("/api/books/public/estimates/{token}/logo", servePublicEstimateLogo)
	e.Router.GET("/api/books/public/invoices/{token}/logo", servePublicInvoiceLogo)
	e.Router.GET("/api/books/pdf/{kind}", func(re *core.RequestEvent) error {
		return servePDF(re, re.Request.PathValue("kind"), "")
	})
	e.Router.GET("/api/books/pdf/{kind}/{id}", func(re *core.RequestEvent) error {
		return servePDF(re, re.Request.PathValue("kind"), re.Request.PathValue("id"))
	})
}

const (
	msgPDFNoAccess = "You do not have access to Books."
	// A PDF of several documents prints one book's brand.
	msgDocumentsOfTwoBooks = "These documents belong to different books."
)

func servePDF(re *core.RequestEvent, slug, id string) error {
	if re.Auth == nil {
		return re.UnauthorizedError("Sign in to download this document.", nil)
	}
	// A token minted before the account was disabled still authenticates, and a
	// raw route has no collection rule to refuse it (boards requireEnabledAuth).
	if re.Auth.GetBool("disabled") {
		return re.ForbiddenError("Your account is disabled.", nil)
	}
	// A kind printed from no record (the sample) needs only one readable
	// book; a record's own book is checked once it is loaded.
	level, err := highestLevelFor(re.App, re.Auth)
	if err != nil {
		return err
	}
	if !level.CanRead() {
		return re.ForbiddenError(msgPDFNoAccess, nil)
	}
	kind, ok := documentKinds[slug]
	if !ok || (kind.Collection == "") != (id == "") {
		return re.NotFoundError("Document not found.", nil)
	}
	info, err := re.RequestInfo()
	if err != nil {
		return err
	}
	var record *core.Record
	if kind.Collection == "" {
		record, err = pdfBookSettings(re)
		if err != nil {
			return err
		}
	} else {
		record, err = reports.FindViewableRecord(re.App, info, kind.Collection, id)
		if errors.Is(err, sql.ErrNoRows) {
			return re.NotFoundError("Document not found.", nil)
		}
		if err != nil {
			return err
		}
		level, err := levelInBook(re.App, re.Auth, record.GetString("book"))
		if err != nil {
			return err
		}
		if !level.CanRead() {
			return re.ForbiddenError(msgPDFNoAccess, nil)
		}
	}
	return writePDF(re, kind, record)
}

// pdfBookSettings is the settings row of the book a kind printed from no
// record (the sample) prints with: ?book=, else the caller's only readable
// book. The caller must be able to read it.
func pdfBookSettings(re *core.RequestEvent) (*core.Record, error) {
	book, err := routeBook(re)
	if err != nil {
		return nil, err
	}
	level, err := levelInBook(re.App, re.Auth, book)
	if err != nil {
		return nil, err
	}
	if !level.CanRead() {
		return nil, re.ForbiddenError(msgPDFNoAccess, nil)
	}
	return settingsRecord(re.App, book)
}

// publicEstimateOf is the estimate whose customer link token is in the path,
// with no sign-in: the token is the credential. A token of the wrong shape, or
// one no estimate has, answers 404, as the session route does for a record it
// cannot show. The indexed lookup finds the row; the constant-time compare
// then decides.
func publicEstimateOf(re *core.RequestEvent) (*core.Record, error) {
	token := re.Request.PathValue("token")
	if !publicTokenPattern.MatchString(token) {
		return nil, re.NotFoundError("Document not found.", nil)
	}
	record, err := re.App.FindFirstRecordByFilter("books_estimates", "public_token = {:token}",
		dbx.Params{"token": token})
	if errors.Is(err, sql.ErrNoRows) {
		return nil, re.NotFoundError("Document not found.", nil)
	}
	if err != nil {
		return nil, err
	}
	if subtle.ConstantTimeCompare([]byte(record.GetString("public_token")), []byte(token)) != 1 {
		return nil, re.NotFoundError("Document not found.", nil)
	}
	return record, nil
}

// publicInvoiceOf is publicEstimateOf for an invoice's customer link. Only a
// posted invoice opens: a draft has no customer page, and a void one shows no
// amounts and no PDF (email-share spec §3.5), so both answer 404 as a token no
// invoice has does.
func publicInvoiceOf(re *core.RequestEvent) (*core.Record, error) {
	token := re.Request.PathValue("token")
	if !publicTokenPattern.MatchString(token) {
		return nil, re.NotFoundError("Document not found.", nil)
	}
	record, err := re.App.FindFirstRecordByFilter("books_invoices", "public_token = {:token}",
		dbx.Params{"token": token})
	if errors.Is(err, sql.ErrNoRows) {
		return nil, re.NotFoundError("Document not found.", nil)
	}
	if err != nil {
		return nil, err
	}
	if subtle.ConstantTimeCompare([]byte(record.GetString("public_token")), []byte(token)) != 1 {
		return nil, re.NotFoundError("Document not found.", nil)
	}
	if record.GetString("status") != statusPosted {
		return nil, re.NotFoundError("Document not found.", nil)
	}
	return record, nil
}

// servePublicEstimatePDF serves an estimate's PDF to the holder of its
// customer link.
func servePublicEstimatePDF(re *core.RequestEvent) error {
	record, err := publicEstimateOf(re)
	if err != nil {
		return err
	}
	return writePDF(re, documentKinds["estimate"], record)
}

// servePublicInvoicePDF serves a posted invoice's PDF to the holder of its
// customer link.
func servePublicInvoicePDF(re *core.RequestEvent) error {
	record, err := publicInvoiceOf(re)
	if err != nil {
		return err
	}
	return writePDF(re, documentKinds["invoice"], record)
}

// servePublicEstimateLogo serves the logo of the estimate's book to the holder
// of its customer link. Every estimate with a token has a customer page (the
// books_estimate_public view has no filter), so publicEstimateOf finds the
// same estimates the page shows.
func servePublicEstimateLogo(re *core.RequestEvent) error {
	record, err := publicEstimateOf(re)
	if err != nil {
		return err
	}
	return writeBookLogo(re, record.GetString(bookField))
}

// servePublicInvoiceLogo is servePublicEstimateLogo for an invoice. A void or
// replaced invoice still has its customer page, so the logo route finds the
// invoice through the page's own view, not publicInvoiceOf (posted only, the
// PDF's rule).
func servePublicInvoiceLogo(re *core.RequestEvent) error {
	record, err := publicInvoicePageOf(re)
	if err != nil {
		return err
	}
	return writeBookLogo(re, record.GetString(bookField))
}

// publicInvoicePageOf is the invoice of a customer link whose page shows: a
// row of the books_invoice_public view (posted or void). The view has no book
// column, so the invoice is read by the row's id, which is the invoice's.
func publicInvoicePageOf(re *core.RequestEvent) (*core.Record, error) {
	token := re.Request.PathValue("token")
	if !publicTokenPattern.MatchString(token) {
		return nil, re.NotFoundError("Document not found.", nil)
	}
	row, err := re.App.FindFirstRecordByFilter(invoicePublicCollection, "token = {:token}",
		dbx.Params{"token": token})
	if errors.Is(err, sql.ErrNoRows) {
		return nil, re.NotFoundError("Document not found.", nil)
	}
	if err != nil {
		return nil, err
	}
	if subtle.ConstantTimeCompare([]byte(row.GetString("token")), []byte(token)) != 1 {
		return nil, re.NotFoundError("Document not found.", nil)
	}
	return re.App.FindRecordById("books_invoices", row.Id)
}

// writeBookLogo sends the book's own logo, or 404 when the book has none. The
// customer page then draws the organization logo with its crop, which the
// page reads itself; the PDF rule (bookBrand, with the org fallback) is not
// this route's. The logo may change, so a browser keeps it only for a while,
// and only for the one customer who holds the link.
func writeBookLogo(re *core.RequestEvent, bookID string) error {
	settings, err := settingsRecord(re.App, bookID)
	if err != nil {
		return err
	}
	logo, mime := branding.ReadLogo(re.App, settings, "logo")
	if logo == nil {
		return re.NotFoundError("No logo.", nil)
	}
	re.Response.Header().Set("Cache-Control", "private, max-age=300")
	return re.Blob(http.StatusOK, mime, logo)
}

// statementAmountDueHeader carries a statement's amount due now, in cents: the
// statement screen compares it with the stored amount due (statements spec
// §3.8).
const statementAmountDueHeader = "X-Books-Statement-Amount-Due"

// writePDF renders kind's document of record (the book's settings row for a
// kind printed from no record) and sends it as a download. A kind with BuildAs
// is built as the signed-in reader; the public estimate and invoice routes
// have no reader and never reach such a kind.
func writePDF(re *core.RequestEvent, kind documentKind, record *core.Record) error {
	var doc pdfDocument
	var err error
	switch {
	case kind.BuildAs == nil:
		doc, err = kind.Build(re.App, record)
	case re.Auth == nil:
		return re.UnauthorizedError("Sign in to download this document.", nil)
	default:
		doc, err = kind.BuildAs(re.Request.Context(), re.App, re.Auth, record)
	}
	if err != nil {
		return re.InternalServerError("Could not create the PDF.", err)
	}
	// The sample's record is its book's settings row, which has a book too.
	pdf, err := renderDocumentsPDF(re, []pdfDocument{doc}, record.GetString(bookField))
	if err != nil {
		return re.InternalServerError("Could not create the PDF.", err)
	}
	headers := re.Response.Header()
	if doc.Statement != nil {
		headers.Set(statementAmountDueHeader, strconv.FormatInt(doc.BigAmount.Cents, 10))
		headers.Add("Access-Control-Expose-Headers", statementAmountDueHeader)
	}
	return sendPDF(re, kind.FileName(doc), pdf)
}

// renderDocumentsPDF renders docs, all of one book, to one PDF with that
// book's brand (bookBrand) and the server's document fonts.
func renderDocumentsPDF(re *core.RequestEvent, docs []pdfDocument, bookID string) ([]byte, error) {
	brand, err := bookBrand(re.App, bookID)
	if err != nil {
		return nil, err
	}
	ctx := re.Request.Context()
	fonts := pdfrender.Fonts{Dir: docfonts.Dir()}
	return renderPDFDocuments(ctx, docs, brand, fonts, pdfrender.Diagnostics(ctx, log))
}

// sendPDF sends pdf as a download named stem + ".pdf".
func sendPDF(re *core.RequestEvent, stem string, pdf []byte) error {
	re.Response.Header().Set("Content-Disposition", pdfrender.ContentDisposition(stem, "pdf"))
	// The client names the saved file from this header; a web app on another
	// origin may read it only when CORS exposes it.
	re.Response.Header().Add("Access-Control-Expose-Headers", "Content-Disposition")
	re.Response.Header().Set("Cache-Control", "no-store")
	return re.Blob(http.StatusOK, "application/pdf", pdf)
}
