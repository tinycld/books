package books

import (
	"crypto/subtle"
	"database/sql"
	"errors"
	"net/http"
	"strconv"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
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
// servePublicInvoicePDF).
func bindPDFRoutes(e *core.ServeEvent) {
	e.Router.GET("/api/books/public/estimates/{token}/pdf", servePublicEstimatePDF)
	e.Router.GET("/api/books/public/invoices/{token}/pdf", servePublicInvoicePDF)
	e.Router.GET("/api/books/pdf/{kind}", func(re *core.RequestEvent) error {
		return servePDF(re, re.Request.PathValue("kind"), "")
	})
	e.Router.GET("/api/books/pdf/{kind}/{id}", func(re *core.RequestEvent) error {
		return servePDF(re, re.Request.PathValue("kind"), re.Request.PathValue("id"))
	})
}

const msgPDFNoAccess = "You do not have access to Books."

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
		record, err = pdfBookSettings(re, info)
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

const msgPDFChooseBook = "Choose a book."

// pdfBookSettings is the settings row of the book a kind printed from no
// record (the sample) prints with: ?book=, else the caller's only readable
// book. The caller must be able to read it.
func pdfBookSettings(re *core.RequestEvent, info *core.RequestInfo) (*core.Record, error) {
	book, err := requestBook(re.App, info)
	var admit *reports.AdmitError
	if errors.As(err, &admit) {
		return nil, router.NewApiError(admit.Status, admit.Message, nil)
	}
	if err != nil {
		return nil, err
	}
	if book == "" {
		return nil, re.BadRequestError(msgPDFChooseBook, nil)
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

// servePublicEstimatePDF serves an estimate's PDF to the holder of its
// customer link, with no sign-in: the token in the path is the credential. A
// token of the wrong shape, or one no estimate has, answers 404, as the
// session route does for a record it cannot show. The indexed lookup finds the
// row; the constant-time compare then decides.
func servePublicEstimatePDF(re *core.RequestEvent) error {
	token := re.Request.PathValue("token")
	if !publicTokenPattern.MatchString(token) {
		return re.NotFoundError("Document not found.", nil)
	}
	record, err := re.App.FindFirstRecordByFilter("books_estimates", "public_token = {:token}",
		dbx.Params{"token": token})
	if errors.Is(err, sql.ErrNoRows) {
		return re.NotFoundError("Document not found.", nil)
	}
	if err != nil {
		return err
	}
	if subtle.ConstantTimeCompare([]byte(record.GetString("public_token")), []byte(token)) != 1 {
		return re.NotFoundError("Document not found.", nil)
	}
	return writePDF(re, documentKinds["estimate"], record)
}

// servePublicInvoicePDF is servePublicEstimatePDF for an invoice's customer
// link. Only a posted invoice prints: a draft has no customer page, and a void
// one shows no amounts and no PDF (email-share spec §3.5), so both answer 404
// as a token no invoice has does.
func servePublicInvoicePDF(re *core.RequestEvent) error {
	token := re.Request.PathValue("token")
	if !publicTokenPattern.MatchString(token) {
		return re.NotFoundError("Document not found.", nil)
	}
	record, err := re.App.FindFirstRecordByFilter("books_invoices", "public_token = {:token}",
		dbx.Params{"token": token})
	if errors.Is(err, sql.ErrNoRows) {
		return re.NotFoundError("Document not found.", nil)
	}
	if err != nil {
		return err
	}
	if subtle.ConstantTimeCompare([]byte(record.GetString("public_token")), []byte(token)) != 1 {
		return re.NotFoundError("Document not found.", nil)
	}
	if record.GetString("status") != statusPosted {
		return re.NotFoundError("Document not found.", nil)
	}
	return writePDF(re, documentKinds["invoice"], record)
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
	pdf, err := renderDocumentsPDF(re, []pdfDocument{doc})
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

// renderDocumentsPDF renders docs to one PDF with the organization's brand and
// the server's document fonts.
func renderDocumentsPDF(re *core.RequestEvent, docs []pdfDocument) ([]byte, error) {
	ctx := re.Request.Context()
	fonts := pdfrender.Fonts{Dir: docfonts.Dir()}
	return renderPDFDocuments(ctx, docs, branding.Load(re.App), fonts, pdfrender.Diagnostics(ctx, log))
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
