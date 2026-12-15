import { log } from '@tinycld/core/lib/logger'

export interface RegistryRow {
    status: string
    updated: string
}

export interface RegistryDetail {
    registryStatus: string
    registryAgeSeconds?: number
}

// The Books row of pkg_registry when the readable books did not load. The server had no
// books_books collection (404), yet the app opened Books. The open causes: no row (the app
// showed every package it was built with), a row changed seconds before (an install whose
// migrations had not run yet), or a row active for long (the migrations never ran).
export async function readRegistryDetail(
    read: () => Promise<RegistryRow | undefined>,
    now: number
): Promise<RegistryDetail> {
    let row: RegistryRow | undefined
    try {
        row = await read()
    } catch {
        return { registryStatus: 'unread' }
    }
    if (!row) return { registryStatus: 'none' }
    // PocketBase writes a space between the date and the time, which Hermes does not parse.
    const updated = Date.parse(row.updated.replace(' ', 'T'))
    if (Number.isNaN(updated)) return { registryStatus: row.status }
    return { registryStatus: row.status, registryAgeSeconds: Math.round((now - updated) / 1000) }
}

export async function reportReadFailure(read: () => Promise<RegistryRow | undefined>) {
    const detail = await readRegistryDetail(read, Date.now())
    log.error('books.books', 'the readable books did not load', { ...detail })
}
