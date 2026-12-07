import path from 'node:path'
import appConfig from '@tinycld/core/vitest-config'
import { mergeConfig } from 'vitest/config'

// Package-scoped vitest: inherit the app shell's canonical aliases (so
// @tinycld/core/* etc. resolve identically), then add this package's own
// `~/*` source alias and scope the run to this package's tests/.
export default mergeConfig(appConfig, {
    resolve: {
        alias: [{ find: /^~\/(.+)$/, replacement: path.resolve(import.meta.dirname, '$1') }],
    },
    test: {
        root: import.meta.dirname,
        include: ['tests/**/*.test.{ts,tsx}'],
        setupFiles: [path.resolve(import.meta.dirname, 'tests/setup-cleanup.ts')],
    },
})
