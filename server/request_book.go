package books

import (
	"database/sql"
	"errors"
	"fmt"
	"net/http"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
	"github.com/pocketbase/dbx"

	"tinycld.org/core/reports"
)

// requestBook is the book a request with no record acts in: ?book=, or the
// only book the caller can read, so a one-book client never has to name it.
func requestBook(app core.App, info *core.RequestInfo) (string, error) {
	if b := info.Query["book"]; b != "" {
		return b, nil
	}
	if info.Auth == nil {
		return "", nil
	}
	if info.Auth.IsSuperuser() {
		return oldestBook(app)
	}
	ids, err := readableBooks(app, info.Auth.Id)
	if err != nil {
		return "", err
	}
	switch len(ids) {
	case 0:
		return "", nil
	case 1:
		return ids[0], nil
	}
	return "", &reports.AdmitError{Status: http.StatusBadRequest, Message: msgChooseBook}
}

const msgChooseBook = "Choose a book."

// routeBook is requestBook for a Books route: requestBook's refusal becomes
// the answer, and so does a caller with no book to act in (400).
func routeBook(re *core.RequestEvent) (string, error) {
	info, err := re.RequestInfo()
	if err != nil {
		return "", err
	}
	book, err := requestBook(re.App, info)
	var admit *reports.AdmitError
	if errors.As(err, &admit) {
		return "", router.NewApiError(admit.Status, admit.Message, nil)
	}
	if err != nil {
		return "", err
	}
	if book == "" {
		return "", re.BadRequestError(msgChooseBook, nil)
	}
	return book, nil
}

func readableBooks(app core.App, userID string) ([]string, error) {
	var ids []string
	err := app.DB().NewQuery(
		"SELECT a.book FROM books_access a JOIN books_books b ON b.id = a.book " +
			"WHERE a.user = {:u} AND a.can_read = 1 ORDER BY b.created, b.id").
		Bind(dbx.Params{"u": userID}).Column(&ids)
	if err != nil {
		return nil, fmt.Errorf("books: read the books of %s: %w", userID, err)
	}
	return ids, nil
}

func oldestBook(app core.App) (string, error) {
	var id string
	err := app.DB().NewQuery("SELECT id FROM books_books ORDER BY created, id LIMIT 1").Row(&id)
	if err != nil {
		return "", fmt.Errorf("books: read the oldest book: %w", err)
	}
	return id, nil
}

// admitBook is every books source's Admit: a run names a book the reader can read.
func admitBook(app core.App, reader *core.RequestInfo) error {
	book, err := requestBook(app, reader)
	if err != nil || book == "" {
		return err
	}
	level, err := levelInBook(app, reader.Auth, book)
	if err != nil {
		return err
	}
	if !level.CanRead() {
		return &reports.AdmitError{Status: http.StatusForbidden, Message: "You cannot read this book."}
	}
	return nil
}

// booksSettingsFor is the settings row of the run's book, when the reader may see it.
func booksSettingsFor(app core.App, reader *core.RequestInfo) (*core.Record, error) {
	book, err := requestBook(app, reader)
	if err != nil {
		return nil, err
	}
	if book == "" {
		return nil, sql.ErrNoRows
	}
	r, err := app.FindFirstRecordByData("books_settings", "book", book)
	if err != nil {
		return nil, err
	}
	return reports.FindViewableRecord(app, reader, "books_settings", r.Id)
}
