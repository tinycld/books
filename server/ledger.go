package books

import "ganigeorgiev.com/pocketbase/pocketbase/core"

// registerLedger binds every ledger rule the server enforces. Model hooks
// (OnRecordCreate/Update/Delete), not request hooks, wherever the rule
// protects the books: they run for every write (REST, a batch, another
// package's Go), so nothing can post, or change a posted entry, around them.
// Request hooks only stamp who acted, and refuse the one write that Books
// itself makes through the model path: the lines of a reversal.
func registerLedger(app core.App) {
	registerSettingsGuard(app)
	registerBookLogoSize(app)
	registerSequenceGuard(app)
	registerCloseOverrideHooks(app)
	registerAccountGuard(app)
	registerCustomerGuard(app)
	registerVendorGuard(app)
	registerPartyContactGuards(app)
	registerProductGuards(app)
	registerSalesTaxGuards(app)
	registerEntryHooks(app)
	registerLineHooks(app)
	registerImmutabilityGuards(app)
	registerBanking(app)
	registerAttachments(app)
	bindOpenItemEntryRefresh(app)
	receivableItems.registerWriteGuard(app)
	payableItems.registerWriteGuard(app)
}

// serialized runs check and the write it guards in one transaction. A
// PocketBase create or update has no transaction of its own, and a delete
// opens one only after the delete hooks run, so a check made outside one can
// pass, a post can commit, and the write then lands on what the check no
// longer saw. The write pool has one connection, so inside the transaction
// no post can commit between the check and the write. e.App is the
// transaction while the write runs, so PocketBase's own write joins it, and
// is restored after.
func serialized(e *core.RecordEvent, check func(tx core.App) error) error {
	return serializedThen(e, check, nil)
}

// serializedThen is serialized with a step after the write, in the same
// transaction, for rows that must commit with the record or not at all (a
// bank file's parsed rows, an import's transactions, a renamed account's
// sub-accounts). A nil after is no step.
func serializedThen(e *core.RecordEvent, check, after func(tx core.App) error) error {
	original := e.App
	defer func() { e.App = original }()
	return original.RunInTransaction(func(tx core.App) error {
		e.App = tx
		if err := check(tx); err != nil {
			return err
		}
		if err := e.Next(); err != nil {
			return err
		}
		if after == nil {
			return nil
		}
		return after(tx)
	})
}

// serializedRequest is serialized for a request hook, for a guard that must
// not run on a model write: the relation cascade of a delete runs the model
// hooks of the rows it removes, not their request hooks, so a guard bound here
// leaves the cascade alone. e.App is the transaction while the request's
// default action runs (a delete calls e.App.Delete), so the write joins it.
// The response (a delete's 204) is written inside the transaction, before the
// commit. Only a failed SQLite commit reaches that case: it leaves the row
// stored, but the rolled-back delete sends no realtime event, so the client
// keeps the row hidden until the collection reloads.
func serializedRequest(e *core.RecordRequestEvent, check func(tx core.App) error) error {
	original := e.App
	defer func() { e.App = original }()
	return original.RunInTransaction(func(tx core.App) error {
		e.App = tx
		if err := check(tx); err != nil {
			return err
		}
		return e.Next()
	})
}
