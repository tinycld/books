package books

import (
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"tinycld.org/core/branding"
)

// registerBookLogoSize keeps books_settings.logo_size, which the storage quota
// counts (quota.go), equal to the stored logo's byte count, as the attachment
// and bank file hooks stamp their size from the upload. Model hooks, so every
// write (REST, a batch, Go) is stamped and a client's own value never stays.
//
// The quota hooks read logo_size in the same OnRecordCreate and
// OnRecordUpdate chains, so the stamp must run first. It does because hooks
// run in the order they are bound, and core binds quota.Register after
// RegisterExtras, which binds these (coreserver/server.go). Bound after the
// quota, the quota would count the client's value, or 0.
func registerBookLogoSize(app core.App) {
	app.OnRecordCreate("books_settings").BindFunc(func(e *core.RecordEvent) error {
		stampLogoSize(e.Record, 0)
		return e.Next()
	})
	app.OnRecordUpdate("books_settings").BindFunc(func(e *core.RecordEvent) error {
		stampLogoSize(e.Record, e.Record.Original().GetInt("logo_size"))
		return e.Next()
	})
}

// stampLogoSize sets logo_size from a new upload, to 0 with no logo, and else
// back to stored: the size of the logo the row already holds.
func stampLogoSize(r *core.Record, stored int) {
	switch files := r.GetUnsavedFiles("logo"); {
	case len(files) > 0:
		r.Set("logo_size", files[0].Size)
	case r.GetString("logo") == "":
		r.Set("logo_size", 0)
	default:
		r.Set("logo_size", stored)
	}
}

// bookBrand is the identity a book's documents print: the organization's
// branding with the book's own logo (books_settings.logo) and business name
// in place of the org's when the book sets them. A logo core would not embed
// (unreadable, too large, not an image type) falls back to the org logo, as
// an unset one does.
func bookBrand(app core.App, bookID string) (branding.Org, error) {
	settings, err := settingsRecord(app, bookID)
	if err != nil {
		return branding.Org{}, err
	}
	org := branding.Load(app)
	if logo, mime := branding.ReadLogo(app, settings, "logo"); logo != nil {
		org.Logo, org.LogoType = logo, mime
	}
	if name := strings.TrimSpace(settings.GetString("business_name")); name != "" {
		org.Name = name
	}
	return org, nil
}
