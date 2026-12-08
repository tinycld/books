package cli

import (
	"strings"
	"testing"

	"tinycld.org/cli/exitcode"
)

var (
	// mainBook is the fake's own book (newFakeBooks).
	mainBook   = book{ID: fakeBookID, Slug: "main", Name: "Main"}
	secondBook = book{ID: "booksecond00001", Slug: "second", Name: "Second"}
)

func TestChooseBook(t *testing.T) {
	two := []book{mainBook, secondBook}
	cases := []struct {
		name        string
		books       []book
		flag, saved string
		want        string
		exit        int
		says        string
	}{
		{"the flag wins over the default", two, "second", "main", "second", 0, ""},
		{"the default when no flag", two, "", "second", "second", 0, ""},
		{"the only book", []book{mainBook}, "", "", "main", 0, ""},
		{"two books and no choice", two, "", "", "", exitcode.Usage, "--book"},
		{"an unknown flag", two, "nope", "", "", exitcode.NotFound, "tinycld books list"},
		{"a stale default", two, "", "gone", "", exitcode.NotFound, "tinycld books list"},
		{"a stale default with one book", []book{mainBook}, "", "gone", "", exitcode.NotFound, "tinycld books list"},
		{"no book at all", nil, "", "", "", exitcode.NotFound, "cannot open any book"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := chooseBook(tc.books, tc.flag, tc.saved)
			if tc.exit == 0 {
				if err != nil || got.Slug != tc.want {
					t.Fatalf("chooseBook = %q, %v; want %q", got.Slug, err, tc.want)
				}
				return
			}
			if exitcode.Of(err) != tc.exit || !strings.Contains(err.Error(), tc.says) {
				t.Fatalf("err = %v (exit %d); want exit %d saying %q", err, exitcode.Of(err), tc.exit, tc.says)
			}
		})
	}
}
