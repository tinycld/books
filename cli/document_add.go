package cli

import (
	"fmt"
	"maps"

	"github.com/spf13/cobra"

	"tinycld.org/cli/client"
	"tinycld.org/cli/exitcode"
	"tinycld.org/cli/output"
)

// refusedf is an error for a call the CLI knows the server refuses, from what
// it has read: exit 6, as the server's own refusal.
func refusedf(format string, a ...any) error {
	return exitcode.New(exitcode.Refused, fmt.Errorf(format, a...))
}

// createOps are the writes that create a document: the header with its first
// status (a draft; pending for a quote), then every row with the document's
// id and its place. replaces is the id of the posted document this one
// corrects, or "".
func createOps(doc *document, id string, in documentInput, replaces string) []batchOp {
	header := maps.Clone(in.header)
	for name, value := range doc.Fixed {
		header[name] = value
	}
	header["id"] = id
	header["status"] = doc.initialStatus()
	if replaces != "" {
		header["replaces"] = replaces
	}
	ops := []batchOp{createOp(doc.Collection, doc.Singular, header)}
	return append(ops, lineOps(doc, id, in.lines)...)
}

// lineOps are the creates of the rows of every line table in the input, in the
// order of documents.json.
func lineOps(doc *document, id string, lines map[string][]map[string]any) []batchOp {
	ops := []batchOp{}
	for i := range doc.Lines {
		table := &doc.Lines[i]
		for position, row := range lines[table.Key] {
			ops = append(ops, rowCreateOp(table, id, position, row))
		}
	}
	return ops
}

// rowCreateOp is the create of one row: the caller's fields, the document's id
// and the row's place.
func rowCreateOp(table *lineTable, id string, position int, row map[string]any) batchOp {
	body := maps.Clone(row)
	body[table.Parent] = id
	body["position"] = position
	table.setFlags(body, row)
	return createOp(table.Collection, rowLabel(table, position), body)
}

// rowLabel names a row in a refusal: "lines[1]".
func rowLabel(table *lineTable, position int) string {
	return fmt.Sprintf("%s[%d]", table.Key, position)
}

// postOp posts a draft. The server takes a change of a draft only with the
// revision it will have: the stored one plus one, or 1 in the batch that
// creates the document (server/revision.go counts once for each transaction).
// A type with no revision field sends none.
func postOp(doc *document, id string, revision int64) batchOp {
	body := map[string]any{"status": statusPosted}
	if doc.hasRevision() {
		body["revision"] = revision
	}
	return updateOp(doc.Collection, id, "post", body)
}

// storedError marks an error whose text says that the write was stored. With
// --json its text is the document's message, not the server's own message.
type storedError struct{ error }

func (e *storedError) Unwrap() error { return e.error }

// readBack reads a document after a write that the server accepted. A failure
// here must not read as a failed write: the caller would send it again.
func readBack(cmd *cobra.Command, c *client.Client, b book, doc *document, id, done string) (record, error) {
	rec, err := fetchDocument(cmd.Context(), c, b, doc, id)
	if err != nil {
		return record{}, storedReadError(doc, id, done, err)
	}
	return rec, nil
}

// storedReadError words the failure of a read after a write the server stored.
func storedReadError(doc *document, id, done string, err error) error {
	err = &storedError{fmt.Errorf("%s %s was %s, and then it could not be read: %w", doc.Singular, id, done, err)}
	// Exit 5 would tell a script that the document does not exist, and it
	// would send the write again: it is stored.
	if exitcode.Of(exitcode.Classify(err)) == exitcode.NotFound {
		return exitcode.New(exitcode.Failed, err)
	}
	return err
}

// noDraftText says what Books does with a type that has no draft. The help of
// `add` names it for a type with rows and for one without, so both stay the same.
const noDraftText = "It has no draft: Books posts and numbers it at once, and it counts in the\nbooks."

func newDocumentAddCmd(c *client.Client, doc *document) *cobra.Command {
	var input, chosen string
	var post bool
	posts := doc.hasDraft()
	first := "It is a draft unless --post is given. The header and the lines are stored in\n" +
		"one step: when Books refuses one of them, nothing is stored.\n\n"
	switch doc.Lifecycle {
	case lifecycleQuote:
		first = "It is pending, and Books numbers it at once. The header and the lines are\n" +
			"stored in one step: when Books refuses one of them, nothing is stored.\n\n"
	case lifecyclePosted:
		first = noDraftText + " The header and the lines are stored in one step: when Books refuses\n" +
			"one of them, nothing is stored.\n\n"
	}
	short := "Add one " + doc.Singular + " with its lines from a JSON object"
	long := "Add one " + doc.Singular + ". --input names a JSON file that holds it, with its\n" +
		"lines as an array, or - to read it from standard input.\n\n" + first
	// A type with no rows to send (a write-off) is one record.
	if !doc.hasRows() {
		short = "Add one " + doc.Singular + " from a JSON object"
		long = "Add one " + doc.Singular + ". --input names a JSON file that holds it, or - to read\n" +
			"it from standard input.\n\n"
		if doc.Lifecycle == lifecyclePosted {
			long += noDraftText + "\n\n"
		}
	}
	cmd := newCommand(commandDef{
		Name:    "add",
		Short:   short,
		Long:    long + "`tinycld books schema " + doc.Name + " add` prints the fields.",
		Aliases: []string{"new", "create"},
		Input:   documentInputSchema(doc, true),
		Output:  documentSchema(doc),
	}, func(cmd *cobra.Command, _ []string, o output.Options, _ bool) error {
		if err := checkIDFlag(cmd, chosen); err != nil {
			return err
		}
		body, err := readInput(cmd, input)
		if err != nil {
			return err
		}
		group := cmd.Parent().CommandPath()
		in, err := checkDocumentInput(doc, group, body, true)
		if err != nil {
			return err
		}
		id := chosenID(cmd, chosen)
		show := group + " show " + id
		b, err := bookFor(cmd, c)
		if err != nil {
			return err
		}
		if err := refuseStoredID(cmd, c, b, doc.Collection, id, doc.Singular, show); err != nil {
			return err
		}
		ops := createOps(doc, id, in, "")
		// A type created posted has no draft to post: its create posts it.
		done := "added"
		if post || doc.Lifecycle == lifecyclePosted {
			done = "added and posted"
		}
		if post {
			ops = append(ops, postOp(doc, id, 1))
		}
		if err := sendCreate(cmd.Context(), c, b, doc, id, ops); err != nil {
			return explain(err, doc.Singular+" "+id, checkThenResend(show, id))
		}
		rec, err := readBack(cmd, c, b, doc, id, done)
		if err != nil {
			return err
		}
		o.Info(cmd.ErrOrStderr(), "%s %s %s (%s)", done, doc.Singular, rec.label(&doc.resource), rec.id())
		return writeDocument(cmd, o, doc, rec)
	})
	bindInput(cmd, &input)
	bindID(cmd, &chosen, "the id of the new "+doc.Singular)
	if posts {
		cmd.Flags().BoolVar(&post, "post", false, "post the "+doc.Singular+" in the same step; without it, it is a draft")
	}
	return cmd
}
