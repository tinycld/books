package cli

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/spf13/cobra"

	"tinycld.org/cli/client"
	"tinycld.org/cli/exitcode"
)

const booksCollection = "books_books"

// book is the book a per-book command acts in.
type book struct {
	ID       string `json:"id"`
	Slug     string `json:"slug"`
	Name     string `json:"name"`
	Archived bool   `json:"archived"`
}

// readableBooks lists the books the user can read (the books_books list rule),
// oldest first, as the server picks a book (server/request_book.go).
func readableBooks(ctx context.Context, c *client.Client) ([]book, error) {
	return listAllOrgWide[book](ctx, c, booksCollection, "", "created,id")
}

// chooseBook is the book of a per-book command (spec Q24, D1): --book, else the
// context's default, else the only readable book.
//
// A stale default is an error, also when only one book is left: a silent
// fall back to that book could write into a book the person did not choose.
func chooseBook(books []book, flag string, saved savedBook) (book, error) {
	if flag != "" {
		if b, ok := bookBySlug(books, flag); ok {
			return b, nil
		}
		return book{}, exitcode.New(exitcode.NotFound, fmt.Errorf("no book %q that you can open: run \"tinycld books list\"", flag))
	}
	if saved.Slug != "" {
		if b, ok := bookBySlug(books, saved.Slug); ok && b.ID == saved.ID {
			return b, nil
		}
		return book{}, exitcode.New(exitcode.NotFound, fmt.Errorf("the default book %q of this context is gone or closed to you: run \"tinycld books list\", then choose a book with \"tinycld books use <slug>\"", saved.Slug))
	}
	switch len(books) {
	case 0:
		return book{}, exitcode.New(exitcode.NotFound, errors.New("you cannot open any book"))
	case 1:
		return books[0], nil
	}
	slugs := make([]string, len(books))
	for i, b := range books {
		slugs[i] = b.Slug
	}
	return book{}, usagef("you can open %d books (%s): choose one with --book <slug>, or set a default with \"tinycld books use <slug>\"", len(books), strings.Join(slugs, ", "))
}

func bookBySlug(books []book, slug string) (book, bool) {
	for _, b := range books {
		if b.Slug == slug {
			return b, true
		}
	}
	return book{}, false
}

// bookFor reads --book, the saved default and the readable books, then chooseBook.
func bookFor(cmd *cobra.Command, c *client.Client) (book, error) {
	flag, err := cmd.Flags().GetString("book")
	if err != nil {
		return book{}, err
	}
	saved, err := loadDefault(c)
	if err != nil {
		return book{}, err
	}
	books, err := readableBooks(cmd.Context(), c)
	if err != nil {
		return book{}, err
	}
	return chooseBook(books, flag, saved)
}
