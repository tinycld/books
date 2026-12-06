package books

import (
	"maps"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"sync"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const bookField = "book"

// registerBookScope keeps each Books row inside one book. A row saved with no
// book takes the book of the Books rows it links to (a line takes its
// document's), or the only book when it links to none; a row that links to
// rows of another book, or whose book changes, is refused. The model hooks
// cover every writer; Go writers bypass the rules.
//
// PocketBase checks a create rule before any record hook runs, and every
// create rule reads book, so a REST or batch create that sends no book has it
// filled on the submitted body, before the rule sees it.
func registerBookScope(app core.App) {
	app.OnServe().BindFunc(func(se *core.ServeEvent) error {
		se.Router.BindFunc(fillCreateRequestBook)
		return se.Next()
	})
	app.OnBatchRequest().BindFunc(func(e *core.BatchRequestEvent) error {
		// Read at most once for the whole batch, and only for a batch that
		// creates a Books row: a batch of a thousand lines would otherwise
		// read the books a thousand times.
		only := sync.OnceValues(func() (string, error) { return onlyBook(e.App) })
		for _, ir := range e.Batch {
			if err := fillBatchCreateBook(e.App, ir, only); err != nil {
				return err
			}
		}
		return e.Next()
	})
	app.OnRecordCreate().BindFunc(func(e *core.RecordEvent) error {
		if isBookScoped(e.Record.Collection().Name) {
			if err := checkBookScope(e.App, e.Record, true); err != nil {
				return err
			}
		}
		return e.Next()
	})
	app.OnRecordUpdate().BindFunc(func(e *core.RecordEvent) error {
		if isBookScoped(e.Record.Collection().Name) {
			if err := checkBookScope(e.App, e.Record, false); err != nil {
				return err
			}
		}
		return e.Next()
	})
}

// recordsPath matches a records collection path, as PocketBase's batch API
// routes a create.
var recordsPath = regexp.MustCompile(`^/api/collections/([^/?]+)/records(\?.*)?$`)

func fillCreateRequestBook(e *core.RequestEvent) error {
	if e.Request.Method != http.MethodPost || !recordsPath.MatchString(e.Request.URL.Path) {
		return e.Next()
	}
	col, err := e.App.FindCachedCollectionByNameOrId(e.Request.PathValue("collection"))
	if err != nil || !isBookScoped(col.Name) {
		return e.Next()
	}
	info, err := e.RequestInfo()
	if err != nil {
		// The create handler reads the same body and answers this error itself.
		return e.Next()
	}
	if book, _ := info.Body[bookField].(string); book != "" {
		return e.Next()
	}
	only, err := onlyBook(e.App)
	if err != nil {
		return err
	}
	if err := fillBodyBook(e.App, col, info.Body, only); err != nil {
		return err
	}
	return e.Next()
}

// fillBatchCreateBook fills book on one create of a batch: a POST, or a PUT
// whose id names no row yet (PocketBase's batch upsert creates then). A line
// whose document the same batch creates finds no linked row yet, so it takes
// the only book.
func fillBatchCreateBook(app core.App, ir *core.InternalRequest, onlyOnce func() (string, error)) error {
	m := recordsPath.FindStringSubmatch(ir.URL)
	if m == nil {
		return nil
	}
	col, err := app.FindCachedCollectionByNameOrId(m[1])
	if err != nil || !isBookScoped(col.Name) {
		return nil
	}
	switch strings.ToUpper(ir.Method) {
	case http.MethodPost:
	case http.MethodPut:
		if id, _ := ir.Body["id"].(string); id != "" {
			if _, err := app.FindRecordById(col, id); err == nil {
				return nil
			}
		}
	default:
		return nil
	}
	if ir.Body == nil {
		ir.Body = map[string]any{}
	}
	if book, _ := ir.Body[bookField].(string); book != "" {
		return nil
	}
	only, err := onlyOnce()
	if err != nil {
		return err
	}
	return fillBodyBook(app, col, ir.Body, only)
}

// fillBodyBook fills an empty book on a submitted body. With one book (only)
// every row belongs to it, so no link is read: the create hook still checks
// that the links agree.
func fillBodyBook(app core.App, col *core.Collection, body map[string]any, only string) error {
	if book, _ := body[bookField].(string); book != "" {
		return nil
	}
	if only != "" {
		body[bookField] = only
		return nil
	}
	r := core.NewRecord(col)
	r.Load(body)
	if err := fillBook(app, r); err != nil {
		return err
	}
	body[bookField] = r.GetString(bookField)
	return nil
}

// onlyBook is the id of the install's one book, or "" when there are more.
func onlyBook(app core.App) (string, error) {
	books, err := app.FindRecordsByFilter("books_books", "", "", 2, 0)
	if err != nil {
		return "", err
	}
	if len(books) != 1 {
		return "", nil
	}
	return books[0].Id, nil
}

func checkBookScope(app core.App, r *core.Record, isNew bool) error {
	if isNew && r.GetString(bookField) == "" {
		if err := fillBook(app, r); err != nil {
			return err
		}
	}
	if !isNew {
		stored, err := storedBook(app, r)
		if err != nil {
			return err
		}
		if stored != r.GetString(bookField) {
			return refuseField(bookField, "A row cannot move to another book.")
		}
	}
	// An update checks only the links it changes: the stored ones were
	// checked when they were saved. A row whose Original() has no book (saved
	// again in the flow that created it) is checked in full.
	changedOnly := !isNew && r.Original().GetString(bookField) != ""
	linked, err := linkedBooks(app, r, changedOnly)
	if err != nil {
		return err
	}
	book := r.GetString(bookField)
	for linkedBook, field := range linked {
		if linkedBook != book {
			return refuseField(field, "This belongs to a different book.")
		}
	}
	return nil
}

func fillBook(app core.App, r *core.Record) error {
	linked, err := linkedBooks(app, r, false)
	if err != nil {
		return err
	}
	if len(linked) > 1 {
		// Sorted so the refused field does not change from one try to the next.
		return refuseField(slices.Sorted(maps.Values(linked))[0], "This belongs to a different book.")
	}
	for book := range linked {
		r.Set(bookField, book)
		return nil
	}
	sole, err := soleBook(app)
	if err != nil {
		return err
	}
	r.Set(bookField, sole)
	return nil
}

// linkedBooks maps each book that r's links reach to the first field that
// reaches it. Only links to other book-scoped collections count. With
// changedOnly, a link field that holds its stored ids is not read.
func linkedBooks(app core.App, r *core.Record, changedOnly bool) (map[string]string, error) {
	books := map[string]string{}
	for _, f := range r.Collection().Fields {
		rel, ok := f.(*core.RelationField)
		if !ok || rel.Name == bookField {
			continue
		}
		ids := r.GetStringSlice(rel.Name)
		if len(ids) == 0 {
			continue
		}
		if changedOnly && slices.Equal(ids, r.Original().GetStringSlice(rel.Name)) {
			continue
		}
		target, err := app.FindCachedCollectionByNameOrId(rel.CollectionId)
		if err != nil {
			return nil, err
		}
		if !isBookScoped(target.Name) {
			continue
		}
		rows, err := app.FindRecordsByIds(target, ids)
		if err != nil {
			return nil, err
		}
		for _, row := range rows {
			if _, seen := books[row.GetString(bookField)]; !seen {
				books[row.GetString(bookField)] = rel.Name
			}
		}
	}
	return books, nil
}

// storedBook is the book of r's stored row. PocketBase does not refresh
// Original() after a create, so a row that a writer creates and then saves
// again in one flow (an adjustment, then its post) has an Original() with no
// book; only then is the stored row read.
func storedBook(app core.App, r *core.Record) (string, error) {
	if book := r.Original().GetString(bookField); book != "" {
		return book, nil
	}
	pk, _ := r.LastSavedPK().(string)
	stored, err := app.FindRecordById(r.Collection(), pk)
	if err != nil {
		return "", err
	}
	return stored.GetString(bookField), nil
}

// soleBook is the book a row with no book and no links goes to. It exists
// only while there is one book: once there are two, the caller must choose.
func soleBook(app core.App) (string, error) {
	books, err := app.FindRecordsByFilter("books_books", "", "", 2, 0)
	if err != nil {
		return "", err
	}
	if len(books) != 1 {
		return "", refuseField(bookField, "Choose a book.")
	}
	return books[0].Id, nil
}
