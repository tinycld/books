package books

import (
	"maps"
	"net/http"
	"reflect"
	"slices"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"tinycld.org/core/changesignal"
	"tinycld.org/core/pkgaccess"
)

// A member's level changes when the owner edits their core access, their
// Books admin grant, or their org role. The view is live through core's
// change signal over each of those collections, so an open Books app shows
// the new level with no reload, and CheckViews accepts the declared list.
func TestBooksAccess_IsLive(t *testing.T) {
	changesignal.ResetForTesting()
	app, _ := newRegisteredApp(t)
	want := []string{"books_admins", "books_book_members", "books_books", "org_pkg_access", "users"}
	got, ok := changesignal.RegisteredViews()["books_access"]
	if !ok {
		t.Fatalf("Register did not register the books_access view; registered views: %v",
			slices.Sorted(maps.Keys(changesignal.RegisteredViews())))
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("registered sources of books_access = %v, want %v", got, want)
	}
	if err := changesignal.CheckViews(app); err != nil {
		t.Errorf("CheckViews: %v", err)
	}
}

// coreLevelOf maps a Books level to the core package-access level it must
// agree with: bookkeeper and admin are both core "full".
func coreLevelOf(l Level) string {
	switch l {
	case LevelNone:
		return pkgaccess.LevelNone
	case LevelReadOnly:
		return pkgaccess.LevelReadonly
	default:
		return pkgaccess.LevelFull
	}
}

// The view must resolve every role and override exactly as core's
// pkgaccess.LevelFor does, plus the books_admins elevation. If core changes
// its resolution, this test is what notices.
func TestBooksAccess_MatchesCorePackageAccess(t *testing.T) {
	app := newBooksApp(t)
	cases := []struct {
		name       string
		role       string
		override   string
		booksAdmin bool
		want       Level
	}{
		{"owner", "owner", "", false, LevelAdmin},
		{"org admin", "admin", "", false, LevelAdmin},
		{"org admin with a none row", "admin", "none", false, LevelAdmin},
		{"member", "member", "", false, LevelBookkeeper},
		{"member granted full", "member", "full", false, LevelBookkeeper},
		{"member restricted to readonly", "member", "readonly", false, LevelReadOnly},
		{"member restricted to none", "member", "none", false, LevelNone},
		{"guest", "guest", "", false, LevelNone},
		{"guest granted full", "guest", "full", false, LevelBookkeeper},
		{"guest granted readonly", "guest", "readonly", false, LevelReadOnly},
		{"member Books admin", "member", "", true, LevelAdmin},
		{"guest with full and Books admin", "guest", "full", true, LevelAdmin},
		{"readonly member with a Books admin row stays read-only", "member", "readonly", true, LevelReadOnly},
		{"guest Books admin without core access stays none", "guest", "", true, LevelNone},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			user := mkUser(t, app, tc.role)
			if tc.override != "" {
				setPkgAccess(t, app, user, tc.override)
			}
			if tc.booksAdmin {
				makeBooksAdmin(t, app, user)
			}
			got := levelIn(t, app, user, defaultBookID(t, app))
			if got != tc.want {
				t.Fatalf("level = %q, want %q", got, tc.want)
			}
			core, err := pkgaccess.LevelFor(app, user, "books")
			if err != nil {
				t.Fatalf("pkgaccess.LevelFor: %v", err)
			}
			if coreLevelOf(got) != core {
				t.Fatalf("Books level %q disagrees with core level %q", got, core)
			}
		})
	}
}

func TestBooksAccess_ViewFieldTypes(t *testing.T) {
	app := newBooksApp(t)
	col, err := app.FindCollectionByNameOrId("books_access")
	if err != nil {
		t.Fatalf("find books_access: %v", err)
	}
	want := map[string]string{
		"level":          core.FieldTypeText,
		"can_read":       core.FieldTypeBool,
		"can_write":      core.FieldTypeBool,
		"is_admin":       core.FieldTypeBool,
		"is_books_admin": core.FieldTypeBool,
		"book":           core.FieldTypeRelation,
	}
	for name, typ := range want {
		f := col.Fields.GetByName(name)
		if f == nil {
			t.Fatalf("books_access has no %s field", name)
		}
		if f.Type() != typ {
			t.Errorf("%s is %s, want %s", name, f.Type(), typ)
		}
	}
}

func TestLevelInBook_SuperuserAnonymousAndMissingBook(t *testing.T) {
	app := newBooksApp(t)
	book := defaultBookID(t, app)
	got, err := levelInBook(app, nil, book)
	if err != nil || got != LevelNone {
		t.Fatalf("anonymous: level %q, err %v; want none", got, err)
	}
	superusers, _ := app.FindCollectionByNameOrId(core.CollectionNameSuperusers)
	got, err = levelInBook(app, core.NewRecord(superusers), book)
	if err != nil || got != LevelAdmin {
		t.Fatalf("superuser: level %q, err %v; want admin", got, err)
	}
	user := mkUser(t, app, "member")
	got, err = userLevelInBook(app, user.Id, "nosuchbook0000")
	if err != nil || got != LevelNone {
		t.Fatalf("missing book: level %q, err %v; want none", got, err)
	}
}

func TestHighestLevel_TakesTheBestBook(t *testing.T) {
	app := newBooksApp(t)
	user := mkUser(t, app, "member")
	b := mkBook(t, app, "Second", "second", "none")
	addMember(t, app, b.Id, user, "admin")
	got, err := highestLevel(app, user.Id)
	if err != nil || got != LevelAdmin {
		t.Fatalf("highest = %q, err %v; want admin", got, err)
	}
}

// The balance rebuild writes to every book, so an admin of one book only is
// not enough.
func TestLowestLevelFor_TakesTheWorstBook(t *testing.T) {
	app := newBooksApp(t)
	user := mkUser(t, app, "member")
	b := mkBook(t, app, "Second", "second", "none")
	addMember(t, app, b.Id, user, "admin")
	got, err := lowestLevelFor(app, user)
	if err != nil || got.IsAdmin() {
		t.Fatalf("lowest = %q, err %v; want below admin", got, err)
	}
	addMember(t, app, defaultBookID(t, app), user, "admin")
	got, err = lowestLevelFor(app, user)
	if err != nil || got != LevelAdmin {
		t.Fatalf("lowest = %q, err %v; want admin when admin in every book", got, err)
	}
}

func TestLevel_Capabilities(t *testing.T) {
	cases := []struct {
		level                   Level
		read, write, adminRight bool
	}{
		{LevelNone, false, false, false},
		{LevelReadOnly, true, false, false},
		{LevelBookkeeper, true, true, false},
		{LevelAdmin, true, true, true},
	}
	for _, tc := range cases {
		if tc.level.CanRead() != tc.read || tc.level.CanWrite() != tc.write || tc.level.IsAdmin() != tc.adminRight {
			t.Errorf("%s: read %v write %v admin %v", tc.level, tc.level.CanRead(), tc.level.CanWrite(), tc.level.IsAdmin())
		}
	}
}

// A member reads only their own level rows, and only of the books they can
// read (2100000061): a user with no access lists none, which the client reads
// as level none once its query is ready. An admin reads every row, for the
// Settings screen that manages access.
func TestBooksAccessRules_MemberSeesOwnRowOnly(t *testing.T) {
	app := newBooksApp(t)
	users := newLevelUsers(t, app)
	apiSeq(t, app,
		apiReq{
			method:  http.MethodGet,
			url:     "/api/collections/books_access/records",
			token:   tokenFor(t, users.readOnly),
			want:    http.StatusOK,
			content: []string{`"totalItems":1`, users.readOnly.Id},
		},
		apiReq{
			method:  http.MethodGet,
			url:     "/api/collections/books_access/records",
			token:   tokenFor(t, users.none),
			want:    http.StatusOK,
			content: []string{`"totalItems":0`},
		},
	)
}

func TestBooksAccessRules_AdminSeesEveryRow(t *testing.T) {
	app := newBooksApp(t)
	users := newLevelUsers(t, app)
	apiReq{
		method:  http.MethodGet,
		url:     "/api/collections/books_access/records?perPage=200",
		token:   tokenFor(t, users.admin),
		want:    http.StatusOK,
		content: []string{users.none.Id, users.readOnly.Id, users.bookkeeper.Id, users.admin.Id},
	}.run(t, app)
}

func TestBooksAdmins_OneRowPerUser(t *testing.T) {
	app := newBooksApp(t)
	user := mkUser(t, app, "member")
	makeBooksAdmin(t, app, user)
	col, _ := app.FindCollectionByNameOrId("books_admins")
	dup := core.NewRecord(col)
	dup.Set("user", user.Id)
	if err := app.Save(dup); err == nil {
		t.Fatal("a second books_admins row for the same user was accepted")
	}
}
