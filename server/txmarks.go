package books

import (
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// A mark says that Books itself is writing a record's rows inside one
// transaction (a restatement, a cascade, a conversion), so the guards of those
// rows let the write through. It belongs to that transaction: the app store is
// one object for an app and all its transactions, so a mark kept there is read
// by a write of another request, which then skips its guard.
type txMarkKey struct {
	tx       *core.TxAppInfo
	name, id string
}

var txMarks sync.Map // txMarkKey → true

// setTxMark marks id under name for tx's transaction and returns the func
// that clears the mark. A nested RunInTransaction joins its outer transaction
// and has the same TxAppInfo, so a whole batch request reads one mark. Outside
// a transaction it marks nothing: every Books guard runs in one (serialized).
func setTxMark(tx core.App, name, id string) func() {
	info := tx.TxInfo()
	if info == nil {
		return func() {}
	}
	key := txMarkKey{info, name, id}
	txMarks.Store(key, true)
	return func() { txMarks.Delete(key) }
}

func hasTxMark(tx core.App, name, id string) bool {
	info := tx.TxInfo()
	if info == nil {
		return false
	}
	_, ok := txMarks.Load(txMarkKey{info, name, id})
	return ok
}

// replaceEditable are the only fields a correction's post changes on the
// document it replaces: a void's (voidEditable, reversal.go) and replaced_by.
// The payment, bill payment, deposit and vendor refund guards read both.
var replaceEditable = map[string]bool{"status": true, "voided_by": true, "voided_at": true, "replaced_by": true}

// voidReplacedRecord sets the original of a posted correction void with
// replaced_by, the actor and the time. It reads the original again, because
// the correction's post changed it (its applications or items were released),
// and saves it under mark, which the document's own update guard reads to let
// this one change through. Its entry is already void: the correction's entry
// replaced it. What a document releases and rebuilds stays in its own post.
func voidReplacedRecord(tx core.App, collection, mark string, original, correction *core.Record, actor string, now time.Time) error {
	defer setTxMark(tx, mark, original.Id)()
	fresh, err := tx.FindRecordById(collection, original.Id)
	if err != nil {
		return err
	}
	fresh.Set("status", statusVoid)
	fresh.Set("replaced_by", correction.Id)
	fresh.Set("voided_by", actor)
	fresh.Set("voided_at", now)
	return tx.Save(fresh)
}

// clearTxMark removes a mark whose clearing func the caller did not keep.
func clearTxMark(tx core.App, name, id string) {
	info := tx.TxInfo()
	if info == nil {
		return
	}
	txMarks.Delete(txMarkKey{info, name, id})
}
