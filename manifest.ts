import { defineManifest } from '@ferrobase/client/manifest'

export default defineManifest({
    name: 'books',
    version: '1.0.0',
    description: 'Accounting for your company',
    peerVersions: { ferrobase: '>=0.0.1 <1', core: '>=1.0.0 <2' },
    server: 'server/index.ts',
    // A number of a document comes from one `UPDATE … RETURNING`
    capabilities: { sql: true },
    config: {
        jobRunMs: {
            type: 'int',
            default: 5000,
            description:
                'The time, in milliseconds, after which a run of a job of the ledger (the automatic reversals, the rebuild of the balances) goes on in a new job',
        },
    },
    client: {
        nav: { label: 'Books', icon: 'book-open', order: 30 },
        slots: {
            'core.packageKey': 'client/package-key',
            'core.guestShares': 'client/guest-shares',
            'core.reportHost': 'client/report-host',
        },
        settings: [
            { id: 'access', label: 'Access', component: 'settings/access' },
            { id: 'books', label: 'Books', component: 'settings/books' },
        ],
    },
})
