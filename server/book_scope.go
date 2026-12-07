package books

import (
	"errors"
	"maps"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"sync"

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
		// The rows the creates link to are read once for the whole batch: the
		// lines of one document link to the same rows. The fill only names
		// the book; checkBookScope checks it again in the transaction.
		memo := newBookMemo()
		for _, ir := range e.Batch {
			if err := fillBatchCreateBook(e.App, ir, books, memo); err != nil {
				return err
			}
		}
		return e.Next()
	})
	app.OnRecordCreate().BindFunc(func(e *core.RecordEvent) error {
		if hasBookScope(e.Record.Collection()) {
			if err := checkBookScope(e.App, e.Record, true); err != nil {
				return err
			}
		}
		return e.Next()
	})
	app.OnRecordUpdate().BindFunc(func(e *core.RecordEvent) error {
		if hasBookScope(e.Record.Collection()) {
			if err := checkBookScope(e.App, e.Record, false); err != nil {
				return err
			}
		}
		return e.Next()
	})
	bindBookSetReset(app)
}

// The app-store key of the book-set cache. The store is shared by the app and
// each of its transaction apps.
const bookSetCacheKey = "books.bookSetCache"

// bookSet is the ids of every book. only is the id when there is exactly one.
type bookSet struct {
	ids  map[string]struct{}
	only string
}

// bookSetCache holds the cached book ids. A load is stored only when no write
// to books_books started or ended while it ran (version is unchanged) and none
// is in flight: a load that overlaps a write may hold a set that is about to
// change, or an id that is not committed yet.
//
// inFlight counts each write by its record, from its OnRecord{Create,Update,
// Delete} hook to its after-success or after-error hook (on commit or rollback
// when it runs in a transaction). An end with no matching start is ignored, so
// a write that failed before its start hook ran cannot unbalance the count.
type bookSetCache struct {
	mu       sync.Mutex
	books    *bookSet
	version  uint64
	inFlight map[*core.Record]int

	// afterLoad, when set, runs between the database read and the store
	// decision. Only tests set it, to put a book write inside that window.
	afterLoad func()
}

func bookSetCacheOf(app core.App) *bookSetCache {
	c, _ := app.Store().GetOrSet(bookSetCacheKey, func() any {
		return &bookSetCache{inFlight: map[*core.Record]int{}}
	}).(*bookSetCache)
	return c
}

func (c *bookSetCache) beginWrite(r *core.Record) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.inFlight[r]++
	c.version++
	c.books = nil
}

func (c *bookSetCache) endWrite(r *core.Record) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.inFlight[r] == 0 {
		return
	}
	c.inFlight[r]--
	if c.inFlight[r] == 0 {
		delete(c.inFlight, r)
	}
	c.version++
	c.books = nil
}

// cached returns the cached set, or nil and the version to give to store.
func (c *bookSetCache) cached() (*bookSet, uint64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.books, c.version
}

func (c *bookSetCache) store(books *bookSet, version uint64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.version == version && len(c.inFlight) == 0 {
		c.books = books
	}
}

// bindBookSetReset tracks each write to books_books in the book-set cache, so
// that no load which overlaps a write is cached.
func bindBookSetReset(app core.App) {
	begin := func(e *core.RecordEvent) error {
		bookSetCacheOf(e.App).beginWrite(e.Record)
		return e.Next()
	}
	app.OnRecordCreate("books_books").BindFunc(begin)
	app.OnRecordUpdate("books_books").BindFunc(begin)
	app.OnRecordDelete("books_books").BindFunc(begin)

	for _, h := range []*hook.TaggedHook[*core.RecordEvent]{
		app.OnRecordAfterCreateSuccess("books_books"),
		app.OnRecordAfterUpdateSuccess("books_books"),
		app.OnRecordAfterDeleteSuccess("books_books"),
	} {
		h.BindFunc(func(e *core.RecordEvent) error {
			bookSetCacheOf(e.App).endWrite(e.Record)
			return e.Next()
		})
	}
	for _, h := range []*hook.TaggedHook[*core.RecordErrorEvent]{
		app.OnRecordAfterCreateError("books_books"),
		app.OnRecordAfterUpdateError("books_books"),
		app.OnRecordAfterDeleteError("books_books"),
	} {
		h.BindFunc(func(e *core.RecordErrorEvent) error {
			bookSetCacheOf(e.App).endWrite(e.Record)
			return e.Next()
		})
	}
}

// trackRawBookWrite counts a write to books_books by SQL, which runs no record
// hook (the demo reset's), in the book-set cache until txApp's transaction
// ends: a load before the commit must not be cached. Outside a transaction
// there is no end to wait for, so it refuses.
func trackRawBookWrite(txApp core.App) error {
	info := txApp.TxInfo()
	if info == nil {
		return errors.New("books: a raw write of books_books runs only inside a transaction")
	}
	cache := bookSetCacheOf(txApp)
	key := &core.Record{}
	cache.beginWrite(key)
	info.OnComplete(func(error) error {
		cache.endWrite(key)
		return nil
	})
	return nil
}

// bookSetOf returns the ids of every book, from the cache when it holds them.
func bookSetOf(app core.App) (*bookSet, error) {
	cache := bookSetCacheOf(app)
	books, version := cache.cached()
	if books != nil {
		return books, nil
	}
	var ids []string
	if err := app.DB().NewQuery("SELECT id FROM books_books").Column(&ids); err != nil {
		return nil, err
	}
	books = &bookSet{ids: make(map[string]struct{}, len(ids))}
	for _, id := range ids {
		books.ids[id] = struct{}{}
	}
	if len(ids) == 1 {
		books.only = ids[0]
	}
	cache.mu.Lock()
	afterLoad := cache.afterLoad
	cache.mu.Unlock()
	if afterLoad != nil {
		afterLoad()
	}
	cache.store(books, version)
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
	if err := fillBodyBook(e.App, col, info.Body, books, nil); err != nil {
		return err
	}
	return e.Next()
}

// fillBatchCreateBook fills book on one create of a batch: a POST, or a PUT
// whose id names no row yet (PocketBase's batch upsert creates then). With
// two or more books, a line whose document the same batch creates finds no
// linked row yet, so it must send its book.
func fillBatchCreateBook(app core.App, ir *core.InternalRequest, books *bookSet, memo *bookMemo) error {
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
	return fillBodyBook(app, col, ir.Body, books, memo)
}

// fillBodyBook fills an empty book on a submitted body. With one book every
// row belongs to it, so no link is read.
func fillBodyBook(app core.App, col *core.Collection, body map[string]any, books *bookSet, memo *bookMemo) error {
	if book, _ := body[bookField].(string); book != "" {
		return nil
	}
	if books.only != "" {
		body[bookField] = books.only
		return nil
	}
	r := core.NewRecord(col)
	r.Load(body)
	if err := fillBook(app, r, books, memo); err != nil {
		return err
	}
	body[bookField] = r.GetString(bookField)
	return nil
}

// hasBookScope is false for a books collection with no book field yet: a real
// boot binds the hooks before it migrates, and the migrations before
// 2100000053 save books rows before books_books and the book field exist.
func hasBookScope(col *core.Collection) bool {
	return isBookScoped(col.Name) && col.Fields.GetByName(bookField) != nil
}

func checkBookScope(app core.App, r *core.Record, isNew bool) error {
	books, err := bookSetOf(app)
	if err != nil {
		return err
	}
	memo := txBookMemo(app)
	if isNew && r.GetString(bookField) == "" {
		if err := fillBook(app, r, books, memo); err != nil {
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
		// The stored row is in this book, so a later row of the transaction
		// that links to it (a cash-basis row to the invoice a payment pays)
		// does not read it.
		memo.put(r.Collection().Name, r.Id, stored)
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
	linked, err := linkedBooks(app, r, changedOnly, memo)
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
func fillBook(app core.App, r *core.Record, books *bookSet, memo *bookMemo) error {
	if books.only != "" {
		r.Set(bookField, books.only)
		return nil
	}
	linked, err := linkedBooks(app, r, false, memo)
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
// reaches it: its relations, then its text links (bookTextLinks). Only links
// to other book-scoped collections count. With changedOnly, a link field that
// holds its stored ids is not read. A row that memo holds is not read again.
func linkedBooks(app core.App, r *core.Record, changedOnly bool, memo *bookMemo) (map[string]string, error) {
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
		rowBooks, err := memo.relationBooks(app, target, ids)
		if err != nil {
			return nil, err
		}
		for _, book := range rowBooks {
			if _, seen := books[book]; !seen {
				books[book] = rel.Name
			}
		}
	}
	if err := addTextLinkBooks(app, r, changedOnly, books, memo); err != nil {
		return nil, err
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
