package books

import (
	"errors"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
	"github.com/pocketbase/dbx"
	validation "github.com/pocketbase/ozzo-validation/v4"
)

// newCustomer saves a customer through the app, so the guards bound on it
// run, and returns what they said.
func newCustomer(app core.App, fields map[string]any) (*core.Record, error) {
	return saveNew(app, "books_customers", fields)
}

func mkCustomer(t testing.TB, app core.App, name, parent string) *core.Record {
	t.Helper()
	r, err := newCustomer(app, map[string]any{"display_name": name, "parent": parent})
	if err != nil {
		t.Fatalf("save customer %q: %v", name, err)
	}
	return r
}

func setCustomer(t testing.TB, app core.App, id string, fields map[string]any) error {
	t.Helper()
	return setFields(t, app, "books_customers", id, fields)
}

func apiErrorOf(t testing.TB, err error) *router.ApiError {
	t.Helper()
	if err == nil {
		t.Fatal("expected a refusal, got none")
	}
	var apiErr *router.ApiError
	if !errors.As(err, &apiErr) {
		t.Fatalf("refusal %v (%T) is not an ApiError", err, err)
	}
	return apiErr
}

// sameText compares two refusal texts exactly. PocketBase sentenizes an
// ApiError's message and each field message (a final period is added), so a
// message constant without its period does not match what the client gets.
func sameText(got, want string) bool {
	return got == want
}

// requireFieldRefusal asserts a 400 whose data names field, with the message
// on both the refusal and the field, so the client maps it to that field.
func requireFieldRefusal(t testing.TB, err error, field, want string) {
	t.Helper()
	apiErr := apiErrorOf(t, err)
	if apiErr.Status != http.StatusBadRequest {
		t.Errorf("status = %d, want 400", apiErr.Status)
	}
	if !sameText(apiErr.Message, want) {
		t.Errorf("message = %q, want %q", apiErr.Message, want)
	}
	item, ok := apiErr.Data[field].(map[string]any)
	if !ok {
		t.Fatalf("refusal data %v names no field %q", apiErr.Data, field)
	}
	if msg, _ := item["message"].(string); !sameText(msg, want) {
		t.Errorf("field %q message = %q, want %q", field, msg, want)
	}
}

// requireMessageOnlyRefusal asserts a 400 with the message and no field, so
// the client shows it as a form-level error.
func requireMessageOnlyRefusal(t testing.TB, err error, want string) {
	t.Helper()
	apiErr := apiErrorOf(t, err)
	if !sameText(apiErr.Message, want) {
		t.Errorf("message = %q, want %q", apiErr.Message, want)
	}
	if len(apiErr.Data) != 0 {
		t.Errorf("refusal data = %v, want no field", apiErr.Data)
	}
}

func validAddress() map[string]any {
	return map[string]any{
		"line1": "1450 Waterfront Avenue", "line2": "Suite 300", "city": "Seattle",
		"region": "WA", "postal_code": "98101", "country": "United States",
	}
}

func TestCustomer_DisplayNameIsStoredTrimmed(t *testing.T) {
	app := newGuardedApp(t)
	r := mkCustomer(t, app, "  Acme  ", "")
	if got := reload(t, app, "books_customers", r.Id).GetString("display_name"); got != "Acme" {
		t.Fatalf("display_name = %q, want %q", got, "Acme")
	}
}

func TestCustomer_DuplicateTopLevelNameIsRefused(t *testing.T) {
	app := newGuardedApp(t)
	mkCustomer(t, app, "  Acme  ", "")
	_, err := newCustomer(app, map[string]any{"display_name": "acme"})
	requireFieldRefusal(t, err, "display_name", "A customer named “acme” already exists here.")
	if got := fmt.Sprintf(msgDuplicateName, "acme"); got != "A customer named “acme” already exists here." {
		t.Errorf("msgDuplicateName gives %q", got)
	}
}

// SQLite's NOCASE folds ASCII letters only; the guard folds every letter.
func TestCustomer_DuplicateNameFoldsNonASCIILetters(t *testing.T) {
	app := newGuardedApp(t)
	mkCustomer(t, app, "Ärzte", "")
	_, err := newCustomer(app, map[string]any{"display_name": "ärzte"})
	requireFieldRefusal(t, err, "display_name", "A customer named “ärzte” already exists here.")
}

func TestCustomer_SameNameUnderADifferentParentIsAllowed(t *testing.T) {
	app := newGuardedApp(t)
	harbor := mkCustomer(t, app, "Harborview", "")
	north := mkCustomer(t, app, "Northwind", "")
	mkCustomer(t, app, "Kitchen", harbor.Id)
	if _, err := newCustomer(app, map[string]any{"display_name": "kitchen", "parent": north.Id}); err != nil {
		t.Fatalf("a Kitchen under another parent was refused: %v", err)
	}
	_, err := newCustomer(app, map[string]any{"display_name": "KITCHEN", "parent": harbor.Id})
	requireFieldRefusal(t, err, "display_name", "A customer named “KITCHEN” already exists here.")
}

// The name is unique among siblings only: a top-level customer and a
// sub-customer of another customer may share it.
func TestCustomer_NameIsCheckedAmongSiblingsOnly(t *testing.T) {
	app := newGuardedApp(t)
	mkCustomer(t, app, "Acme", "")
	harbor := mkCustomer(t, app, "Harborview", "")
	if _, err := newCustomer(app, map[string]any{"display_name": "Acme", "parent": harbor.Id}); err != nil {
		t.Fatalf("a sub-customer named like a top-level customer was refused: %v", err)
	}
}

func TestCustomer_MissingParentIsRefused(t *testing.T) {
	app := newGuardedApp(t)
	_, err := newCustomer(app, map[string]any{"display_name": "Orphan", "parent": "noparent0000001"})
	requireFieldRefusal(t, err, "parent", msgParentMissing)
}

func TestCustomer_ParentMustBeTopLevel(t *testing.T) {
	app := newGuardedApp(t)
	top := mkCustomer(t, app, "Harborview", "")
	sub := mkCustomer(t, app, "Kitchen", top.Id)
	_, err := newCustomer(app, map[string]any{"display_name": "Pantry", "parent": sub.Id})
	requireFieldRefusal(t, err, "parent", msgParentNotTopLevel)
}

func TestCustomer_CannotBeItsOwnParent(t *testing.T) {
	app := newGuardedApp(t)
	r := mkCustomer(t, app, "Harborview", "")
	requireFieldRefusal(t, setCustomer(t, app, r.Id, map[string]any{"parent": r.Id}), "parent", msgParentSelf)
}

func TestCustomer_ACustomerWithSubCustomersGetsNoParent(t *testing.T) {
	app := newGuardedApp(t)
	top := mkCustomer(t, app, "Harborview", "")
	mkCustomer(t, app, "Kitchen", top.Id)
	other := mkCustomer(t, app, "Northwind", "")
	requireFieldRefusal(t, setCustomer(t, app, top.Id, map[string]any{"parent": other.Id}), "parent", msgParentLocked)
}

// mkInactiveCustomer saves a top-level customer, then makes it inactive.
func mkInactiveCustomer(t testing.TB, app core.App, name string) *core.Record {
	t.Helper()
	r := mkCustomer(t, app, name, "")
	if err := setCustomer(t, app, r.Id, map[string]any{"inactive": true}); err != nil {
		t.Fatalf("make %q inactive: %v", name, err)
	}
	return r
}

func TestCustomer_ActiveCustomerCannotBeCreatedUnderAnInactiveParent(t *testing.T) {
	app := newGuardedApp(t)
	closed := mkInactiveCustomer(t, app, "Harborview")
	_, err := newCustomer(app, map[string]any{"display_name": "Kitchen", "parent": closed.Id})
	requireFieldRefusal(t, err, "parent", msgParentInactive)
	if msgParentInactive != "The parent customer is inactive." {
		t.Errorf("msgParentInactive = %q", msgParentInactive)
	}
	if n, _ := app.CountRecords("books_customers"); n != 1 {
		t.Errorf("%d customers after the refusal, want 1", n)
	}
}

func TestCustomer_ActiveCustomerCannotMoveUnderAnInactiveParent(t *testing.T) {
	app := newGuardedApp(t)
	closed := mkInactiveCustomer(t, app, "Harborview")
	kitchen := mkCustomer(t, app, "Kitchen", "")
	err := setCustomer(t, app, kitchen.Id, map[string]any{"parent": closed.Id})
	requireFieldRefusal(t, err, "parent", msgParentInactive)
	if got := reload(t, app, "books_customers", kitchen.Id).GetString("parent"); got != "" {
		t.Errorf("parent = %q after the refusal, want none", got)
	}
}

func TestCustomer_InactiveCustomerMayBeCreatedUnderAnInactiveParent(t *testing.T) {
	app := newGuardedApp(t)
	closed := mkInactiveCustomer(t, app, "Harborview")
	if _, err := newCustomer(app, map[string]any{
		"display_name": "Kitchen", "parent": closed.Id, "inactive": true,
	}); err != nil {
		t.Fatalf("an inactive sub-customer under an inactive parent was refused: %v", err)
	}
}

func TestCustomer_MakeActiveWaitsForAnActiveParent(t *testing.T) {
	app := newGuardedApp(t)
	top := mkCustomer(t, app, "Harborview", "")
	kitchen := mkCustomer(t, app, "Kitchen", top.Id)
	if err := setCustomer(t, app, kitchen.Id, map[string]any{"inactive": true}); err != nil {
		t.Fatalf("make Kitchen inactive: %v", err)
	}
	if err := setCustomer(t, app, top.Id, map[string]any{"inactive": true}); err != nil {
		t.Fatalf("make Harborview inactive: %v", err)
	}

	err := setCustomer(t, app, kitchen.Id, map[string]any{"inactive": false})
	requireMessageOnlyRefusal(t, err, msgParentActiveFirst)
	if msgParentActiveFirst != "Make the parent customer active first." {
		t.Errorf("msgParentActiveFirst = %q", msgParentActiveFirst)
	}
	if !reload(t, app, "books_customers", kitchen.Id).GetBool("inactive") {
		t.Fatal("Kitchen was made active under an inactive parent")
	}

	if err := setCustomer(t, app, top.Id, map[string]any{"inactive": false}); err != nil {
		t.Fatalf("make Harborview active: %v", err)
	}
	if err := setCustomer(t, app, kitchen.Id, map[string]any{"inactive": false}); err != nil {
		t.Fatalf("make Kitchen active under an active parent: %v", err)
	}
	if reload(t, app, "books_customers", kitchen.Id).GetBool("inactive") {
		t.Fatal("Kitchen is still inactive")
	}
}

func TestCustomer_AddressShapeIsChecked(t *testing.T) {
	bad := map[string]func() map[string]any{
		"an unknown key": func() map[string]any {
			a := validAddress()
			a["county"] = "King"
			return a
		},
		"a non-string value": func() map[string]any {
			a := validAddress()
			a["postal_code"] = 98101
			return a
		},
		"a 201-character city": func() map[string]any {
			a := validAddress()
			a["city"] = strings.Repeat("x", 201)
			return a
		},
	}
	for _, field := range []string{"billing_address", "shipping_address"} {
		for name, address := range bad {
			t.Run(field+"/"+name, func(t *testing.T) {
				app := newGuardedApp(t)
				_, err := newCustomer(app, map[string]any{"display_name": "Acme", field: address()})
				requireFieldRefusal(t, err, field, msgAddressShape)
			})
		}
	}
}

func TestCustomer_NullAndWellFormedAddressesAreAccepted(t *testing.T) {
	app := newGuardedApp(t)
	if _, err := newCustomer(app, map[string]any{
		"display_name": "Acme", "billing_address": nil, "shipping_address": nil,
	}); err != nil {
		t.Fatalf("null addresses were refused: %v", err)
	}
	if _, err := newCustomer(app, map[string]any{
		"display_name": "Harborview", "billing_address": validAddress(), "shipping_address": validAddress(),
	}); err != nil {
		t.Fatalf("well-formed addresses were refused: %v", err)
	}
}

// An address part is counted in characters (code points), not bytes: 200
// four-byte characters fit, in all six parts of both addresses at once.
func TestCustomer_AddressPartsAreCountedInCharacters(t *testing.T) {
	emoji := func(n int) string { return strings.Repeat("😀", n) }
	full := func() map[string]any {
		a := map[string]any{}
		for _, key := range addressParts {
			a[key] = emoji(200)
		}
		return a
	}
	t.Run("200 in every part is accepted", func(t *testing.T) {
		app := newGuardedApp(t)
		r, err := newCustomer(app, map[string]any{
			"display_name": "Acme", "billing_address": full(), "shipping_address": full(),
		})
		if err != nil {
			t.Fatalf("six parts of 200 emoji were refused: %v", err)
		}
		stored := reload(t, app, "books_customers", r.Id)
		for _, field := range []string{"billing_address", "shipping_address"} {
			var got map[string]string
			if err := stored.UnmarshalJSONField(field, &got); err != nil {
				t.Fatalf("read %s: %v", field, err)
			}
			if got["country"] != emoji(200) {
				t.Errorf("%s country was not stored whole", field)
			}
		}
	})
	for _, field := range []string{"billing_address", "shipping_address"} {
		t.Run(field+"/201 is refused", func(t *testing.T) {
			app := newGuardedApp(t)
			a := validAddress()
			a["city"] = emoji(201)
			_, err := newCustomer(app, map[string]any{"display_name": "Acme", field: a})
			requireFieldRefusal(t, err, field, msgAddressShape)
		})
	}
}

// A sub-customer blocks the delete whether it is active or not; the parent
// deletes once it has none.
func TestCustomer_DeleteIsRefusedWhileSubCustomersExist(t *testing.T) {
	app := newGuardedApp(t)
	top := mkCustomer(t, app, "Harborview", "")
	sub := mkCustomer(t, app, "Kitchen", top.Id)
	requireMessageOnlyRefusal(t, app.Delete(reload(t, app, "books_customers", top.Id)), msgDeleteHasSubs)

	if err := setCustomer(t, app, sub.Id, map[string]any{"inactive": true}); err != nil {
		t.Fatalf("make the sub-customer inactive: %v", err)
	}
	requireMessageOnlyRefusal(t, app.Delete(reload(t, app, "books_customers", top.Id)), msgDeleteHasSubs)

	if err := app.Delete(reload(t, app, "books_customers", sub.Id)); err != nil {
		t.Fatalf("delete the sub-customer: %v", err)
	}
	if err := app.Delete(reload(t, app, "books_customers", top.Id)); err != nil {
		t.Fatalf("delete a customer with no sub-customers: %v", err)
	}
}

func TestCustomer_MakeInactiveWaitsForActiveSubCustomers(t *testing.T) {
	app := newGuardedApp(t)
	top := mkCustomer(t, app, "Harborview", "")
	kitchen := mkCustomer(t, app, "Kitchen", top.Id)
	events := mkCustomer(t, app, "Events", top.Id)

	err := setCustomer(t, app, top.Id, map[string]any{"inactive": true})
	requireMessageOnlyRefusal(t, err, "This customer has 2 active sub-customers.")
	if got := activeSubCustomersMessage(2); got != "This customer has 2 active sub-customers." {
		t.Errorf("activeSubCustomersMessage(2) = %q", got)
	}

	if err := setCustomer(t, app, kitchen.Id, map[string]any{"inactive": true}); err != nil {
		t.Fatalf("make Kitchen inactive: %v", err)
	}
	err = setCustomer(t, app, top.Id, map[string]any{"inactive": true})
	requireMessageOnlyRefusal(t, err, "This customer has 1 active sub-customer.")
	if got := activeSubCustomersMessage(1); got != "This customer has 1 active sub-customer." {
		t.Errorf("activeSubCustomersMessage(1) = %q", got)
	}

	if err := setCustomer(t, app, events.Id, map[string]any{"inactive": true}); err != nil {
		t.Fatalf("make Events inactive: %v", err)
	}
	if err := setCustomer(t, app, top.Id, map[string]any{"inactive": true}); err != nil {
		t.Fatalf("make inactive with every sub-customer inactive: %v", err)
	}
	if !reload(t, app, "books_customers", top.Id).GetBool("inactive") {
		t.Fatal("the customer is still active")
	}
}

// A read-only Books member reads customers and writes none; a user with no
// Books level does not see them. The bookkeeper's create is the positive
// control: the refusals below are the rules, not a broken request.
func TestCustomerRules_ByLevel(t *testing.T) {
	runRulesByLevel(t, "books_customers", "customer")
}

// rawCustomer saves a customer with no hook and no validation, so only the
// schema (the unique index) can refuse it.
func rawCustomer(t testing.TB, app core.App, fields map[string]any) error {
	t.Helper()
	return rawSave(t, app, "books_customers", fields)
}

// The unique index on (parent, name_key) is the backstop for the guard: a
// duplicate key saved with no hook and no validation still cannot land. The
// index is on the key, not the display name, so it is the key that collides.
func TestCustomerSchema_SiblingNameKeysAreUniqueWithoutTheGuard(t *testing.T) {
	t.Run("the same name_key under one parent is refused", func(t *testing.T) {
		app := newBooksApp(t)
		parent := map[string]any{"id": "harborview00001", "display_name": "Harborview", "name_key": "harborview", "code": "HV"}
		if err := rawCustomer(t, app, parent); err != nil {
			t.Fatalf("save the parent: %v", err)
		}
		if err := rawCustomer(t, app, map[string]any{
			"display_name": "Kitchen", "parent": "harborview00001", "name_key": "kitchen", "code": "KI",
		}); err != nil {
			t.Fatalf("save the first sub-customer: %v", err)
		}
		err := rawCustomer(t, app, map[string]any{
			"display_name": "Pantry", "parent": "harborview00001", "name_key": "kitchen", "code": "PA",
		})
		if err == nil {
			t.Fatal("a second sub-customer with name_key kitchen was stored")
		}
		// PocketBase turns a unique index failure into validation errors on the
		// index's columns (validators.NormalizeUniqueIndexError), SaveNoValidate
		// included, so the index shows as name_key coded validation_not_unique.
		var errs validation.Errors
		if !errors.As(err, &errs) {
			t.Fatalf("the duplicate key was refused by %v (%T), not by a unique index", err, err)
		}
		keyErr, ok := errs["name_key"].(validation.Error)
		if !ok || keyErr.Code() != "validation_not_unique" {
			t.Fatalf("the duplicate key was refused by %v, not by a unique index on name_key", err)
		}
	})
	t.Run("the same display name with different keys is accepted", func(t *testing.T) {
		app := newBooksApp(t)
		parent := map[string]any{"id": "harborview00001", "display_name": "Harborview", "name_key": "harborview", "code": "HV"}
		if err := rawCustomer(t, app, parent); err != nil {
			t.Fatalf("save the parent: %v", err)
		}
		for _, key := range []string{"kitchen-1", "kitchen-2"} {
			if err := rawCustomer(t, app, map[string]any{
				"display_name": "Kitchen", "parent": "harborview00001", "name_key": key, "code": strings.ToUpper(key),
			}); err != nil {
				t.Fatalf("a Kitchen with name_key %q was refused: %v", key, err)
			}
		}
		if n, _ := app.CountRecords("books_customers", dbx.HashExp{"parent": "harborview00001"}); n != 2 {
			t.Fatalf("%d sub-customers stored, want 2", n)
		}
	})
}

// "Ärzte" composed (NFC, one U+00C4) and decomposed (NFD, "A" + U+0308) is
// the same name: the guard compares NFC-normalized keys.
func TestCustomer_DuplicateNameIsTheSameHoweverItIsComposed(t *testing.T) {
	app := newGuardedApp(t)
	mkCustomer(t, app, "Ärzte", "")
	_, err := newCustomer(app, map[string]any{"display_name": "  Ärzte "})
	requireFieldRefusal(t, err, "display_name", "A customer named “Ärzte” already exists here.")
	if n, _ := app.CountRecords("books_customers"); n != 1 {
		t.Errorf("%d customers after the refusal, want 1", n)
	}
}

// The stored key is the trimmed name, NFC-normalized and case-folded.
func TestCustomer_NameKeyIsStoredNormalizedAndFolded(t *testing.T) {
	app := newGuardedApp(t)
	r := mkCustomer(t, app, "  Ärzte  ", "")
	if got, want := reload(t, app, "books_customers", r.Id).GetString("name_key"), "ärzte"; got != want {
		t.Fatalf("name_key = %q (% x), want %q (% x)", got, got, want, want)
	}
}

// A write that both moves a sub-customer to another inactive parent and makes
// it active is a move: it is refused on the parent picked, and nothing changes.
func TestCustomer_MoveAndMakeActiveUnderAnInactiveParentIsRefusedOnParent(t *testing.T) {
	app := newGuardedApp(t)
	p1 := mkCustomer(t, app, "Harborview", "")
	p2 := mkCustomer(t, app, "Northwind", "")
	kitchen := mkCustomer(t, app, "Kitchen", p1.Id)
	for _, r := range []*core.Record{kitchen, p1, p2} {
		if err := setCustomer(t, app, r.Id, map[string]any{"inactive": true}); err != nil {
			t.Fatalf("make %s inactive: %v", r.GetString("display_name"), err)
		}
	}

	err := setCustomer(t, app, kitchen.Id, map[string]any{"parent": p2.Id, "inactive": false})
	requireFieldRefusal(t, err, "parent", msgParentInactive)
	stored := reload(t, app, "books_customers", kitchen.Id)
	if got := stored.GetString("parent"); got != p1.Id {
		t.Errorf("parent = %q after the refusal, want %q", got, p1.Id)
	}
	if !stored.GetBool("inactive") {
		t.Error("Kitchen was made active by the refused write")
	}
}

// name_key is the guard's own column: a reader sees the display name, never
// the key, in a view or a list response.
func TestCustomerRules_NameKeyIsHidden(t *testing.T) {
	requireNameKeyHidden(t, "books_customers", func(t testing.TB, app core.App) *core.Record {
		return mkCustomer(t, app, "Harborview", "")
	})
}

// The key is canonical caseless: NFC(cherokeeUpper(Fold(NFD(name)))). NFD
// splits "ǰ" (U+01F0) into "j" + U+030C and orders the dot below before the
// caron, so the fold sees one order, and NFC after the fold keeps the key
// short. Written as ǰ + dot below, or as J + caron + dot below, the name is
// the same.
func TestCustomer_DuplicateNameUsesCanonicalCaselessMatching(t *testing.T) {
	app := newGuardedApp(t)
	const composed = "ǰ̣"
	const decomposedUpper = "J̣̌"
	mkCustomer(t, app, composed, "")
	_, err := newCustomer(app, map[string]any{"display_name": " " + decomposedUpper + " "})
	requireFieldRefusal(t, err, "display_name", "A customer named “"+decomposedUpper+"” already exists here.")
	if n, _ := app.CountRecords("books_customers"); n != 1 {
		t.Errorf("%d customers after the refusal, want 1", n)
	}
}

// A rename runs the sibling check: a sub-customer renamed to a sibling's name
// in another case is refused, and the stored name does not change.
func TestCustomer_RenameToASiblingNameIsRefused(t *testing.T) {
	app := newGuardedApp(t)
	top := mkCustomer(t, app, "Harborview", "")
	kitchen := mkCustomer(t, app, "Kitchen", top.Id)
	mkCustomer(t, app, "Pantry", top.Id)

	err := setCustomer(t, app, kitchen.Id, map[string]any{"display_name": "PANTRY"})
	requireFieldRefusal(t, err, "display_name", "A customer named “PANTRY” already exists here.")
	if got := reload(t, app, "books_customers", kitchen.Id).GetString("display_name"); got != "Kitchen" {
		t.Errorf("display_name = %q after the refusal, want %q", got, "Kitchen")
	}
}

// A move runs the sibling check under the new parent, even when the name
// itself does not change.
func TestCustomer_MoveUnderAParentWithASiblingOfTheSameNameIsRefused(t *testing.T) {
	for _, from := range []string{"top level", "under P1"} {
		t.Run(from, func(t *testing.T) {
			app := newGuardedApp(t)
			p1 := mkCustomer(t, app, "Harborview", "")
			p2 := mkCustomer(t, app, "Northwind", "")
			mkCustomer(t, app, "kitchen", p2.Id)
			parent := ""
			if from == "under P1" {
				parent = p1.Id
			}
			kitchen := mkCustomer(t, app, "Kitchen", parent)

			err := setCustomer(t, app, kitchen.Id, map[string]any{"parent": p2.Id})
			requireFieldRefusal(t, err, "display_name", "A customer named “Kitchen” already exists here.")
			if got := reload(t, app, "books_customers", kitchen.Id).GetString("parent"); got != parent {
				t.Errorf("parent = %q after the refusal, want %q", got, parent)
			}
		})
	}
}

// A customer does not collide with itself: a rename that changes only the
// case keeps the key and the parent, and is stored.
func TestCustomer_RenameThatChangesOnlyTheCaseIsAccepted(t *testing.T) {
	app := newGuardedApp(t)
	acme := mkCustomer(t, app, "Acme", "")
	if err := setCustomer(t, app, acme.Id, map[string]any{"display_name": "ACME"}); err != nil {
		t.Fatalf("renaming Acme to ACME was refused: %v", err)
	}
	if got := reload(t, app, "books_customers", acme.Id).GetString("display_name"); got != "ACME" {
		t.Errorf("display_name = %q, want %q", got, "ACME")
	}
}

// name_key belongs to the guard: whatever a create or an update sends for
// it, the stored key is the folded display name.
func TestCustomer_GuardAlwaysOverwritesNameKey(t *testing.T) {
	app := newGuardedApp(t)
	r, err := newCustomer(app, map[string]any{"display_name": "Harborview", "name_key": "bogus"})
	if err != nil {
		t.Fatalf("save a customer that sent a name_key: %v", err)
	}
	if got := reload(t, app, "books_customers", r.Id).GetString("name_key"); got != "harborview" {
		t.Errorf("name_key after create = %q, want %q", got, "harborview")
	}

	if err := setCustomer(t, app, r.Id, map[string]any{"display_name": "Harborview", "name_key": "bogus"}); err != nil {
		t.Fatalf("update a customer that sent a name_key: %v", err)
	}
	if got := reload(t, app, "books_customers", r.Id).GetString("name_key"); got != "harborview" {
		t.Errorf("name_key after update = %q, want %q", got, "harborview")
	}
}

// CaseFolding.txt folds Cherokee lowercase to uppercase, so an uppercase
// letter and its lowercase are one name whichever is saved first. x/text's
// Fold swaps Cherokee case instead, which gives the two different keys. The
// pairs hold both ends of each lowercase range: U+AB70-U+ABBF (uppercase
// U+13A0-U+13EF) and U+13F8-U+13FD (uppercase U+13F0-U+13F5).
func TestCustomer_DuplicateNameFoldsCherokee(t *testing.T) {
	pairs := [][2]string{
		{"\u13E3", "\uABB3"},
		{"\u13A0", "\uAB70"},
		{"\u13EF", "\uABBF"},
		{"\u13F0", "\u13F8"},
		{"\u13F5", "\u13FD"},
	}
	for _, pair := range pairs {
		upper, lower := pair[0], pair[1]
		for _, order := range [][2]string{{upper, lower}, {lower, upper}} {
			t.Run(fmt.Sprintf("%U then %U", []rune(order[0])[0], []rune(order[1])[0]), func(t *testing.T) {
				app := newGuardedApp(t)
				mkCustomer(t, app, order[0], "")
				_, err := newCustomer(app, map[string]any{"display_name": order[1]})
				requireFieldRefusal(t, err, "display_name", "A customer named \u201C"+order[1]+"\u201D already exists here.")
				if n, _ := app.CountRecords("books_customers"); n != 1 {
					t.Errorf("%d customers after the refusal, want 1", n)
				}
			})
		}
	}
}

// Unicode D145: U+1FBC U+0308 (capital alpha with prosgegrammeni, then a
// diaeresis) folds to alpha + diaeresis + iota only after NFD moves the
// diaeresis next to the alpha; without NFD the fold gives alpha + U+03CA
// (iota with diaeresis). U+0391 U+0308 U+0399 folds to alpha + diaeresis +
// iota, so only the NFD-first key makes the two the same name.
func TestCustomer_DuplicateNameDecomposesBeforeFolding(t *testing.T) {
	app := newGuardedApp(t)
	const prosgegrammeni = "\u1FBC\u0308"
	const capitalIota = "\u0391\u0308\u0399"
	mkCustomer(t, app, prosgegrammeni, "")
	_, err := newCustomer(app, map[string]any{"display_name": capitalIota})
	requireFieldRefusal(t, err, "display_name", "A customer named \u201C"+capitalIota+"\u201D already exists here.")
	if n, _ := app.CountRecords("books_customers"); n != 1 {
		t.Errorf("%d customers after the refusal, want 1", n)
	}
}

// An exempt customer needs a reason; a default sales tax is checked when it
// changes. Hidden values stay stored: Books refuses rather than restores, and
// the invoice unit ignores the default of an exempt customer.
func TestCustomer_TaxChecks(t *testing.T) {
	app := newGuardedApp(t)
	agency := mkTaxAgency(t, app, "Colorado DOR", mkLiabilityAccount(t, app, "Sales tax payable"))
	state := mkTaxRate(t, app, "Colorado state", 29000, agency)
	city := mkTaxRate(t, app, "Denver city", 48100, agency)
	combined := mkTaxGroup(t, app, "Denver combined", state, city)
	retired := mkTaxRate(t, app, "Retired rate", 35000, agency)
	if err := setTaxRate(t, app, retired.Id, map[string]any{"inactive": true}); err != nil {
		t.Fatalf("make Retired rate inactive: %v", err)
	}

	t.Run("exempt with no reason", func(t *testing.T) {
		_, err := newCustomer(app, map[string]any{"display_name": "No reason", "tax_exempt": true})
		requireFieldRefusal(t, err, "exemption_reason", "Choose an exemption reason.")
	})
	t.Run("exempt for resale", func(t *testing.T) {
		r, err := newCustomer(app, map[string]any{"display_name": "Reseller", "tax_exempt": true, "exemption_reason": "resale"})
		if err != nil {
			t.Fatalf("an exempt customer with a reason was refused: %v", err)
		}
		stored := reload(t, app, "books_customers", r.Id)
		if !stored.GetBool("tax_exempt") || stored.GetString("exemption_reason") != "resale" {
			t.Errorf("stored tax_exempt %v, exemption_reason %q", stored.GetBool("tax_exempt"), stored.GetString("exemption_reason"))
		}
		requireFieldRefusal(t, setCustomer(t, app, r.Id, map[string]any{"exemption_reason": ""}),
			"exemption_reason", "Choose an exemption reason.")
	})
	t.Run("a missing default", func(t *testing.T) {
		_, err := newCustomer(app, map[string]any{"display_name": "Missing default", "default_tax_rate": "nosuchrate00001"})
		requireFieldRefusal(t, err, "default_tax_rate", "The default sales tax does not exist.")
	})
	t.Run("an inactive default", func(t *testing.T) {
		_, err := newCustomer(app, map[string]any{"display_name": "Inactive default", "default_tax_rate": retired.Id})
		requireFieldRefusal(t, err, "default_tax_rate", "The default sales tax is inactive.")
		c := mkCustomer(t, app, "Moves to inactive", "")
		requireFieldRefusal(t, setCustomer(t, app, c.Id, map[string]any{"default_tax_rate": retired.Id}),
			"default_tax_rate", "The default sales tax is inactive.")
	})
	t.Run("a group as the default", func(t *testing.T) {
		r, err := newCustomer(app, map[string]any{"display_name": "Denver shop", "default_tax_rate": combined.Id})
		if err != nil {
			t.Fatalf("a customer whose default is a group was refused: %v", err)
		}
		if got := reload(t, app, "books_customers", r.Id).GetString("default_tax_rate"); got != combined.Id {
			t.Errorf("default_tax_rate = %q, want %q", got, combined.Id)
		}
	})
	t.Run("a default that became inactive is kept", func(t *testing.T) {
		boulder := mkTaxRate(t, app, "Boulder city", 38600, agency)
		r, err := newCustomer(app, map[string]any{"display_name": "Boulder shop", "default_tax_rate": boulder.Id})
		if err != nil {
			t.Fatalf("save Boulder shop: %v", err)
		}
		if err := setTaxRate(t, app, boulder.Id, map[string]any{"inactive": true}); err != nil {
			t.Fatalf("make Boulder city inactive: %v", err)
		}
		if err := setCustomer(t, app, r.Id, map[string]any{"display_name": "Boulder shop renamed"}); err != nil {
			t.Fatalf("renaming a customer whose unchanged default is inactive was refused: %v", err)
		}
		stored := reload(t, app, "books_customers", r.Id)
		if stored.GetString("display_name") != "Boulder shop renamed" || stored.GetString("default_tax_rate") != boulder.Id {
			t.Errorf("stored %q with default %q, want the rename with %q kept",
				stored.GetString("display_name"), stored.GetString("default_tax_rate"), boulder.Id)
		}
	})
	t.Run("an exempt customer keeps its stored default", func(t *testing.T) {
		r, err := newCustomer(app, map[string]any{"display_name": "Turns exempt", "default_tax_rate": state.Id})
		if err != nil {
			t.Fatalf("save Turns exempt: %v", err)
		}
		if err := setCustomer(t, app, r.Id, map[string]any{"tax_exempt": true, "exemption_reason": "nonprofit"}); err != nil {
			t.Fatalf("making a customer with a default exempt was refused: %v", err)
		}
		stored := reload(t, app, "books_customers", r.Id)
		if !stored.GetBool("tax_exempt") || stored.GetString("default_tax_rate") != state.Id {
			t.Errorf("stored tax_exempt %v, default %q, want true with %q kept",
				stored.GetBool("tax_exempt"), stored.GetString("default_tax_rate"), state.Id)
		}
	})
	t.Run("a reason outside the ten", func(t *testing.T) {
		_, err := newCustomer(app, map[string]any{"display_name": "Odd reason", "tax_exempt": true, "exemption_reason": "diplomat"})
		requireSchemaRefusal(t, err, "exemption_reason")
	})
	t.Run("the certificate number length", func(t *testing.T) {
		_, err := newCustomer(app, map[string]any{
			"display_name": "Long certificate", "tax_exempt": true, "exemption_reason": "resale",
			"exemption_number": strings.Repeat("7", 101),
		})
		requireSchemaRefusal(t, err, "exemption_number")
		r, err := newCustomer(app, map[string]any{
			"display_name": "Longest certificate", "tax_exempt": true, "exemption_reason": "resale",
			"exemption_number": strings.Repeat("7", 100),
		})
		if err != nil {
			t.Fatalf("a 100-character certificate number was refused: %v", err)
		}
		if got := len(reload(t, app, "books_customers", r.Id).GetString("exemption_number")); got != 100 {
			t.Errorf("exemption_number has %d characters, want 100", got)
		}
	})
}

// Q22: a customer on any invoice, draft or posted, cannot be deleted; the
// invoice check comes before the journal-lines one.
func TestCustomer_DeleteRefusedWhileOnInvoices(t *testing.T) {
	wantOnInvoices := func(name string) string { return name + " is on invoices. Make it inactive instead." }

	t.Run("on a draft invoice", func(t *testing.T) {
		env := newLedgerEnv(t)
		cust := mkCustomer(t, env.app, "Harborview Dental", "")
		mkInvoiceRow(t, env.app, cust, nil)
		requireMessageOnlyRefusal(t, env.app.Delete(reload(t, env.app, "books_customers", cust.Id)),
			wantOnInvoices("Harborview Dental"))
		reload(t, env.app, "books_customers", cust.Id)
	})

	t.Run("on a posted invoice", func(t *testing.T) {
		env := newLedgerEnv(t)
		cust := mkCustomer(t, env.app, "Northwind Traders", "")
		mkInvoiceRow(t, env.app, cust, map[string]any{"status": "posted"})
		requireMessageOnlyRefusal(t, env.app.Delete(reload(t, env.app, "books_customers", cust.Id)),
			wantOnInvoices("Northwind Traders"))
		reload(t, env.app, "books_customers", cust.Id)
	})

	t.Run("on an invoice and on journal lines gets the invoice text", func(t *testing.T) {
		env := newLedgerEnv(t)
		cust := mkCustomer(t, env.app, "Alvarez Family", "")
		mustPartyLine(t, env.app, draftEntry(t, env.app, "2026-08-04"), env.checking, 0, map[string]any{"customer": cust.Id})
		mkInvoiceRow(t, env.app, cust, nil)
		requireMessageOnlyRefusal(t, env.app.Delete(reload(t, env.app, "books_customers", cust.Id)),
			wantOnInvoices("Alvarez Family"))
		reload(t, env.app, "books_customers", cust.Id)
	})

	t.Run("on another customer's invoice only deletes", func(t *testing.T) {
		env := newLedgerEnv(t)
		mkInvoiceRow(t, env.app, mkCustomer(t, env.app, "Billed Customer", ""), nil)
		cust := mkCustomer(t, env.app, "Unused Customer", "")
		if err := env.app.Delete(reload(t, env.app, "books_customers", cust.Id)); err != nil {
			t.Fatalf("delete a customer on no invoice: %v", err)
		}
	})
}

// Q8: a customer has default payment terms, PAYMENT_TERMS keys or none.
func TestCustomer_TermsAreStored(t *testing.T) {
	app := newGuardedApp(t)
	r, err := newCustomer(app, map[string]any{"display_name": "Harborview Dental", "terms": "net_30"})
	if err != nil {
		t.Fatalf("save a customer with Net 30: %v", err)
	}
	if got := reload(t, app, "books_customers", r.Id).GetString("terms"); got != "net_30" {
		t.Errorf("terms = %q, want net_30", got)
	}
	if err := setCustomer(t, app, r.Id, map[string]any{"terms": ""}); err != nil {
		t.Fatalf("clear the terms: %v", err)
	}
	_, err = newCustomer(app, map[string]any{"display_name": "Northwind Traders", "terms": "net_90"})
	requireSchemaRefusal(t, err, "terms")
}

// Spec §3.10: a customer on any sales receipt, draft or posted, cannot be
// deleted. The receipt check comes after the invoice one and before the
// journal-lines one.
func TestCustomer_DeleteRefusedWhileOnSalesReceipts(t *testing.T) {
	wantOnReceipts := func(name string) string { return name + " is on sales receipts. Make it inactive instead." }
	wantOnInvoices := func(name string) string { return name + " is on invoices. Make it inactive instead." }

	t.Run("on a draft sales receipt", func(t *testing.T) {
		re := newReceiptEnv(t)
		cust := mkCustomer(t, re.app, "Old Mill Bakery", "")
		re.mkReceipt(t, map[string]any{"customer": cust.Id})
		requireMessageOnlyRefusal(t, re.app.Delete(reload(t, re.app, "books_customers", cust.Id)),
			wantOnReceipts("Old Mill Bakery"))
		reload(t, re.app, "books_customers", cust.Id)
	})

	t.Run("on a posted sales receipt, so also on journal lines, gets the receipt text", func(t *testing.T) {
		re := newReceiptEnv(t)
		cust := mkCustomer(t, re.app, "Northwind Traders", "")
		r := re.mkReceipt(t, map[string]any{"customer": cust.Id})
		mkReceiptLine(t, re.app, r, 0, item(re.service, 1, 45000, false))
		posted := mustPostReceipt(t, re.app, r.Id, re.users.bookkeeper.Id)
		if n, err := re.app.CountRecords("books_journal_lines", dbx.HashExp{"entry": posted.GetString("entry"), "customer": cust.Id}); err != nil || n == 0 {
			t.Fatalf("%d journal lines of the posted receipt name the customer (err %v), want some", n, err)
		}
		requireMessageOnlyRefusal(t, re.app.Delete(reload(t, re.app, "books_customers", cust.Id)),
			wantOnReceipts("Northwind Traders"))
		reload(t, re.app, "books_customers", cust.Id)
	})

	t.Run("on an invoice and a sales receipt gets the invoice text", func(t *testing.T) {
		re := newReceiptEnv(t)
		cust := mkCustomer(t, re.app, "Alvarez Family", "")
		re.mkReceipt(t, map[string]any{"customer": cust.Id})
		mkInvoiceRow(t, re.app, cust, nil)
		requireMessageOnlyRefusal(t, re.app.Delete(reload(t, re.app, "books_customers", cust.Id)),
			wantOnInvoices("Alvarez Family"))
		reload(t, re.app, "books_customers", cust.Id)
	})
}

// mkCreditMemoRow saves a credit memo with saveRecord on an app whose credit
// memo guards may not be bound (the delete-guard tests of customers, products
// and tax rates), with the fields given over a valid draft.
func mkCreditMemoRow(t testing.TB, app core.App, customer *core.Record, fields map[string]any) *core.Record {
	t.Helper()
	all := map[string]any{"customer": customer.Id, "status": "draft", "date": "2026-11-10", "currency": "USD"}
	for k, v := range fields {
		all[k] = v
	}
	return saveRecord(t, app, "books_credit_memos", all)
}

// Credit memo spec §3.10: a customer on any credit memo, draft or posted,
// cannot be deleted. The credit memo check comes after the invoice one and
// before the journal-lines one.
func TestCustomer_DeleteRefusedWhileOnCreditMemos(t *testing.T) {
	wantOnMemos := func(name string) string { return name + " is on credit memos. Make it inactive instead." }
	wantOnInvoices := func(name string) string { return name + " is on invoices. Make it inactive instead." }

	t.Run("on one draft credit memo", func(t *testing.T) {
		app := newGuardedApp(t)
		cust := mkCustomer(t, app, "Old Mill Bakery", "")
		mkCreditMemoRow(t, app, cust, nil)
		requireMessageOnlyRefusal(t, app.Delete(reload(t, app, "books_customers", cust.Id)),
			wantOnMemos("Old Mill Bakery"))
		reload(t, app, "books_customers", cust.Id)
	})

	t.Run("on one posted credit memo", func(t *testing.T) {
		app := newGuardedApp(t)
		cust := mkCustomer(t, app, "Northwind Traders", "")
		mkCreditMemoRow(t, app, cust, map[string]any{"status": "posted", "number": "1001"})
		requireMessageOnlyRefusal(t, app.Delete(reload(t, app, "books_customers", cust.Id)),
			wantOnMemos("Northwind Traders"))
		reload(t, app, "books_customers", cust.Id)
	})

	t.Run("on an invoice and a credit memo gets the invoice text", func(t *testing.T) {
		app := newGuardedApp(t)
		cust := mkCustomer(t, app, "Alvarez Family", "")
		mkCreditMemoRow(t, app, cust, nil)
		mkInvoiceRow(t, app, cust, nil)
		requireMessageOnlyRefusal(t, app.Delete(reload(t, app, "books_customers", cust.Id)),
			wantOnInvoices("Alvarez Family"))
		reload(t, app, "books_customers", cust.Id)
	})

	t.Run("on a credit memo and on journal lines gets the credit memo text", func(t *testing.T) {
		env := newLedgerEnv(t)
		cust := mkCustomer(t, env.app, "Harbor Studio", "")
		mustPartyLine(t, env.app, draftEntry(t, env.app, "2026-08-04"), env.checking, 0, map[string]any{"customer": cust.Id})
		mkCreditMemoRow(t, env.app, cust, nil)
		requireMessageOnlyRefusal(t, env.app.Delete(reload(t, env.app, "books_customers", cust.Id)),
			wantOnMemos("Harbor Studio"))
		reload(t, env.app, "books_customers", cust.Id)
	})
}

// mkRefundReceiptRow saves a refund receipt with saveRecord on an app whose
// refund receipt guards may not be bound (the delete-guard tests of customers,
// products, tax rates and accounts), refunded from refundFrom, with the fields
// given over a valid draft of customer (none when nil).
func mkRefundReceiptRow(t testing.TB, app core.App, customer, refundFrom *core.Record, fields map[string]any) *core.Record {
	t.Helper()
	all := map[string]any{"status": "draft", "date": "2026-11-12", "currency": "USD", "refund_from": refundFrom.Id}
	if customer != nil {
		all["customer"] = customer.Id
	}
	for k, v := range fields {
		all[k] = v
	}
	return saveRecord(t, app, "books_refund_receipts", all)
}

// Refund receipt spec §3.13: a customer on any refund receipt, draft or
// posted, cannot be deleted. The refund receipt check comes after the credit
// memo one and before the journal-lines one.
func TestCustomer_DeleteRefusedWhileOnRefundReceipts(t *testing.T) {
	wantOnRefunds := func(name string) string { return name + " is on refund receipts. Make it inactive instead." }
	wantOnMemos := func(name string) string { return name + " is on credit memos. Make it inactive instead." }

	t.Run("on one draft refund receipt", func(t *testing.T) {
		app := newGuardedApp(t)
		bank := mkNumberedAccount(t, app, "Business Checking", "1000", "bank", "checking")
		cust := mkCustomer(t, app, "Old Mill Bakery", "")
		mkRefundReceiptRow(t, app, cust, bank, nil)
		requireMessageOnlyRefusal(t, app.Delete(reload(t, app, "books_customers", cust.Id)),
			wantOnRefunds("Old Mill Bakery"))
		reload(t, app, "books_customers", cust.Id)
	})

	t.Run("on one posted refund receipt", func(t *testing.T) {
		app := newGuardedApp(t)
		bank := mkNumberedAccount(t, app, "Business Checking", "1000", "bank", "checking")
		cust := mkCustomer(t, app, "Northwind Traders", "")
		mkRefundReceiptRow(t, app, cust, bank, map[string]any{"status": "posted", "number": "1001"})
		requireMessageOnlyRefusal(t, app.Delete(reload(t, app, "books_customers", cust.Id)),
			wantOnRefunds("Northwind Traders"))
		reload(t, app, "books_customers", cust.Id)
	})

	t.Run("on a credit memo and a refund receipt gets the credit memo text", func(t *testing.T) {
		app := newGuardedApp(t)
		bank := mkNumberedAccount(t, app, "Business Checking", "1000", "bank", "checking")
		cust := mkCustomer(t, app, "Alvarez Family", "")
		mkRefundReceiptRow(t, app, cust, bank, nil)
		mkCreditMemoRow(t, app, cust, nil)
		requireMessageOnlyRefusal(t, app.Delete(reload(t, app, "books_customers", cust.Id)),
			wantOnMemos("Alvarez Family"))
		reload(t, app, "books_customers", cust.Id)
	})

	t.Run("on a refund receipt and on journal lines gets the refund receipt text", func(t *testing.T) {
		env := newLedgerEnv(t)
		cust := mkCustomer(t, env.app, "Harbor Studio", "")
		mustPartyLine(t, env.app, draftEntry(t, env.app, "2026-08-04"), env.checking, 0, map[string]any{"customer": cust.Id})
		mkRefundReceiptRow(t, env.app, cust, env.checking, nil)
		requireMessageOnlyRefusal(t, env.app.Delete(reload(t, env.app, "books_customers", cust.Id)),
			wantOnRefunds("Harbor Studio"))
		reload(t, env.app, "books_customers", cust.Id)
	})
}

// Receive payment spec §3.9: a customer on any payment, draft or posted,
// cannot be deleted. The payment check comes after the sales receipt one.
func TestCustomer_DeleteRefusedWhileOnPayments(t *testing.T) {
	wantOnPayments := func(name string) string { return name + " is on payments. Make it inactive instead." }
	wantOnReceipts := func(name string) string { return name + " is on sales receipts. Make it inactive instead." }

	t.Run("on one draft payment and no sales document", func(t *testing.T) {
		app := newGuardedApp(t)
		cust := mkCustomer(t, app, "Old Mill Bakery", "")
		mkPaymentRow(t, app, cust, nil)
		requireMessageOnlyRefusal(t, app.Delete(reload(t, app, "books_customers", cust.Id)),
			wantOnPayments("Old Mill Bakery"))
		reload(t, app, "books_customers", cust.Id)
	})

	t.Run("on a sales receipt and a payment gets the sales receipt text", func(t *testing.T) {
		app := newGuardedApp(t)
		undeposited := mkNumberedAccount(t, app, "Undeposited funds", "1200", "other_current_asset", "undeposited_funds")
		cust := mkCustomer(t, app, "Alvarez Family", "")
		mkReceiptRow(t, app, undeposited, map[string]any{"customer": cust.Id})
		mkPaymentRow(t, app, cust, nil)
		requireMessageOnlyRefusal(t, app.Delete(reload(t, app, "books_customers", cust.Id)),
			wantOnReceipts("Alvarez Family"))
		reload(t, app, "books_customers", cust.Id)
	})

	t.Run("on another customer's payment only deletes", func(t *testing.T) {
		app := newGuardedApp(t)
		mkPaymentRow(t, app, mkCustomer(t, app, "Paying Customer", ""), nil)
		cust := mkCustomer(t, app, "Unused Customer", "")
		if err := app.Delete(reload(t, app, "books_customers", cust.Id)); err != nil {
			t.Fatalf("delete a customer on no payment: %v", err)
		}
	})
}

// Spec §3.11: a customer on any estimate cannot be deleted. The estimate check
// comes after the invoice and receipt ones.
func TestCustomer_DeleteRefusedWhileOnEstimates(t *testing.T) {
	wantOnEstimates := func(name string) string { return name + " is on estimates. Make it inactive instead." }
	wantOnInvoices := func(name string) string { return name + " is on invoices. Make it inactive instead." }

	t.Run("on an estimate", func(t *testing.T) {
		app := newGuardedApp(t)
		cust := mkCustomer(t, app, "Old Mill Bakery", "")
		mkEstimateRow(t, app, cust, nil)
		requireMessageOnlyRefusal(t, app.Delete(reload(t, app, "books_customers", cust.Id)),
			wantOnEstimates("Old Mill Bakery"))
		reload(t, app, "books_customers", cust.Id)
	})

	t.Run("on an invoice and an estimate gets the invoice text", func(t *testing.T) {
		app := newGuardedApp(t)
		cust := mkCustomer(t, app, "Alvarez Family", "")
		mkEstimateRow(t, app, cust, nil)
		mkInvoiceRow(t, app, cust, nil)
		requireMessageOnlyRefusal(t, app.Delete(reload(t, app, "books_customers", cust.Id)),
			wantOnInvoices("Alvarez Family"))
		reload(t, app, "books_customers", cust.Id)
	})
}
