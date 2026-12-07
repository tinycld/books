package books

import "tinycld.org/core/quota"

// quotaSources lists the Books collections whose rows hold stored bytes: the
// bank statement files, the bill and expense attachments, and each book's
// logo (logo_size, stamped by book_brand.go). They have no
// OwnerField, because they are the company's records, not a person's: they
// count toward the organization total only, and a person who uploaded one does
// not carry it. A later collection that stores files adds its source here;
// registrations_test.go fails until it does.
func quotaSources() []quota.Source {
	return []quota.Source{
		{Slug: "books", Collection: "books_bank_files", SizeField: "size"},
		{Slug: "books", Collection: attachmentsCollection, SizeField: "size"},
		{Slug: "books", Collection: "books_settings", SizeField: "logo_size"},
	}
}
