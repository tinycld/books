package books

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/filesystem"

	"tinycld.org/core/quota"
)

// brandPNG is a small PNG whose one colored pixel tells two logos apart.
func brandPNG(t testing.TB, c color.RGBA) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 6, 6))
	img.Set(3, 3, c)
	var b bytes.Buffer
	if err := png.Encode(&b, img); err != nil {
		t.Fatalf("encode a png: %v", err)
	}
	return b.Bytes()
}

func logoFile(t testing.TB, logo []byte) *filesystem.File {
	t.Helper()
	f, err := filesystem.NewFileFromBytes(logo, "logo.png")
	if err != nil {
		t.Fatalf("a logo file: %v", err)
	}
	return f
}

// setOrgLogo saves the org_branding row core's Organization settings write,
// with logo.
func setOrgLogo(t testing.TB, app core.App, logo []byte) {
	t.Helper()
	saveRecord(t, app, "org_branding", map[string]any{"logo": logoFile(t, logo)})
}

// setBookLogo stores logo in the book's books_settings.logo.
func setBookLogo(t testing.TB, app core.App, bookID string, logo []byte) {
	t.Helper()
	s := settingsOf(t, app, bookID)
	s.Set("logo", logoFile(t, logo))
	if err := app.Save(s); err != nil {
		t.Fatalf("save the book's logo: %v", err)
	}
}

func setBusinessName(t testing.TB, app core.App, bookID, name string) {
	t.Helper()
	s := settingsOf(t, app, bookID)
	s.Set("business_name", name)
	if err := app.Save(s); err != nil {
		t.Fatalf("save the business name: %v", err)
	}
}

func TestBookBrand_LogoSizeIsTheStoredLogos(t *testing.T) {
	app := newBooksApp(t)
	registerLedger(app)
	book := defaultBookID(t, app)
	logo := brandPNG(t, color.RGBA{0, 0, 200, 255})
	setBookLogo(t, app, book, logo)
	if got := settingsOf(t, app, book).GetInt("logo_size"); got != len(logo) {
		t.Fatalf("logo_size after the upload = %d, want %d", got, len(logo))
	}
	s := settingsOf(t, app, book)
	s.Set("logo_size", 1)
	s.Set("business_name", "Alpha")
	if err := app.Save(s); err != nil {
		t.Fatalf("save the settings: %v", err)
	}
	if got := settingsOf(t, app, book).GetInt("logo_size"); got != len(logo) {
		t.Errorf("logo_size after a write that sent 1 = %d, want the logo's %d", got, len(logo))
	}
	s = settingsOf(t, app, book)
	s.Set("logo", "")
	s.Set("logo_size", 99)
	if err := app.Save(s); err != nil {
		t.Fatalf("remove the logo: %v", err)
	}
	if got := settingsOf(t, app, book).GetInt("logo_size"); got != 0 {
		t.Errorf("logo_size with no logo = %d, want 0", got)
	}
}

// A logo counts against the storage quota, bound after the Books hooks as
// core binds it: an upload that fits what is left is stored, and one over it
// is refused.
func TestBookBrand_ALogoCountsAgainstTheStorageQuota(t *testing.T) {
	app := newBooksApp(t)
	registerLedger(app)
	logo := brandPNG(t, color.RGBA{0, 0, 200, 255})
	// Room for one logo and half of another.
	if err := quota.Register(&pocketbase.PocketBase{App: app}, quotaSources(), quota.FixedLimits(int64(len(logo)*3/2))); err != nil {
		t.Fatalf("register the quota: %v", err)
	}
	a := defaultBookID(t, app)
	b := mkBook(t, app, "Second", "second", "none")

	setBookLogo(t, app, a, logo)
	s := settingsOf(t, app, b.Id)
	s.Set("logo", logoFile(t, logo))
	err := app.Save(s)
	if err == nil || !strings.Contains(err.Error(), "storage limit exceeded") {
		t.Fatalf("a logo over the quota saved with err = %v, want the quota's refusal", err)
	}
	if got := settingsOf(t, app, b.Id); got.GetString("logo") != "" || got.GetInt("logo_size") != 0 {
		t.Errorf("the refused logo is stored: logo %q, logo_size %d", got.GetString("logo"), got.GetInt("logo_size"))
	}
}

func TestBookBrand_UsesTheBooksLogoElseTheOrgLogo(t *testing.T) {
	app := newBooksApp(t)
	a := defaultBookID(t, app)
	b := mkBook(t, app, "Beta", "beta", "bookkeeper").Id
	orgLogo := brandPNG(t, color.RGBA{200, 0, 0, 255})
	bLogo := brandPNG(t, color.RGBA{0, 0, 200, 255})
	setOrgLogo(t, app, orgLogo)
	setBookLogo(t, app, b, bLogo)
	setBusinessName(t, app, b, "Beta Holdings")

	brandA, err := bookBrand(app, a)
	if err != nil {
		t.Fatal(err)
	}
	if brandA.LogoType != "image/png" || !bytes.Equal(brandA.Logo, orgLogo) {
		t.Errorf("book A's logo = %s, %d bytes; want the org png", brandA.LogoType, len(brandA.Logo))
	}
	if brandA.Name != app.Settings().Meta.AppName {
		t.Errorf("book A's name = %q, want the org name %q", brandA.Name, app.Settings().Meta.AppName)
	}
	brandB, err := bookBrand(app, b)
	if err != nil {
		t.Fatal(err)
	}
	if brandB.LogoType != "image/png" || !bytes.Equal(brandB.Logo, bLogo) {
		t.Errorf("book B's logo = %s, %d bytes; want B's png", brandB.LogoType, len(brandB.Logo))
	}
	if brandB.Name != "Beta Holdings" {
		t.Errorf("book B's name = %q, want Beta Holdings", brandB.Name)
	}
}

// twoBookDS is the document send env with one document of kind in status in
// book A and its copy in book B, A named Alpha and B named Beta.
func twoBookDS(t *testing.T, kind, status string) (env *dsEnv, c bookCopy, docA, docB string) {
	t.Helper()
	env = newDSEnv(t)
	doc := env.doc(t, kind, status, nil)
	c = copyToSecondBook(t, env.app)
	setBusinessName(t, env.app, c.from, "Alpha")
	setBusinessName(t, env.app, c.book, "Beta")
	return env, c, doc.Id, c.id(t, doc.Id)
}

func TestBookBrand_AnInvoicePDFUsesItsBooksName(t *testing.T) {
	env, _, _, invoiceB := twoBookDS(t, "invoice", "posted")
	client := newSRClient(t, env.app)
	rec := client.do(tokenFor(t, env.users.bookkeeper), http.MethodGet, "/api/books/pdf/invoice/"+invoiceB, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d, want 200; body: %.300s", rec.Code, rec.Body.String())
	}
	_, text := extractPDFText(t, rec.Body.Bytes())
	if !strings.Contains(text, "Beta") || strings.Contains(text, "Alpha") {
		t.Errorf("the PDF of B's invoice does not name Beta alone:\n%s", text)
	}
}

func TestBookBrand_AnEmailNamesTheDocumentsBook(t *testing.T) {
	env, _, _, invoiceB := twoBookDS(t, "invoice", "posted")
	item := dsItem{Kind: "invoice", ID: invoiceB, To: dsTo}
	requireSentOne(t, env.post(t, item), item)
	sent := env.sender.to(dsTo)
	if len(sent) != 1 {
		t.Fatalf("%d emails to %s, want 1", len(sent), dsTo)
	}
	if !strings.HasPrefix(sent[0].From, `"Beta" <`) && !strings.HasPrefix(sent[0].From, "Beta <") {
		t.Errorf("From = %q, want the name Beta", sent[0].From)
	}
	pdf, err := base64.StdEncoding.DecodeString(sent[0].Attachments[0].Content)
	if err != nil {
		t.Fatalf("decode the attachment: %v", err)
	}
	if _, text := extractPDFText(t, pdf); !strings.Contains(text, "Beta") || strings.Contains(text, "Alpha") {
		t.Errorf("the attached PDF does not name Beta alone:\n%s", text)
	}
}

// requireLogo asserts a public logo answer of 200 with logo as a PNG.
func requireLogo(t *testing.T, what string, client *srClient, url string, logo []byte) {
	t.Helper()
	rec := client.do("", http.MethodGet, url, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("%s: status %d, want 200; body: %.300s", what, rec.Code, rec.Body.String())
	}
	if !bytes.Equal(rec.Body.Bytes(), logo) {
		t.Errorf("%s: %d bytes, want the book's %d-byte png", what, rec.Body.Len(), len(logo))
	}
	for header, want := range map[string]string{
		"Content-Type": "image/png", "Cache-Control": "private, max-age=300",
	} {
		if got := rec.Header().Get(header); got != want {
			t.Errorf("%s: %s = %q, want %q", what, header, got, want)
		}
	}
}

func requireNoLogo(t *testing.T, what string, client *srClient, url string) {
	t.Helper()
	if rec := client.do("", http.MethodGet, url, ""); rec.Code != http.StatusNotFound {
		t.Errorf("%s: status %d, want 404; body: %.300s", what, rec.Code, rec.Body.String())
	}
}

func TestBookBrand_ThePublicLogoRouteServesTheEstimatesBookLogo(t *testing.T) {
	env, c, estimateA, estimateB := twoBookDS(t, "estimate", statusPending)
	bLogo := brandPNG(t, color.RGBA{0, 0, 200, 255})
	setBookLogo(t, env.app, c.book, bLogo)
	client := newSRClient(t, env.app)

	requireLogo(t, "B's estimate", client, "/api/books/public/estimates/"+tokenOf(t, env.app, estimateB)+"/logo", bLogo)
	requireNoLogo(t, "a token of the wrong shape", client, "/api/books/public/estimates/nope/logo")
	wrong := strings.Repeat("a", len(tokenOf(t, env.app, estimateB)))
	requireNoLogo(t, "a token no estimate has", client, "/api/books/public/estimates/"+wrong+"/logo")
	requireNoLogo(t, "a book with no logo and no org logo", client,
		"/api/books/public/estimates/"+tokenOf(t, env.app, estimateA)+"/logo")
}

// The route serves the invoices whose customer page shows (posted and void),
// and only the book's own logo: with none it answers 404 even when the
// organization has a logo, which the page then draws itself.
func TestBookBrand_ThePublicInvoiceLogoRouteServesEveryInvoiceItsPageShows(t *testing.T) {
	env, c, invoiceA, invoiceB := twoBookDS(t, "invoice", "posted")
	draft := env.doc(t, "invoice", "draft", nil)
	orgLogo := brandPNG(t, color.RGBA{200, 0, 0, 255})
	bLogo := brandPNG(t, color.RGBA{0, 0, 200, 255})
	setOrgLogo(t, env.app, orgLogo)
	setBookLogo(t, env.app, c.book, bLogo)
	client := newSRClient(t, env.app)
	logoURL := func(invoiceID string) string {
		return "/api/books/public/invoices/" + invoiceTokenOf(t, env.app, invoiceID) + "/logo"
	}

	requireLogo(t, "B's posted invoice", client, logoURL(invoiceB), bLogo)
	requireNoLogo(t, "a draft invoice", client, logoURL(draft.Id))
	requireNoLogo(t, "A's posted invoice, with no book logo but an org logo", client, logoURL(invoiceA))

	if err := voidInvoiceAs(env.app, invoiceB, env.users.admin.Id); err != nil {
		t.Fatalf("void B's invoice: %v", err)
	}
	requireLogo(t, "B's void invoice", client, logoURL(invoiceB), bLogo)
}

func TestBookBrand_ThePublicEstimateLogoRouteIgnoresTheOrgLogo(t *testing.T) {
	env, _, estimateA, _ := twoBookDS(t, "estimate", statusPending)
	setOrgLogo(t, env.app, brandPNG(t, color.RGBA{200, 0, 0, 255}))
	client := newSRClient(t, env.app)
	requireNoLogo(t, "a book with no logo, with an org logo", client,
		"/api/books/public/estimates/"+tokenOf(t, env.app, estimateA)+"/logo")
}

func TestBookBrand_AStatementPreviewOfTwoBooksIsRefused(t *testing.T) {
	env := newSREnv(t)
	c := copyToSecondBook(t, env.app)
	birchB := c.id(t, env.birch.Id)
	client := newSRClient(t, env.app)
	srRequireRefusal(t, "customers of two books", client.do(tokenFor(t, env.users.bookkeeper), http.MethodPost, srPreviewURL,
		srPreviewBody(statementTypeOpenItems, srDay, "", "", env.aspen.Id, birchB)),
		http.StatusBadRequest, msgDocumentsOfTwoBooks)
}
