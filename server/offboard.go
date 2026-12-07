package books

import (
	"fmt"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
	"github.com/pocketbase/dbx"

	"tinycld.org/core/offboard"
)

// registerOffboard keeps a departing user's ledger history and ends their
// Books grants. Ledger rows are the company's records, not the person's: they
// are never reassigned or deleted (offboard.RegisterReassignable would delete
// them in delete_my_data mode, which immutability forbids), and they stay
// attributed to the anonymized account. What is the person's is access: their
// Books admin row and book memberships are removed and their close-date
// overrides expire now. An
// override is the log of why someone posted into a closed period, so it stays.
//
// A purchase order's created_by and closed_by name who keeps the order going,
// not who wrote a ledger row: with a successor (reassign mode) they move to
// the successor, as RegisterReassignable would move them; in the other modes
// they stay, since delete_my_data must not delete the company's orders. A move
// between bins' created_by moves the same way: the move is the company's stock
// history and is never deleted.
//
// Core names the handler in any error it returns, so the messages here carry
// no package prefix.
func registerOffboard() {
	offboard.RegisterHandler("books", func(tx core.App, leaver *core.Record, plan offboard.Plan, _ string) error {
		if plan.Mode == offboard.ModeReassign {
			if err := reassignPurchaseOrderStamps(tx, leaver.Id, plan.SuccessorUserID); err != nil {
				return err
			}
			if err := reassignBinTransfers(tx, leaver.Id, plan.SuccessorUserID); err != nil {
				return err
			}
		}
		grants, err := tx.FindAllRecords("books_admins", dbx.HashExp{"user": leaver.Id})
		if err != nil {
			return fmt.Errorf("find the leaver's admin grant: %w", err)
		}
		for _, g := range grants {
			if err := tx.Delete(g); err != nil {
				return fmt.Errorf("remove the leaver's admin grant: %w", err)
			}
		}
		memberships, err := tx.FindAllRecords("books_book_members", dbx.HashExp{"user": leaver.Id})
		if err != nil {
			return fmt.Errorf("find the leaver's book memberships: %w", err)
		}
		for _, m := range memberships {
			if err := tx.Delete(m); err != nil {
				return fmt.Errorf("remove the leaver's membership of book %s: %w", m.GetString("book"), err)
			}
		}
		now := time.Now()
		overrides, err := tx.FindRecordsByFilter("books_close_overrides",
			"user = {:user} && expires_at > {:now}", "", 0, 0,
			dbx.Params{"user": leaver.Id, "now": now.UTC().Format(types.DefaultDateLayout)})
		if err != nil {
			return fmt.Errorf("find the leaver's close-date overrides: %w", err)
		}
		for _, ov := range overrides {
			ov.Set("expires_at", now)
			if err := tx.Save(ov); err != nil {
				return fmt.Errorf("expire close-date override %s: %w", ov.Id, err)
			}
		}
		return nil
	})
}

// reassignPurchaseOrderStamps moves the orders' created_by and closed_by from
// the leaver to the successor, each order by a validated save. The order
// guard refuses a change of these server fields, and a closed order changes
// no field at all, so the save runs under markOrderStampsReassign, which lets
// these two fields through and nothing else (transitionOrder), and as Books'
// own write, so it does not refresh the order's open values.
func reassignPurchaseOrderStamps(tx core.App, leaverID, successorID string) error {
	orders, err := tx.FindAllRecords(purchaseOrdersCollection,
		dbx.Or(dbx.HashExp{"created_by": leaverID}, dbx.HashExp{"closed_by": leaverID}))
	if err != nil {
		return fmt.Errorf("find the leaver's purchase orders: %w", err)
	}
	for _, o := range orders {
		for _, field := range []string{"created_by", "closed_by"} {
			if o.GetString(field) == leaverID {
				o.Set(field, successorID)
			}
		}
		if err := saveOrderStamps(tx, o); err != nil {
			return fmt.Errorf("reassign the stamps of purchase order %s: %w", o.Id, err)
		}
	}
	return nil
}

func saveOrderStamps(tx core.App, order *core.Record) error {
	defer setTxMark(tx, markOrderStampsReassign, order.Id)()
	defer ownWrite(tx, purchaseOrdersCollection, order.Id)()
	return tx.Save(order)
}

// reassignBinTransfers moves the leaver's moves between bins to the successor
// (created_by), each by a validated save: a move has no guard of its own
// update.
func reassignBinTransfers(tx core.App, leaverID, successorID string) error {
	transfers, err := tx.FindAllRecords(binTransfersCollection, dbx.HashExp{"created_by": leaverID})
	if err != nil {
		return fmt.Errorf("find the leaver's moves between bins: %w", err)
	}
	for _, m := range transfers {
		m.Set("created_by", successorID)
		if err := tx.Save(m); err != nil {
			return fmt.Errorf("reassign the move between bins %s: %w", m.Id, err)
		}
	}
	return nil
}
