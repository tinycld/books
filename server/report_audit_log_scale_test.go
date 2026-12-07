package books

import (
	"fmt"
	"os"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"tinycld.org/core/reports"
)

// The read cost of the Audit Log after Q42 (2100000062). The view's rule has
// two terms that read the row: the book term, and an OR of the record type
// and the reader's admin flag on the same `me` row. Core's report engine
// keeps its column form for that shape: the statement reads the rows whose
// book is in a list of bound values (and, for an admin, a second list), with
// the record type tested on the row itself; the rule's joins stay out of the
// statement. These tests pin that form. The plan check runs in every test run
// (TestAuditLogQueryPlan); the 20,000-row timing starts only with
// BOOKS_SCALE=1 (TestAuditLogScale).

// auditScaleTypes are the record types of the seeded rows, in turn: rows any
// reader of the book sees, and the two types only its admins see.
var auditScaleTypes = []string{"books_customers", "books_invoices", "books_accounts", "books_books", "books_book_members"}

// seedAuditRows writes n audit_logs rows dated in auditToday's month, past the
// hooks: the test measures the read, not the writes. The rows come in pairs of
// one deleted record of the default book: an update row, which has no
// snapshot and so takes its book by a lookup of its record's delete row, and
// that delete row, whose snapshot holds the book. A record with no live row
// and no delete row has no book, so a row of one would be read by no reader.
func seedAuditRows(t testing.TB, app core.App, n int) {
	t.Helper()
	book := defaultBookID(t, app)
	day := time.Date(2026, 11, 3, 12, 0, 0, 0, time.UTC)
	err := app.RunInTransaction(func(tx core.App) error {
		bare := tx.UnsafeWithoutHooks()
		col, err := bare.FindCollectionByNameOrId("audit_logs")
		if err != nil {
			return err
		}
		for i := range n {
			r := core.NewRecord(col)
			// Past the hooks no id is made, so each row gets its own.
			r.Id = fmt.Sprintf("audscale%07d", i)
			pair := i / 2
			resource := fmt.Sprintf("scale%010d", pair)
			r.Set("resource_type", auditScaleTypes[pair%len(auditScaleTypes)])
			r.Set("resource_id", resource)
			if i%2 == 0 {
				r.Set("action", "updated")
			} else {
				r.Set("action", "deleted")
				r.Set("snapshot", map[string]any{"id": resource, "book": book})
			}
			r.Set("resource_label", fmt.Sprintf("Row %d", i))
			r.Set("metadata", map[string]any{"source": "system"})
			r.SetRaw("created", day.Add(time.Duration(i)*time.Second))
			if err := bare.Save(r); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		t.Fatalf("seed %d audit rows: %v", n, err)
	}
}

// auditRunStatements runs the shipped Audit Log as reader with the default
// params and returns each distinct SELECT it ran, in order.
func auditRunStatements(t *testing.T, b auditBook, reader *core.Record) []string {
	t.Helper()
	var mu sync.Mutex
	seen := map[string]bool{}
	var out []string
	recordStatements(t, b.app, func(statement string) {
		s := strings.TrimSpace(statement)
		upper := strings.ToUpper(s)
		if !strings.HasPrefix(upper, "SELECT") && !strings.HasPrefix(upper, "WITH") {
			return
		}
		mu.Lock()
		defer mu.Unlock()
		if !seen[s] {
			seen[s] = true
			out = append(out, s)
		}
	}, func() { runAudit(t, b.app, reader, nil, reports.Options{Today: auditToday}) })
	return out
}

// auditViewStatements is how many statements read the view (the page of rows
// and its count), the most a run may make.
const auditViewStatements = 2

// scansTable reports whether step reads a table whole. The view nests its
// select under the alias "a", the alias it gives audit_logs, so a bare
// "SCAN a" next to its "CO-ROUTINE a…" sibling reads that co-routine's rows,
// not the table.
func scansTable(step planStep, own []planStep) bool {
	verb, name := stepVerb(step.Detail)
	if verb != "SCAN" || len(step.Tables) == 0 {
		return false
	}
	return !slices.ContainsFunc(own, func(s planStep) bool {
		return s.Parent == step.Parent && strings.HasPrefix(s.Detail, "CO-ROUTINE "+name)
	})
}

// scansAuditLogs reports whether step reads the audit_logs table whole.
func scansAuditLogs(step planStep, own []planStep) bool {
	return slices.Contains(step.Tables, "audit_logs") && scansTable(step, own)
}

// auditColumnForm is the start of the rule's read in core's column form: the
// view's rows whose book is in a list.
const auditColumnForm = "+COALESCE(`books_audit_log`.`book`, '') IN ("

// checkAuditPlan reads the plan of each statement that reads the view and
// checks the accepted shape: the rule is in core's column form (its lists
// bound, so no statement holds the rule's joins or its id list), no statement
// reads any table whole for each row (only a seek by id or by an index), and
// each reads audit_logs whole at most once.
func checkAuditPlan(t *testing.T, b auditBook, statements []string) {
	t.Helper()
	steps := explainStatements(t, b.app, statements)
	viewReads := 0
	for i, s := range statements {
		if !strings.Contains(s, auditLogView) {
			continue
		}
		viewReads++
		if !strings.Contains(s, auditColumnForm) || strings.Contains(s, "books_access") || strings.Contains(s, "__rule") {
			t.Errorf("statement %d does not read the rule in the column form:\n%s", i, s)
		}
		own := arStepsOf(steps, i)
		fullScans := 0
		for _, step := range own {
			if scansAuditLogs(step, own) {
				fullScans++
			}
		}
		if fullScans > 1 {
			t.Errorf("statement %d reads audit_logs whole %d times, want at most 1; plan:\n%s", i, fullScans, arPlanText(own))
		}
		// Every table, not only audit_logs: the view's book lookups (one
		// subquery per scoped table) run for each row, so each must be a seek.
		for _, step := range stepsRunPerRow(own) {
			if scansTable(step, own) {
				t.Errorf("statement %d reads %v whole outside a list built once: %s; plan:\n%s", i, step.Tables, step.Detail, arPlanText(own))
			}
		}
	}
	if viewReads == 0 || viewReads > auditViewStatements {
		t.Errorf("the run made %d statements that read %s, want 1 to %d", viewReads, auditLogView, auditViewStatements)
	}
}

func TestAuditLogQueryPlan(t *testing.T) {
	b := newAuditBook(t)
	seedAuditRows(t, b.app, 500)
	// The bookkeeper's rule gives one list; the admin's adds the list of the
	// books it administers, which admits the admin-only record types.
	checkAuditPlan(t, b, auditRunStatements(t, b, b.users.bookkeeper))
	checkAuditPlan(t, b, auditRunStatements(t, b, b.users.admin))
}

// auditScaleBar is the most the median run of a bookkeeper or an admin may
// take at auditScaleRows rows. With seedAuditRows' pairs, half the rows take
// their book by a seek of their record's delete row, once for each row. The
// column form measured 163 ms for the bookkeeper and 198 ms for the admin
// (two lists) on a developer machine at this size; the id-list form, which
// the rule fell back to before core kept the column form for its admin term,
// measured 394 and 402 ms on the same seed. The bar leaves room for a slower
// machine and fails a change back to that form.
const (
	auditScaleRows = 20000
	auditScaleBar  = 300 * time.Millisecond
)

func TestAuditLogScale(t *testing.T) {
	if os.Getenv("BOOKS_SCALE") != "1" {
		t.Skip("set BOOKS_SCALE=1 to run the Audit Log scale test")
	}
	b := newAuditBook(t)
	seedAuditRows(t, b.app, auditScaleRows)
	for _, reader := range []struct {
		name string
		user *core.Record
	}{{"bookkeeper", b.users.bookkeeper}, {"admin", b.users.admin}} {
		checkAuditPlan(t, b, auditRunStatements(t, b, reader.user))
		var rows int
		median := arMedian(func() {
			res := runAudit(t, b.app, reader.user, nil, reports.Options{Today: auditToday})
			rows = len(auditDetails(res))
		})
		t.Logf("%d audit rows: a %s's run takes %v (median of 5), %d rows on its page", auditScaleRows, reader.name, median, rows)
		if rows == 0 {
			t.Fatalf("the %s's run shows no rows", reader.name)
		}
		if median > auditScaleBar {
			t.Errorf("a %s's run at %d audit rows takes %v (median), want at most %v", reader.name, auditScaleRows, median, auditScaleBar)
		}
	}
}
