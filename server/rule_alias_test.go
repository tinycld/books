package books

import (
	"net/http"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// The per-book access rules put three conditions on one books_access alias:
// the user, the book and the level. They are correct only if PocketBase checks
// all three against the SAME joined row. Here the user can read book B but not
// book A; a rule that matched the conditions on different rows would show the
// A item too.
func TestRuleAlias_ConditionsMatchOneRow(t *testing.T) {
	app := newBooksApp(t)

	grants := core.NewBaseCollection("zz_grants")
	grants.Fields.Add(&core.TextField{Name: "user"}, &core.TextField{Name: "book"}, &core.BoolField{Name: "ok"})
	if err := app.Save(grants); err != nil {
		t.Fatalf("save zz_grants: %v", err)
	}
	items := core.NewBaseCollection("zz_items")
	items.Fields.Add(&core.TextField{Name: "book"})
	items.ListRule = types.Pointer(`@request.auth.id != "" && ` +
		`@collection.zz_grants:g.user ?= @request.auth.id && ` +
		`@collection.zz_grants:g.book ?= book && ` +
		`@collection.zz_grants:g.ok ?= true`)
	if err := app.Save(items); err != nil {
		t.Fatalf("save zz_items: %v", err)
	}

	user := mkUser(t, app, "member")
	other := mkUser(t, app, "member")
	saveRecord(t, app, "zz_grants", map[string]any{"user": user.Id, "book": "A", "ok": false})
	saveRecord(t, app, "zz_grants", map[string]any{"user": user.Id, "book": "B", "ok": true})
	// Another user's grant on A: a rule that ignored the user would match it.
	saveRecord(t, app, "zz_grants", map[string]any{"user": other.Id, "book": "A", "ok": true})
	saveRecord(t, app, "zz_items", map[string]any{"book": "A"})
	itemB := saveRecord(t, app, "zz_items", map[string]any{"book": "B"})

	apiReq{
		method:  http.MethodGet,
		url:     "/api/collections/zz_items/records",
		token:   tokenFor(t, user),
		want:    http.StatusOK,
		content: []string{`"totalItems":1`, itemB.Id},
	}.run(t, app)
}
