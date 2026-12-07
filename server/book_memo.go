package books

import (
	"sync"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// bookMemo holds the book of each linked row the book-scope hook has read, so
// a write that saves many rows linking to the same rows (the applications of
// one payment, the cash-basis rows of its invoices) reads each linked row one
// time. A row's book never changes (checkBookScope refuses a move), so a book
// read once stays right while the row exists. A row the transaction deletes
// after its book was read stays held. A relation link to it then fails the
// save's relation check, which every Books save runs (none skips its field
// checks). A text link has no relation check: the held book is the one the
// row had, and addTextLinkBooks checks the link against it, where a fresh
// read would find no row and check nothing. Only a row that was found is
// held: a later write may create a row that was missing.
//
// A nil memo holds nothing and reads every time.
type bookMemo struct {
	mu    sync.Mutex
	books map[bookMemoKey]string
}

type bookMemoKey struct{ collection, id string }

func newBookMemo() *bookMemo {
	return &bookMemo{books: map[bookMemoKey]string{}}
}

// txBookMemos holds one memo for each open transaction. A memo lives only as
// long as its transaction: a row it read may be one the transaction wrote,
// which a rollback removes, and its id may then be used again in another book.
var txBookMemos sync.Map // *core.TxAppInfo -> *bookMemo

// txBookMemo is the memo of tx's transaction, or nil outside a transaction. A
// nested RunInTransaction joins its outer transaction and has the same
// TxAppInfo, so a whole batch request shares one memo.
func txBookMemo(tx core.App) *bookMemo {
	info := tx.TxInfo()
	if info == nil {
		return nil
	}
	if m, ok := txBookMemos.Load(info); ok {
		return m.(*bookMemo)
	}
	m, loaded := txBookMemos.LoadOrStore(info, newBookMemo())
	if !loaded {
		info.OnComplete(func(error) error {
			txBookMemos.Delete(info)
			return nil
		})
	}
	return m.(*bookMemo)
}

func (m *bookMemo) get(collection, id string) (string, bool) {
	if m == nil {
		return "", false
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	book, ok := m.books[bookMemoKey{collection, id}]
	return book, ok
}

func (m *bookMemo) put(collection, id, book string) {
	if m == nil {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.books[bookMemoKey{collection, id}] = book
}

// relationBooks are the books of the rows of target that ids name, in no set
// order, one for each row found; it reads only the rows m does not hold.
func (m *bookMemo) relationBooks(app core.App, target *core.Collection, ids []string) ([]string, error) {
	var books, missing []string
	for _, id := range ids {
		if book, ok := m.get(target.Name, id); ok {
			books = append(books, book)
		} else {
			missing = append(missing, id)
		}
	}
	if len(missing) == 0 {
		return books, nil
	}
	rows, err := app.FindRecordsByIds(target, missing)
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		book := row.GetString(bookField)
		m.put(target.Name, row.Id, book)
		books = append(books, book)
	}
	return books, nil
}
