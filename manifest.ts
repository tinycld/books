import { defineManifest } from '@ferrobase/client/manifest'

export default defineManifest({
    name: 'books',
    version: '1.0.0',
    description: 'Accounting for your company',
    peerVersions: { ferrobase: '>=0.0.1 <1', core: '>=1.0.0 <2' },
    server: 'server/index.ts',
    // A number of a document comes from one `UPDATE … RETURNING`
    capabilities: { sql: true },
    client: {
        nav: { label: 'Books', icon: 'book-open', order: 30 },
        slots: { 'core.packageKey': 'client/package-key' },
        settings: [
            { id: 'access', label: 'Access', component: 'settings/access' },
            { id: 'books', label: 'Books', component: 'settings/books' },
        ],
    },
})
