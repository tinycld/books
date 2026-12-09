package cli

import (
	"tinycld.org/cli/client"
	"tinycld.org/cli/pkgconfig"
)

// defaultsFile is the pkgconfig file of Books: books.toml in the config dir.
const defaultsFile = "books"

// bookDefaults is the saved default book of each context, by context name. A
// person who works with two servers keeps one default for each.
type bookDefaults struct {
	Contexts map[string]contextDefault `toml:"contexts"`
}

// contextDefault keeps the book's id and the server's origin with the slug.
// When the context now points at another origin, loadDefault gives no default,
// so chooseBook acts as if `books use` was never run (the only readable book,
// else exit 2). When the origin is the same but the slug now names another
// book (a deleted book freed it and a new book took it) or no readable book,
// chooseBook refuses the stale default (exit 5) and never quietly uses
// another book.
type contextDefault struct {
	Book   string `toml:"book"`
	ID     string `toml:"id"`
	Origin string `toml:"origin"`
}

// savedBook is the default book of the client's context: zero when `books use`
// saved none for it.
type savedBook struct {
	Slug string
	ID   string
}

// loadDefault is the book that `books use` saved for the client's context. A
// default saved for another origin of the context is none.
func loadDefault(c *client.Client) (savedBook, error) {
	name, err := c.ContextName()
	if err != nil {
		return savedBook{}, err
	}
	var d bookDefaults
	if err := pkgconfig.Load(defaultsFile, &d); err != nil {
		return savedBook{}, err
	}
	saved, ok := d.Contexts[name]
	if !ok || saved.Origin != c.Origin() {
		return savedBook{}, nil
	}
	return savedBook{Slug: saved.Book, ID: saved.ID}, nil
}

// saveDefault sets the default of the client's context and keeps those of the
// other contexts. The load and the save hold no lock: two runs of `books use`
// at the same time can lose one of the two changes, but the file stays whole
// (pkgconfig writes a temp file, then renames it).
func saveDefault(c *client.Client, b book) error {
	name, err := c.ContextName()
	if err != nil {
		return err
	}
	var d bookDefaults
	if err := pkgconfig.Load(defaultsFile, &d); err != nil {
		return err
	}
	if d.Contexts == nil {
		d.Contexts = map[string]contextDefault{}
	}
	d.Contexts[name] = contextDefault{Book: b.Slug, ID: b.ID, Origin: c.Origin()}
	return pkgconfig.Save(defaultsFile, d)
}
