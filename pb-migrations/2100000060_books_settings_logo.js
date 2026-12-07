/// <reference path="../../tinycld/server/pb_data/types.d.ts" />
// A book's own logo. The PDFs and the emails of a book's documents print it,
// and the organization's logo (org_branding) when the book has none
// (server/book_brand.go). The size cap and the types are the org logo's, the
// images core branding.ReadLogo embeds: a larger or other file would be
// stored and then never printed.
//
// The file is protected: the settings are a book's private business data. Its
// one public path is the customer link's logo route, which checks the link
// token (server/pdf_routes.go).
//
// logo_size is the stored logo's byte count, which the storage quota counts
// (server/quota.go). The server sets it from the upload, whatever the client
// sent (server/book_brand.go).

migrate(
    app => {
        const collection = app.findCollectionByNameOrId('books_settings')
        collection.fields.add(
            new FileField({
                name: 'logo',
                maxSelect: 1,
                maxSize: 2097152,
                mimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
                protected: true,
            })
        )
        collection.fields.add(new NumberField({ name: 'logo_size', min: 0, onlyInt: true }))
        app.save(collection)
    },
    app => {
        const collection = app.findCollectionByNameOrId('books_settings')
        collection.fields.removeByName('logo')
        collection.fields.removeByName('logo_size')
        app.save(collection)
    }
)
