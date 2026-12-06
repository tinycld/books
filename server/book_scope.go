package books

import (
	"maps"
	"slices"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const bookField = "book"

// registerBookScope keeps each Books row inside one book. A row saved with no
// book takes the book of the Books rows it links to (a line takes its
// document's), or the only book when it links to none; a row that links to
// rows of another book, or whose book changes, is refused. The REST create
// path fills book before the create rule reads it; the model hooks cover Go
// writers, which bypass the rules.
func registerBookScope(app core.App) {
	app.OnRecordCreateRequest().BindFunc(func(e *core.RecordRequestEvent) error {
		if isBookScoped(e.Collection.Name) && e.Record.GetString(bookField) == "" {
			if err := fillBook(e.App, e.Record); err != nil {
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
	linked, err := linkedBooks(app, r)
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
	linked, err := linkedBooks(app, r)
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
// reaches it. Only links to other book-scoped collections count.
func linkedBooks(app core.App, r *core.Record) (map[string]string, error) {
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
