package cli

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/spf13/cobra"

	"tinycld.org/cli/client"
	"tinycld.org/cli/exitcode"
	"tinycld.org/cli/output"
	"tinycld.org/cli/pkgconfig"
)

// twoBooks is a fake that holds the books main (the fake's own) and second.
func twoBooks(t *testing.T) *fakeBooks {
	f := newFakeBooks(t)
	f.add("books_books", secondBook.ID, map[string]any{"slug": "second", "name": "Second", "archived": true})
	return f
}

type booksListOut struct {
	Items []struct {
		ID       string `json:"id"`
		Slug     string `json:"slug"`
		Name     string `json:"name"`
		Archived bool   `json:"archived"`
		Default  bool   `json:"default"`
	} `json:"items"`
}

func readDefaults(t *testing.T) bookDefaults {
	t.Helper()
	var d bookDefaults
	if err := pkgconfig.Load("books", &d); err != nil {
		t.Fatal(err)
	}
	return d
}

// probeBookRoot is a root with a probe command under the books group that
// calls bookFor, as a per-book command does at the start of its run. got receives the book; wrote is true when the probe went past
// bookFor to the point where a command writes.
func probeBookRoot(c *client.Client, got *book, wrote *bool) *cobra.Command {
	root := newTestRoot(c)
	books, _, _ := root.Find([]string{"books"})
	books.AddCommand(newCommand(commandDef{Name: "probe", Short: "A test command", Output: map[string]any{"type": "object"}},
		func(cmd *cobra.Command, _ []string, _ output.Options, _ bool) error {
			b, err := bookFor(cmd, c)
			if err != nil {
				return err
			}
			*got, *wrote = b, true
			return nil
		}))
	return root
}

func TestBooksList_PrintsTheReadableBooksAndMarksTheDefault(t *testing.T) {
	t.Setenv("TINYCLD_CONFIG_DIR", t.TempDir())
	f := twoBooks(t)
	c := f.serve()
	if _, _, err := runCmd(t, c, "", "books", "use", "second"); err != nil {
		t.Fatal(err)
	}
	out, _, err := runCmd(t, c, "", "books", "list", "--json")
	if err != nil {
		t.Fatal(err)
	}
	var got booksListOut
	if err := json.Unmarshal([]byte(out), &got); err != nil {
		t.Fatalf("stdout is not one JSON document: %v\n%s", err, out)
	}
	if len(got.Items) != 2 || got.Items[0].Slug != "main" || got.Items[1].Slug != "second" {
		t.Fatalf("items = %+v, want main then second", got.Items)
	}
	if got.Items[0].Default || !got.Items[1].Default {
		t.Errorf("default = %v, %v; want false, true", got.Items[0].Default, got.Items[1].Default)
	}
	if got.Items[0].Archived || !got.Items[1].Archived {
		t.Errorf("archived = %v, %v; want false, true", got.Items[0].Archived, got.Items[1].Archived)
	}
	if got.Items[1].ID != secondBook.ID || got.Items[1].Name != "Second" {
		t.Errorf("second = %+v", got.Items[1])
	}
	if sort := f.lastQuery.Get("sort"); sort != "created,id" {
		t.Errorf("sort = %q, want created,id (the order the server picks a book in)", sort)
	}
}

func TestBooksUse_KeepsOneDefaultPerContext(t *testing.T) {
	t.Setenv("TINYCLD_CONFIG_DIR", t.TempDir())
	f := twoBooks(t)
	test := clientIn(t, "test", f.handler())
	other := clientIn(t, "other", f.handler())
	out, stderr, err := runCmd(t, test, "", "books", "use", "second", "--json")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(stderr, "using book second in context test") {
		t.Errorf("stderr = %q", stderr)
	}
	var doc struct {
		Slug    string `json:"slug"`
		Context string `json:"context"`
	}
	if err := json.Unmarshal([]byte(out), &doc); err != nil || doc.Slug != "second" || doc.Context != "test" {
		t.Fatalf("stdout = %s (%v), want slug second, context test", out, err)
	}
	if _, _, err := runCmd(t, other, "", "books", "use", "main"); err != nil {
		t.Fatal(err)
	}
	d := readDefaults(t)
	if d.Contexts["test"].Book != "second" || d.Contexts["other"].Book != "main" || len(d.Contexts) != 2 {
		t.Errorf("books.toml = %+v, want test=second and other=main", d.Contexts)
	}
}

// A context that is pointed at another server keeps no default of the old one.
func TestBooksUse_ADefaultOfAnotherServerIsNone(t *testing.T) {
	t.Setenv("TINYCLD_CONFIG_DIR", t.TempDir())
	f := twoBooks(t)
	if _, _, err := runCmd(t, clientIn(t, "test", f.handler()), "", "books", "use", "second"); err != nil {
		t.Fatal(err)
	}
	moved := clientIn(t, "test", f.handler())
	out, _, err := runCmd(t, moved, "", "books", "list", "--json")
	if err != nil {
		t.Fatal(err)
	}
	var got booksListOut
	if err := json.Unmarshal([]byte(out), &got); err != nil {
		t.Fatalf("stdout is not one JSON document: %v\n%s", err, out)
	}
	if len(got.Items) != 2 {
		t.Fatalf("items = %+v, want two books", got.Items)
	}
	for _, b := range got.Items {
		if b.Default {
			t.Errorf("%s is the default on another server", b.Slug)
		}
	}
}

func TestBooksUse_AnUnknownSlugExits5AndSavesNothing(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("TINYCLD_CONFIG_DIR", dir)
	_, _, err := runCmd(t, twoBooks(t).serve(), "", "books", "use", "nope")
	if exitcode.Of(err) != exitcode.NotFound || !strings.Contains(err.Error(), "tinycld books list") {
		t.Fatalf("err = %v (exit %d), want exit 5 that names tinycld books list", err, exitcode.Of(err))
	}
	if _, err := os.Stat(filepath.Join(dir, "books.toml")); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("books.toml: %v, want no file", err)
	}
}

// The group's --book reaches bookFor, and an unknown slug stops the command
// before its write.
func TestBookFlag_AnUnknownSlugExits5BeforeAnyWrite(t *testing.T) {
	t.Setenv("TINYCLD_CONFIG_DIR", t.TempDir())
	f := twoBooks(t)
	_, _, err := runCmd(t, f.serve(), `{"display_name": "New"}`, "books", "customers", "add", "--input", "-", "--book", "nope")
	if exitcode.Of(err) != exitcode.NotFound || !strings.Contains(err.Error(), "tinycld books list") {
		t.Fatalf("err = %v (exit %d), want exit 5 that names tinycld books list", err, exitcode.Of(err))
	}
	if len(f.requests) != 0 {
		t.Errorf("the command went on past the book: %v", f.requests)
	}
}

func TestBookFor_UsesTheFlagThenTheDefaultOfTheContext(t *testing.T) {
	t.Setenv("TINYCLD_CONFIG_DIR", t.TempDir())
	c := twoBooks(t).serve()
	var got book
	wrote := false
	if _, _, err := runRoot(t, probeBookRoot(c, &got, &wrote), "", "books", "probe"); exitcode.Of(err) != exitcode.Usage {
		t.Fatalf("no flag, no default: err = %v, want exit 2", err)
	}
	if _, _, err := runCmd(t, c, "", "books", "use", "second"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := runRoot(t, probeBookRoot(c, &got, &wrote), "", "books", "probe"); err != nil || got.ID != secondBook.ID {
		t.Fatalf("with the default: book = %+v, %v; want second", got, err)
	}
	if _, _, err := runRoot(t, probeBookRoot(c, &got, &wrote), "", "books", "probe", "--book", "main"); err != nil || got.ID != mainBook.ID {
		t.Fatalf("with --book main: book = %+v, %v; want main", got, err)
	}
}
