package books

import (
	"maps"
	"net/http"
	"regexp"
	"slices"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/apis"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/hook"
)

const bookField = "book"

// registerBookScope keeps each Books row inside one book. A row saved with no
// book takes the book of the Books rows it links to (a line takes its
// document's), or the only book when it links to none; a row that links to
// rows of another book, whose book changes, or whose book names no book, is
// refused. The model hooks cover every writer; Go writers bypass the rules.
//
// PocketBase checks a create rule before any record hook runs, and every
// create rule reads book, so a REST or batch create that sends no book has it
// filled on the submitted body, before the rule sees it.
//
// book is a text field (2100000054), so the hook checks that it names a book,
// against the book ids cached in the app store (bookSetOf). While there is one
// book, every row is in it and no link can cross books, so no linked row is
// read.
func registerBookScope(app core.App) {
	app.OnServe().BindFunc(func(se *core.ServeEvent) error {
		se.Router.BindFunc(fillCreateRequestBook)
		return se.Next()
	})
	app.OnBatchRequest().BindFunc(func(e *core.BatchRequestEvent) error {
		books, err := bookSetOf(e.App)
		if err != nil {
			return apis.NewInternalServerError("Could not read the books.", err)
		}
		for _, ir := range e.Batch {
			if err := fillBatchCreateBook(e.App, ir, books); err != nil {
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
	bindBookSetReset(app)
}

// The app-store keys of the cached book ids, and of the mark that a write to
// books_books has not yet committed or rolled back.
const (
	bookSetKey     = "books.bookSet"
	bookSetDirtKey = "books.bookSetDirty"
)

// bookSet is the ids of every book. only is the id when there is exactly one.
type bookSet struct {
	ids  map[string]struct{}
	only string
}

// bindBookSetReset drops the cached book ids on each write to books_books. The
// write marks the cache dirty before it runs, so a load inside its transaction
// is not cached; the mark clears when the write commits or rolls back.
func bindBookSetReset(app core.App) {
	markDirty := func(e *core.RecordEvent) error {
		e.App.Store().Set(bookSetDirtKey, true)
		e.App.Store().Remove(bookSetKey)
		return e.Next()
	}
	app.OnRecordCreate("books_books").BindFunc(markDirty)
	app.OnRecordUpdate("books_books").BindFunc(markDirty)
	app.OnRecordDelete("books_books").BindFunc(markDirty)

	clear := func(a core.App) {
		a.Store().Remove(bookSetDirtKey)
		a.Store().Remove(bookSetKey)
	}
	for _, h := range []*hook.TaggedHook[*core.RecordEvent]{
		app.OnRecordAfterCreateSuccess("books_books"),
		app.OnRecordAfterUpdateSuccess("books_books"),
		app.OnRecordAfterDeleteSuccess("books_books"),
	} {
		h.BindFunc(func(e *core.RecordEvent) error {
			clear(e.App)
			return e.Next()
		})
	}
	for _, h := range []*hook.TaggedHook[*core.RecordErrorEvent]{
		app.OnRecordAfterCreateError("books_books"),
		app.OnRecordAfterUpdateError("books_books"),
		app.OnRecordAfterDeleteError("books_books"),
	} {
		h.BindFunc(func(e *core.RecordErrorEvent) error {
			clear(e.App)
			return e.Next()
		})
	}
}

// bookSetOf returns the ids of every book, from the app store when cached.
func bookSetOf(app core.App) (*bookSet, error) {
	if cached, ok := app.Store().GetOk(bookSetKey); ok {
		if books, ok := cached.(*bookSet); ok {
			return books, nil
		}
	}
	var ids []string
	if err := app.DB().NewQuery("SELECT id FROM books_books").Column(&ids); err != nil {
		return nil, err
	}
	books := &bookSet{ids: make(map[string]struct{}, len(ids))}
	for _, id := range ids {
		books.ids[id] = struct{}{}
	}
	if len(ids) == 1 {
		books.only = ids[0]
	}
	if !app.Store().Has(bookSetDirtKey) {
		app.Store().Set(bookSetKey, books)
	}
	return books, nil
}

// bookExists reports whether id names a book. An id the cache does not hold
// is read from the database: a book that the same transaction created is not
// in the cache yet.
func bookExists(app core.App, books *bookSet, id string) (bool, error) {
	if _, ok := books.ids[id]; ok {
		return true, nil
	}
	var n int
	err := app.DB().NewQuery("SELECT count(*) FROM books_books WHERE id = {:id}").
		Bind(map[string]any{"id": id}).Row(&n)
	return n > 0, err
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
	books, err := bookSetOf(e.App)
	if err != nil {
		return e.InternalServerError("Could not read the books.", err)
	}
	if err := fillBodyBook(e.App, col, info.Body, books); err != nil {
		return err
	}
	return e.Next()
}

// fillBatchCreateBook fills book on one create of a batch: a POST, or a PUT
// whose id names no row yet (PocketBase's batch upsert creates then). With
// two or more books, a line whose document the same batch creates finds no
// linked row yet, so it must send its book.
func fillBatchCreateBook(app core.App, ir *core.InternalRequest, books *bookSet) error {
	m := recordsPath.FindStringSubmatch(ir.URL)
	if m == nil {
		return nil
	}
	col, err := app.FindCachedCollectionByNameOrId(m[1])
	if err != nil || !isBookScoped(col.Name) {
		return nil
	}
	if ir.Body == nil {
		ir.Body = map[string]any{}
	}
	if book, _ := ir.Body[bookField].(string); book != "" {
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
	return fillBodyBook(app, col, ir.Body, books)
}

// fillBodyBook fills an empty book on a submitted body. With one book every
// row belongs to it, so no link is read.
func fillBodyBook(app core.App, col *core.Collection, body map[string]any, books *bookSet) error {
	if book, _ := body[bookField].(string); book != "" {
		return nil
	}
	if books.only != "" {
		body[bookField] = books.only
		return nil
	}
	r := core.NewRecord(col)
	r.Load(body)
	if err := fillBook(app, r, books); err != nil {
		return err
	}
	body[bookField] = r.GetString(bookField)
	return nil
}

func checkBookScope(app core.App, r *core.Record, isNew bool) error {
	books, err := bookSetOf(app)
	if err != nil {
		return err
	}
	if isNew && r.GetString(bookField) == "" {
		if err := fillBook(app, r, books); err != nil {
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
	book := r.GetString(bookField)
	if book == "" {
		// A linked row with no book (written past the hooks) gives none.
		return refuseField(bookField, "Choose a book.")
	}
	if book == books.only {
		return nil
	}
	exists, err := bookExists(app, books, book)
	if err != nil {
		return err
	}
	if !exists {
		return refuseField(bookField, "This book does not exist.")
	}
	// An update checks only the links it changes: the stored ones were
	// checked when they were saved. A row whose Original() has no book (saved
	// again in the flow that created it) is checked in full.
	changedOnly := !isNew && r.Original().GetString(bookField) != ""
	linked, err := linkedBooks(app, r, changedOnly)
	if err != nil {
		return err
	}
	for linkedBook, field := range linked {
		if linkedBook != book {
			return refuseField(field, "This belongs to a different book.")
		}
	}
	return nil
}

// fillBook gives r the one book, or else the book of the rows it links to.
func fillBook(app core.App, r *core.Record, books *bookSet) error {
	if books.only != "" {
		r.Set(bookField, books.only)
		return nil
	}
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
	return refuseField(bookField, "Choose a book.")
}

// linkedBooks maps each book that r's links reach to the first field that
// reaches it. Only links to other book-scoped collections count. With
// changedOnly, a link field that holds its stored ids is not read.
func linkedBooks(app core.App, r *core.Record, changedOnly bool) (map[string]string, error) {
	books := map[string]string{}
	for _, f := range r.Collection().Fields {
		rel, ok := f.(*core.RelationField)
		if !ok {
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
	books, err := bookSetOf(app)
	if err != nil {
		return "", err
	}
	if books.only == "" {
		return "", refuseField(bookField, "Choose a book.")
	}
	return books.only, nil
}
