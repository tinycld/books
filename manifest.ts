import { defineManifest } from '@ferrobase/client/manifest'

export default defineManifest({
    name: 'books',
    version: '1.0.0',
    description: 'Accounting for your company',
    peerVersions: { ferrobase: '>=0.0.1 <1', core: '>=1.0.0 <2' },
    server: 'server/index.ts',
    client: {
        nav: { label: 'Books', icon: 'book-open', order: 30 },
        slots: { 'core.packageKey': 'client/package-key' },
    },
})
