package books

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"
)

// Refusal texts. tinycld/books/lib/customer-messages.ts copies the ones the
// client shows before it asks; tests/customer-messages.test.ts fails when
// this wording drifts.
const (
	msgDuplicateName     = "A customer named “%s” already exists here."
	msgParentMissing     = "The parent customer does not exist."
	msgParentNotTopLevel = "A sub-customer cannot have sub-customers of its own."
	msgParentSelf        = "A customer cannot be its own parent."
	msgParentLocked      = "A customer with sub-customers cannot be a sub-customer."
	msgParentInactive    = "The parent customer is inactive."
	msgParentActiveFirst = "Make the parent customer active first."
	// Every Books address guard refuses a malformed address with this text.
	msgAddressShape  = "An address has only street, street line 2, city, state or region, postal code and country, each at most 200 characters."
	msgDeleteHasSubs = "This customer has sub-customers, so it cannot be deleted."
)

// Customer sales tax refusals. tinycld/books/lib/tax-messages.ts copies them;
// tests/tax-messages.test.ts fails when this wording drifts.
const (
	msgExemptionReasonRequired = "Choose an exemption reason."
	msgDefaultTaxMissing       = "The default sales tax does not exist."
	msgDefaultTaxInactive      = "The default sales tax is inactive."
)

// activeSubCustomersMessage names how many active sub-customers keep a
// customer from being made inactive.
func activeSubCustomersMessage(n int) string {
	if n == 1 {
		return "This customer has 1 active sub-customer."
	}
	return fmt.Sprintf("This customer has %d active sub-customers.", n)
}

// Every customer guard reads other customers (the parent, sub-customers,
// siblings) inside serialized, so no other customer write can commit between
// the check and the write it allows.
func registerCustomerGuard(app core.App) {
	bindSerializedGuard(app, "books_customers", func(tx core.App, stored, r *core.Record) error {
		if stored == nil {
			ensureRecordID(r)
		}
		if err := validateCustomer(tx, stored, r); err != nil {
			return err
		}
		if stored == nil {
			return nil
		}
		return checkCustomerInactive(tx, stored, r)
	})
	// Bound after the guard, so it runs inside the guard's transaction (e.App is
	// the transaction there) and after the write it wraps.
	app.OnRecordUpdate("books_customers").BindFunc(func(e *core.RecordEvent) error {
		if err := e.Next(); err != nil {
			return err
		}
		return rekeySubCustomers(e.App, e.Record)
	})
	app.OnRecordDelete("books_customers").BindFunc(func(e *core.RecordEvent) error {
		return serialized(e, func(tx core.App) error {
			subs, err := tx.CountRecords("books_customers", dbx.HashExp{"parent": e.Record.Id})
			if err != nil {
				return err
			}
			if subs > 0 {
				return refuse(msgDeleteHasSubs)
			}
			// Any sales document or payment, draft or posted, keeps its
			// customer: invoices first, then sales receipts, then credit memos,
			// then refund receipts, then estimates, then payments, then deposit
			// lines, all before the journal lines, so a customer on a posted
			// document gets that document's text.
			for _, kind := range []salesDocKind{invoiceKind, salesReceiptKind, creditMemoKind, refundReceiptKind, estimateKind} {
				docs, err := tx.CountRecords(kind.Collection, dbx.HashExp{"customer": e.Record.Id})
				if err != nil {
					return err
				}
				if docs > 0 {
					return refuseNamed(kind.Msgs.CustomerOnDocs, e.Record.GetString("display_name"))
				}
			}
			payments, err := tx.CountRecords(paymentsCollection, dbx.HashExp{"customer": e.Record.Id})
			if err != nil {
				return err
			}
			if payments > 0 {
				return refuseNamed(msgCustomerOnPayments, e.Record.GetString("display_name"))
			}
			if err := refusePartyOnDeposits(tx, "customer", e.Record); err != nil {
				return err
			}
			return refusePartyOnLines(tx, "customer", e.Record)
		})
	})
}

// validateCustomer stores the display name trimmed, then checks the parent,
// both addresses, the name among the customer's siblings and the code
// (record_codes.go), and sets the sort key. stored is the record before an update, nil on a create.
func validateCustomer(app core.App, stored, r *core.Record) error {
	name := strings.TrimSpace(r.GetString("display_name"))
	r.Set("display_name", name)
	if err := validateCustomerParent(app, stored, r); err != nil {
		return err
	}
	for _, field := range []string{"billing_address", "shipping_address"} {
		if !isAddress(r.Get(field)) {
			return refuseField(field, msgAddressShape)
		}
	}
	if err := validateCustomerTax(app, stored, r); err != nil {
		return err
	}
	if err := validateSiblingName(app, stored, r, name); err != nil {
		return err
	}
	if err := validateRecordCode(app, customerCode, stored, r); err != nil {
		return err
	}
	key, err := customerSortKey(app, r)
	if err != nil {
		return err
	}
	r.Set("sort_key", key)
	return nil
}

// validateCustomerTax checks an exempt customer's reason and a default sales
// tax the write sets or changes (a customer keeps a default that became
// inactive after it was saved). The form hides the reason for a taxable
// customer and the default for an exempt one, but their values stay stored and
// are not checked or cleared here: Books refuses rather than restores, and the
// invoice unit ignores the default of an exempt customer. stored is the record
// before an update, nil on a create.
func validateCustomerTax(app core.App, stored, r *core.Record) error {
	if r.GetBool("tax_exempt") && r.GetString("exemption_reason") == "" {
		return refuseField("exemption_reason", msgExemptionReasonRequired)
	}
	taxID := r.GetString("default_tax_rate")
	if taxID == "" || (stored != nil && stored.GetString("default_tax_rate") == taxID) {
		return nil
	}
	tax, err := app.FindRecordById("books_tax_rates", taxID)
	if errors.Is(err, sql.ErrNoRows) {
		return refuseField("default_tax_rate", msgDefaultTaxMissing)
	}
	if err != nil {
		return fmt.Errorf("books: read the default sales tax: %w", err)
	}
	if tax.GetBool("inactive") {
		return refuseField("default_tax_rate", msgDefaultTaxInactive)
	}
	return nil
}

// validateSiblingName sets name_key, overwriting whatever the request sent,
// and refuses a name whose key a sibling (a customer with the same parent;
// top-level customers of a book share the empty parent) already has. The
// lookup runs on the unique (parent, name_key, book) index, which is the
// backstop for it. stored is the record before an update, nil on a create.
func validateSiblingName(app core.App, stored, r *core.Record, name string) error {
	key := nameKey(name)
	r.Set("name_key", key)
	parentID := r.GetString("parent")
	if stored != nil && stored.GetString("name_key") == key && stored.GetString("parent") == parentID {
		return nil
	}
	taken, err := nameKeyTaken(app, "books_customers", key, r.Id,
		dbx.HashExp{"parent": parentID, bookField: r.GetString(bookField)})
	if err != nil {
		return fmt.Errorf("books: look up sibling customer names: %w", err)
	}
	if taken {
		return refuseField("display_name", msgDuplicateName, name)
	}
	return nil
}

// validateCustomerParent keeps sub-customers one level deep and keeps every
// active sub-customer under an active parent: the parent is an existing
// top-level customer other than r, a customer with sub-customers stays
// top-level, and an active customer gets no inactive parent. stored is the
// record before an update, nil on a create.
func validateCustomerParent(app core.App, stored, r *core.Record) error {
	parentID := r.GetString("parent")
	if parentID == "" {
		return nil
	}
	if parentID == r.Id {
		return refuseField("parent", msgParentSelf)
	}
	parent, err := app.FindRecordById("books_customers", parentID)
	if errors.Is(err, sql.ErrNoRows) {
		return refuseField("parent", msgParentMissing)
	}
	if err != nil {
		return fmt.Errorf("books: read the parent customer: %w", err)
	}
	if parent.GetString("parent") != "" {
		return refuseField("parent", msgParentNotTopLevel)
	}
	if r.Id != "" {
		subs, err := app.CountRecords("books_customers", dbx.HashExp{"parent": r.Id})
		if err != nil {
			return err
		}
		if subs > 0 {
			return refuseField("parent", msgParentLocked)
		}
	}
	if r.GetBool("inactive") || !parent.GetBool("inactive") {
		return nil
	}
	// Only Make active keeps the parent it had: the parent is not what the
	// person picked, so the refusal names no field. A write that also moves
	// the customer is refused on the parent picked.
	if stored != nil && stored.GetBool("inactive") && stored.GetString("parent") == parentID {
		return refuse(msgParentActiveFirst)
	}
	return refuseField("parent", msgParentInactive)
}

// checkCustomerInactive refuses to make a customer inactive while any of its
// sub-customers is active. validateCustomerParent refuses the other way in:
// an active customer created, moved or made active under an inactive parent.
func checkCustomerInactive(app core.App, stored, next *core.Record) error {
	if stored.GetBool("inactive") || !next.GetBool("inactive") {
		return nil
	}
	active, err := app.CountRecords("books_customers", dbx.HashExp{"parent": next.Id, "inactive": false})
	if err != nil {
		return err
	}
	if active > 0 {
		return refuse("%s", activeSubCustomersMessage(int(active)))
	}
	return nil
}
