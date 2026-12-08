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

type contextDefault struct {
	Book string `toml:"book"`
}

// loadDefault is the slug that `books use` saved for the client's context, or
// "" when it saved none.
func loadDefault(c *client.Client) (string, error) {
	name, err := c.ContextName()
	if err != nil {
		return "", err
	}
	var d bookDefaults
	if err := pkgconfig.Load(defaultsFile, &d); err != nil {
		return "", err
	}
	return d.Contexts[name].Book, nil
}

// saveDefault sets the default of the client's context and keeps those of the
// other contexts. The load and the save hold no lock: two runs of `books use`
// at the same time can lose one of the two changes, but the file stays whole
// (pkgconfig writes a temp file, then renames it).
func saveDefault(c *client.Client, slug string) error {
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
	d.Contexts[name] = contextDefault{Book: slug}
	return pkgconfig.Save(defaultsFile, d)
}
