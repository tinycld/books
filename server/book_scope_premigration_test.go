package books

import (
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/tests"
	"tinycld.org/core/rlstest"
)

// A real boot binds the hooks before it migrates, and migrations before
// 2100000053 save books rows while books_books and the book field do not
// exist yet.
func TestBookScope_MigratesWithTheHooksBound(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatalf("new app: %v", err)
	}
	t.Cleanup(app.Cleanup)
	registerBookScope(app)
	// 2100000053's first book predates the lifecycle fields; the hook must
	// leave it alone.
	registerBookLifecycle(app)
	rlstest.Apply(t, app, rlstest.CoreMigrationsDir(t), rlstest.MigrationsDir(t, "../pb-migrations"))
	books, err := bookSetOf(app)
	if err != nil || books.only == "" {
		t.Fatalf("after migrations: one book wanted, got %+v, err %v", books, err)
	}
}
