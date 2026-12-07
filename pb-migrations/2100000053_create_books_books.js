/// <reference path="../../tinycld/server/pb_data/types.d.ts" />
// Books (companies) and their members.
//
// One org can keep several fully separate sets of books. books_books is a
// book's identity; its settings stay in books_settings (one row per book, from
// 2100000054). default_level is the access a user with no books_book_members
// row gets, capped by their core access (books_access, 2100000056): the
// migrated book gets bookkeeper, which is what every full-access member had
// before books were split, so an upgraded install behaves the same. A new
// book starts at none, so it stays private until someone grants access.
//
// Rules are set by 2100000056, after books_access reads these tables. Until
// the client can pick a book, createRule stays null: there is exactly one book.
const AUTODATES = [
    { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
    { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
]

// The default book's slug comes from the business name; an install that never
// named its business gets "main".
const slugOf = name => {
    const slug = (name || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 31)
        .replace(/-+$/g, '')
    return slug || 'main'
}

migrate(
    app => {
        app.save(
            new Collection({
                id: 'pbc_books_books',
                name: 'books_books',
                type: 'base',
                fields: [
                    { name: 'name', type: 'text', required: true, max: 120 },
                    { name: 'slug', type: 'text', required: true, max: 32, pattern: '^[a-z0-9][a-z0-9-]*$' },
                    {
                        name: 'default_level',
                        type: 'select',
                        required: true,
                        maxSelect: 1,
                        values: ['none', 'read_only', 'bookkeeper'],
                    },
                    { name: 'archived', type: 'bool' },
                    { name: 'sort', type: 'number', onlyInt: true },
                    ...AUTODATES,
                ],
                indexes: ['CREATE UNIQUE INDEX idx_books_books_slug ON books_books (slug)'],
            })
        )
        app.save(
            new Collection({
                id: 'pbc_books_book_members',
                name: 'books_book_members',
                type: 'base',
                fields: [
                    {
                        name: 'book',
                        type: 'relation',
                        required: true,
                        collectionId: 'pbc_books_books',
                        cascadeDelete: true,
                        maxSelect: 1,
                    },
                    {
                        name: 'user',
                        type: 'relation',
                        required: true,
                        collectionId: '_pb_users_auth_',
                        cascadeDelete: true,
                        maxSelect: 1,
                    },
                    {
                        name: 'role',
                        type: 'select',
                        required: true,
                        maxSelect: 1,
                        values: ['read_only', 'bookkeeper', 'admin'],
                    },
                    ...AUTODATES,
                ],
                indexes: [
                    'CREATE UNIQUE INDEX idx_books_book_members_book_user ON books_book_members (book, user)',
                    'CREATE INDEX idx_books_book_members_user ON books_book_members (user)',
                ],
            })
        )

        const settings = app.findRecordById('books_settings', 'bookssettings01')
        const name = settings.getString('business_name')
        const book = new Record(app.findCollectionByNameOrId('books_books'))
        book.set('name', name || 'Books')
        book.set('slug', slugOf(name))
        book.set('default_level', 'bookkeeper')
        book.set('sort', 0)
        app.save(book)
    },
    app => {
        app.delete(app.findCollectionByNameOrId('books_book_members'))
        app.delete(app.findCollectionByNameOrId('books_books'))
    }
)
