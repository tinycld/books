package cli

import (
	"github.com/spf13/cobra"

	"tinycld.org/cli/client"
	"tinycld.org/cli/output"
)

// listedBook is one row of `books list`.
type listedBook struct {
	book
	Default bool `json:"default"`
}

type booksList struct {
	Items []listedBook `json:"items"`
}

// usedBook is the document `books use` prints.
type usedBook struct {
	Slug    string `json:"slug"`
	Context string `json:"context"`
}

func yesOrBlank(v bool) string {
	if v {
		return "yes"
	}
	return ""
}

// newBooksListCmd lists the books the user can open. It acts in no book.
func newBooksListCmd(c *client.Client) *cobra.Command {
	return newCommand(commandDef{
		Name:  "list",
		Short: "List the books you can open, and mark the default book of this context",
		Long: "List the books you can open, oldest first. `default` is true for the book\n" +
			"that `tinycld books use` set for this context.",
		Output: map[string]any{
			"type": "object",
			"properties": map[string]any{
				"items": map[string]any{
					"type": "array",
					"items": map[string]any{
						"type": "object",
						"properties": map[string]any{
							"id":       map[string]any{"type": "string", "description": "the id of the book"},
							"slug":     map[string]any{"type": "string", "description": "the value to give to --book and `tinycld books use`"},
							"name":     map[string]any{"type": "string", "description": "the name the app shows"},
							"archived": map[string]any{"type": "boolean", "description": "true when the book is archived: you can read it but not change it"},
							"default":  map[string]any{"type": "boolean", "description": "true for the default book of this context"},
						},
						"required": []string{"id", "slug", "name", "archived", "default"},
					},
				},
			},
			"required": []string{"items"},
		},
	}, func(cmd *cobra.Command, _ []string, o output.Options, _ bool) error {
		saved, err := loadDefault(c)
		if err != nil {
			return err
		}
		books, err := readableBooks(cmd.Context(), c)
		if err != nil {
			return err
		}
		out := booksList{Items: make([]listedBook, len(books))}
		rows := make([][]string, len(books))
		for i, b := range books {
			out.Items[i] = listedBook{book: b, Default: b.Slug == saved.Slug && b.ID == saved.ID}
			rows[i] = []string{b.Slug, b.Name, yesOrBlank(b.Archived), yesOrBlank(out.Items[i].Default)}
		}
		return o.Write(cmd.OutOrStdout(), []string{"SLUG", "NAME", "ARCHIVED", "DEFAULT"}, rows, out)
	})
}

// newBooksUseCmd saves the default book of the current context in books.toml.
func newBooksUseCmd(c *client.Client) *cobra.Command {
	return newCommand(commandDef{
		Name:  "use",
		Short: "Set the default book of this context",
		Long: "Set the book that the commands of this context act in when you give no\n" +
			"--book. Each context keeps its own default.",
		Args: []argSpec{{Name: "slug", Help: "the slug of a book, as `tinycld books list` prints it"}},
		Output: map[string]any{
			"type": "object",
			"properties": map[string]any{
				"slug":    map[string]any{"type": "string", "description": "the slug of the default book"},
				"context": map[string]any{"type": "string", "description": "the context the default is kept for"},
			},
			"required": []string{"slug", "context"},
		},
	}, func(cmd *cobra.Command, args []string, o output.Options, _ bool) error {
		books, err := readableBooks(cmd.Context(), c)
		if err != nil {
			return err
		}
		// chooseBook with the slug as the flag gives the not-found error of
		// an unknown slug, before anything is saved.
		b, err := chooseBook(books, args[0], savedBook{})
		if err != nil {
			return err
		}
		name, err := c.ContextName()
		if err != nil {
			return err
		}
		if err := saveDefault(c, b); err != nil {
			return err
		}
		o.Info(cmd.ErrOrStderr(), "using book %s in context %s", b.Slug, name)
		return o.Write(cmd.OutOrStdout(), []string{"SLUG", "CONTEXT"}, [][]string{{b.Slug, name}}, usedBook{Slug: b.Slug, Context: name})
	})
}
