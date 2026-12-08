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
	savedMain := savedBook{Slug: mainBook.Slug, ID: mainBook.ID}
	savedSecond := savedBook{Slug: secondBook.Slug, ID: secondBook.ID}
	// A new book that took the slug of a deleted book: same slug, another id.
	reused := savedBook{Slug: secondBook.Slug, ID: "bookdeleted0001"}
	cases := []struct {
		name  string
		books []book
		flag  string
		saved savedBook
		want  string
		exit  int
		says  string
	}{
		{"the flag wins over the default", two, "second", savedMain, "second", 0, ""},
		{"the default when no flag", two, "", savedSecond, "second", 0, ""},
		{"the only book", []book{mainBook}, "", savedBook{}, "main", 0, ""},
		{"two books and no choice", two, "", savedBook{}, "", exitcode.Usage, "--book"},
		{"an unknown flag", two, "nope", savedBook{}, "", exitcode.NotFound, "tinycld books list"},
		{"a stale default", two, "", savedBook{Slug: "gone", ID: "bookgone0000001"}, "", exitcode.NotFound, "tinycld books list"},
		{"a stale default with one book", []book{mainBook}, "", savedBook{Slug: "gone", ID: "bookgone0000001"}, "", exitcode.NotFound, "tinycld books list"},
		{"a default whose slug another book took", two, "", reused, "", exitcode.NotFound, "tinycld books list"},
		{"no book at all", nil, "", savedBook{}, "", exitcode.NotFound, "cannot open any book"},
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
