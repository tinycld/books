package cli

import (
	"encoding/json"
	"net/http"
	"strconv"
)

// fakeReports is the fake's stand-in for core's report routes. It runs no
// report: a test gives the pages a run answers, in order, and the file an
// export answers, and reads back what the commands sent.
//
// WHAT IT CANNOT SEE: it checks no param, no option and no scope. That the
// real server takes these bodies from an access token is proven in
// server/cli_reports_test.go.
type fakeReports struct {
	// pages are the answers of POST /api/reports/run, one for each run in
	// order. A run past the last page fails the test.
	pages []string
	// runs holds the body of each run, in the order sent, and runBooks the
	// book that each run's query named.
	runs     []map[string]any
	runBooks []string
	// file and fileName are the answer of POST /api/reports/export.
	file     []byte
	fileName string
	// exports holds the body of each export, in the order sent, and
	// exportBooks the book that each export's query named.
	exports     []map[string]any
	exportBooks []string
	// cutAfter, when above 0, makes an export declare the whole file and end
	// the answer after that many bytes.
	cutAfter int
	// onExport, when set, runs as an export arrives, before the answer.
	onExport func()
}

func (f *fakeBooks) reportRun(w http.ResponseWriter, r *http.Request) {
	body := decodeBody(r)
	f.reports.runs = append(f.reports.runs, body)
	f.reports.runBooks = append(f.reports.runBooks, f.queryBook(r))
	if len(f.reports.runs) > len(f.reports.pages) {
		f.fail("POST %s: run %d, and the test gave %d pages", r.URL.Path, len(f.reports.runs), len(f.reports.pages))
		notFound(w)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write([]byte(f.reports.pages[len(f.reports.runs)-1]))
}

func (f *fakeBooks) reportExport(w http.ResponseWriter, r *http.Request) {
	body := decodeBody(r)
	f.reports.exports = append(f.reports.exports, body)
	f.reports.exportBooks = append(f.reports.exportBooks, f.queryBook(r))
	if f.reports.onExport != nil {
		f.reports.onExport()
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", `attachment; filename="`+f.reports.fileName+`"`)
	if cut := f.reports.cutAfter; cut > 0 {
		w.Header().Set("Content-Length", strconv.Itoa(len(f.reports.file)))
		w.Write(f.reports.file[:cut])
		return
	}
	w.Write(f.reports.file)
}

// queryBook is the book that a report request names. A caller of two books
// gets "Choose a book." without it (server/request_book.go).
func (f *fakeBooks) queryBook(r *http.Request) string {
	b := r.URL.Query().Get("book")
	if b == "" {
		f.fail("%s %s: the request names no book", r.Method, r.URL.Path)
	}
	return b
}

// sentJSON is a sent body as JSON text, with its keys sorted, to compare.
func sentJSON(body map[string]any) string {
	out, _ := json.Marshal(body)
	return string(out)
}
