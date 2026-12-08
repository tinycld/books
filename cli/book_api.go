package cli

import (
	"context"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"tinycld.org/cli/client"
	"tinycld.org/cli/exitcode"
)

// This file is the only one that calls the server (TestOnlyBookAPICallsTheServer).
// Each per-book helper keeps its call inside one book (spec D3): a read names
// the book, a write puts it on the row, and a change of a row by id first
// reads the row to see that it is in the book. Every other file passes a
// book to these helpers; it has no other way to reach the server.

// The collections a command reads across books: the books themselves and core's reports.
var orgWideCollections = map[string]bool{"books_books": true, "reports": true}

func mustBePerBook(collection string) {
	if orgWideCollections[collection] {
		panic("book_api: " + collection + " is not in a book; use the org-wide helpers")
	}
}

func mustBeOrgWide(collection string) {
	if !orgWideCollections[collection] {
		panic("book_api: " + collection + " is in a book; use the per-book helpers")
	}
}

// inBook puts the book clause in front of filter. A filter with a top-level
// || goes in parentheses, so the clause holds for each of its alternatives.
func inBook(b book, filter string) string {
	clause := client.Filter("book = {:book}", map[string]any{"book": b.ID})
	switch {
	case filter == "":
		return clause
	case hasTopLevelOr(filter):
		return clause + " && (" + filter + ")"
	}
	return clause + " && " + filter
}

// hasTopLevelOr reports whether filter has a || outside quotes and
// parentheses.
func hasTopLevelOr(filter string) bool {
	depth := 0
	var quote byte
	for i := 0; i < len(filter); i++ {
		ch := filter[i]
		switch {
		case quote != 0:
			if ch == '\\' {
				i++
			} else if ch == quote {
				quote = 0
			}
		case ch == '"' || ch == '\'':
			quote = ch
		case ch == '(':
			depth++
		case ch == ')':
			depth--
		case depth == 0 && strings.HasPrefix(filter[i:], "||"):
			return true
		}
	}
	return false
}

func listIn[T any](ctx context.Context, c *client.Client, b book, collection string, o client.ListOptions) (client.ListResult[T], error) {
	mustBePerBook(collection)
	o.Filter = inBook(b, o.Filter)
	return client.ListRecords[T](ctx, c, collection, o)
}

func listAllIn[T any](ctx context.Context, c *client.Client, b book, collection, filter, sort string) ([]T, error) {
	mustBePerBook(collection)
	return client.ListAll[T](ctx, c, collection, inBook(b, filter), sort)
}

// getIn reads one record. A record of another book is not found, as the
// server answers for a record the caller cannot read.
func getIn(ctx context.Context, c *client.Client, b book, collection, id string) (rawRecord, error) {
	mustBePerBook(collection)
	raw, err := client.GetRecord[rawRecord](ctx, c, collection, id)
	if err != nil {
		return nil, err
	}
	if raw["book"] != b.ID {
		return nil, exitcode.New(exitcode.NotFound, &notInBookError{collection: collection, id: id, book: b.Slug})
	}
	return raw, nil
}

// notInBookError is a record that exists in another book. To a read it is not
// found; to a check of an --id it is an id that is taken (idTaken).
type notInBookError struct{ collection, id, book string }

func (e *notInBookError) Error() string {
	return fmt.Sprintf("%s %s is not in book %s", e.collection, e.id, e.book)
}

// idTaken reports whether a record of the collection has the id: in book b
// (raw is that record) or in another book (raw is nil). The server refuses a
// create of an id that any book holds.
func idTaken(ctx context.Context, c *client.Client, b book, collection, id string) (rawRecord, bool, error) {
	raw, err := getIn(ctx, c, b, collection, id)
	var other *notInBookError
	switch {
	case err == nil:
		return raw, true, nil
	case errors.As(err, &other):
		return nil, true, nil
	case exitcode.Of(exitcode.Classify(err)) == exitcode.NotFound:
		return nil, false, nil
	}
	return nil, false, err
}

// refuseBookKey refuses a change that names another book: a write never moves
// a row out of its book. The input schemas never allow `book`, so only a bug
// of the CLI sends one.
func refuseBookKey(b book, collection string, body map[string]any) error {
	if have, ok := body["book"]; ok && have != b.ID {
		return usagef("a change of %s names book %v, and the command acts in book %s", collection, have, b.Slug)
	}
	return nil
}

// withBook is a copy of body with the book. The input schemas never allow
// `book`, so a body that names another book is a bug of the CLI.
func withBook(b book, collection string, body map[string]any) (map[string]any, error) {
	if have, ok := body["book"]; ok && have != b.ID {
		return nil, usagef("a create of %s names book %v, and the command acts in book %s", collection, have, b.Slug)
	}
	out := maps.Clone(body)
	if out == nil {
		out = map[string]any{}
	}
	out["book"] = b.ID
	return out, nil
}

func createIn(ctx context.Context, c *client.Client, b book, collection string, body map[string]any) (rawRecord, error) {
	mustBePerBook(collection)
	sent, err := withBook(b, collection, body)
	if err != nil {
		return nil, err
	}
	return client.CreateRecord[rawRecord](ctx, c, collection, sent)
}

func createMultipartIn(ctx context.Context, c *client.Client, b book, collection string, fields map[string]string, files []client.FilePart, progress client.ProgressFunc) (rawRecord, error) {
	mustBePerBook(collection)
	if have, ok := fields["book"]; ok && have != b.ID {
		return nil, usagef("a create of %s names book %s, and the command acts in book %s", collection, have, b.Slug)
	}
	sent := maps.Clone(fields)
	if sent == nil {
		sent = map[string]string{}
	}
	sent["book"] = b.ID
	return client.CreateRecordMultipart[rawRecord](ctx, c, collection, sent, files, progress)
}

func updateIn(ctx context.Context, c *client.Client, b book, collection, id string, body map[string]any) (rawRecord, error) {
	if err := refuseBookKey(b, collection, body); err != nil {
		return nil, err
	}
	if _, err := getIn(ctx, c, b, collection, id); err != nil {
		return nil, err
	}
	return client.UpdateRecord[rawRecord](ctx, c, collection, id, body)
}

func deleteIn(ctx context.Context, c *client.Client, b book, collection, id string) error {
	if _, err := getIn(ctx, c, b, collection, id); err != nil {
		return err
	}
	return client.DeleteRecord(ctx, c, collection, id)
}

// batchIDsPerRead is the most ids one read of batchIn names: the server
// returns at most 1000 rows a page, and the URL stays short.
const batchIDsPerRead = 200

// batchIn sends the writes as one batch in book b. Each create gets the book.
// The rows that an update or a delete names must be in the book, else nothing
// is sent.
func batchIn(ctx context.Context, c *client.Client, b book, ops []batchOp, out any) error {
	sent := make([]batchOp, len(ops))
	created := map[string]bool{}
	changed := map[string][]string{}
	order := []string{}
	for i, op := range ops {
		collection, id := batchTarget(op.URL)
		mustBePerBook(collection)
		sent[i] = op
		if op.Method == http.MethodPost {
			body, err := withBook(b, collection, op.Body)
			if err != nil {
				return err
			}
			sent[i].Body = body
			if given, ok := body["id"].(string); ok {
				created[collection+"/"+given] = true
			}
			continue
		}
		if err := refuseBookKey(b, collection, op.Body); err != nil {
			return err
		}
		// A row the same batch creates is not stored yet; its create puts it in the book.
		if id == "" || created[collection+"/"+id] {
			continue
		}
		if _, seen := changed[collection]; !seen {
			order = append(order, collection)
		}
		changed[collection] = append(changed[collection], id)
	}
	for _, collection := range order {
		if err := checkInBook(ctx, c, b, collection, changed[collection]); err != nil {
			return err
		}
	}
	return c.PostJSON(ctx, batchPath, map[string]any{"requests": sent}, out)
}

// batchTarget reads the collection and the id (empty for a create) of a
// batch write's URL, as recordsURL builds it.
func batchTarget(opURL string) (collection, id string) {
	rest := strings.TrimPrefix(opURL, "/api/collections/")
	collection, rest, _ = strings.Cut(rest, "/records")
	collection, _ = url.PathUnescape(collection)
	id, _ = url.PathUnescape(strings.TrimPrefix(rest, "/"))
	return collection, id
}

// checkInBook refuses with exit 5 when one of the ids is not a row of the
// collection in the book.
func checkInBook(ctx context.Context, c *client.Client, b book, collection string, ids []string) error {
	for start := 0; start < len(ids); start += batchIDsPerRead {
		chunk := ids[start:min(start+batchIDsPerRead, len(ids))]
		clauses := make([]string, len(chunk))
		params := map[string]any{}
		for i, id := range chunk {
			name := "i" + strconv.Itoa(i)
			clauses[i] = "id = {:" + name + "}"
			params[name] = id
		}
		filter := client.Filter("("+strings.Join(clauses, " || ")+")", params)
		page, err := listIn[rawRecord](ctx, c, b, collection, client.ListOptions{
			Filter: filter, Page: 1, PerPage: len(chunk), SkipTotal: true,
		})
		if err != nil {
			return err
		}
		found := map[string]bool{}
		for _, row := range page.Items {
			if id, ok := row["id"].(string); ok {
				found[id] = true
			}
		}
		for _, id := range chunk {
			if !found[id] {
				return exitcode.New(exitcode.NotFound, fmt.Errorf("%s %s is not in book %s", collection, id, b.Slug))
			}
		}
	}
	return nil
}

// bookPath adds ?book=<id> to a Books or report route: a route with no record
// acts in the book its query names (server/request_book.go).
func bookPath(b book, path string) string {
	sep := "?"
	if strings.Contains(path, "?") {
		sep = "&"
	}
	return path + sep + url.Values{"book": {b.ID}}.Encode()
}

func postIn(ctx context.Context, c *client.Client, b book, path string, body, out any) error {
	return c.PostJSON(ctx, bookPath(b, path), body, out)
}

func postStreamIn(ctx context.Context, c *client.Client, b book, path string, body any) (io.ReadCloser, *http.Response, error) {
	return c.PostStream(ctx, bookPath(b, path), body)
}

func listOrgWide[T any](ctx context.Context, c *client.Client, collection string, o client.ListOptions) (client.ListResult[T], error) {
	mustBeOrgWide(collection)
	return client.ListRecords[T](ctx, c, collection, o)
}

func listAllOrgWide[T any](ctx context.Context, c *client.Client, collection, filter, sort string) ([]T, error) {
	mustBeOrgWide(collection)
	return client.ListAll[T](ctx, c, collection, filter, sort)
}

func getOrgWide(ctx context.Context, c *client.Client, collection, id string) (rawRecord, error) {
	mustBeOrgWide(collection)
	return client.GetRecord[rawRecord](ctx, c, collection, id)
}
