package books

import (
	"database/sql"
	"errors"
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"
)

// Level is a user's access level in one book. The books_access view
// (pb-migrations/2100000056, one row per user and book) computes it; the
// collection rules read the same view, so Go and the rules cannot disagree.
type Level string

const (
	LevelNone       Level = "none"
	LevelReadOnly   Level = "read_only"
	LevelBookkeeper Level = "bookkeeper"
	LevelAdmin      Level = "admin"
)

func (l Level) CanRead() bool  { return l == LevelReadOnly || l == LevelBookkeeper || l == LevelAdmin }
func (l Level) CanWrite() bool { return l == LevelBookkeeper || l == LevelAdmin }
func (l Level) IsAdmin() bool  { return l == LevelAdmin }

// levelInBook resolves a request's caller in one book. No auth is no access.
// A superuser is admin: the superuser already bypasses every rule, so anything
// less would only make Go stricter than the API it guards.
func levelInBook(app core.App, auth *core.Record, bookID string) (Level, error) {
	if auth == nil {
		return LevelNone, nil
	}
	if auth.IsSuperuser() {
		return LevelAdmin, nil
	}
	return userLevelInBook(app, auth.Id, bookID)
}

func userLevelInBook(app core.App, userID, bookID string) (Level, error) {
	if userID == "" || bookID == "" {
		return LevelNone, nil
	}
	row, err := app.FindFirstRecordByFilter("books_access", "user = {:u} && book = {:b}",
		dbx.Params{"u": userID, "b": bookID})
	if errors.Is(err, sql.ErrNoRows) {
		return LevelNone, nil
	}
	if err != nil {
		return "", fmt.Errorf("books: read access level for %s in %s: %w", userID, bookID, err)
	}
	return Level(row.GetString("level")), nil
}

var levelRank = map[Level]int{LevelNone: 0, LevelReadOnly: 1, LevelBookkeeper: 2, LevelAdmin: 3}

// highestLevel is the user's best level in any book. Search and report shares
// are not per book until phase 2 gives them the current book.
func highestLevel(app core.App, userID string) (Level, error) {
	if userID == "" {
		return LevelNone, nil
	}
	rows, err := app.FindRecordsByFilter("books_access", "user = {:u}", "", 0, 0, dbx.Params{"u": userID})
	if err != nil {
		return "", fmt.Errorf("books: read access levels for %s: %w", userID, err)
	}
	best := LevelNone
	for _, row := range rows {
		if l := Level(row.GetString("level")); levelRank[l] > levelRank[best] {
			best = l
		}
	}
	return best, nil
}

// highestLevelFor is highestLevel for a request's caller: a superuser is admin.
func highestLevelFor(app core.App, auth *core.Record) (Level, error) {
	if auth == nil {
		return LevelNone, nil
	}
	if auth.IsSuperuser() {
		return LevelAdmin, nil
	}
	return highestLevel(app, auth.Id)
}

// lowestLevelFor is the caller's worst level over every book, for an action
// that writes to every book at once (the balance rebuild). books_access holds
// a row for each user and book, so no book is missed. A superuser is admin.
func lowestLevelFor(app core.App, auth *core.Record) (Level, error) {
	if auth == nil {
		return LevelNone, nil
	}
	if auth.IsSuperuser() {
		return LevelAdmin, nil
	}
	rows, err := app.FindRecordsByFilter("books_access", "user = {:u}", "", 0, 0, dbx.Params{"u": auth.Id})
	if err != nil {
		return "", fmt.Errorf("books: read access levels for %s: %w", auth.Id, err)
	}
	if len(rows) == 0 {
		return LevelNone, nil
	}
	worst := LevelAdmin
	for _, row := range rows {
		if l := Level(row.GetString("level")); levelRank[l] < levelRank[worst] {
			worst = l
		}
	}
	return worst, nil
}
