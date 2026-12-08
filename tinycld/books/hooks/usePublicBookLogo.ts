import { useQuery } from '@tanstack/react-query'
import { log } from '@tinycld/core/lib/logger'
import { getResolvedAddress } from '@tinycld/core/lib/server-address'
import { serverFetch } from '@tinycld/core/lib/server-fetch'
import { type PublicPageKind, publicLogoPath } from '../lib/public-page'

// The logo route may answer 404 (no book logo and no organization logo), so the page asks
// first and draws an image only for a logo that exists: an image that fails to load would
// leave a broken box. The route lets the browser keep the file for a while
// (writeBookLogo), so the image's own request is served from that cache.
async function fetchLogoUrl(url: string): Promise<string | null> {
    const response = await serverFetch(url)
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`Logo request failed (${response.status})`)
    return url
}

/**
 * The logo a customer's page shows: the one the document's book prints, through the
 * signed-out token route. The page has no user, so this is no per-user read.
 */
export function usePublicBookLogo(kind: PublicPageKind, token: string): string | null {
    const url = `${getResolvedAddress() ?? ''}${publicLogoPath(kind, token)}`
    const { data } = useQuery({
        queryKey: ['books.public-logo', kind, token],
        queryFn: async () => {
            try {
                return await fetchLogoUrl(url)
            } catch (error) {
                // The page still works without the logo; only the report is needed.
                log.warn('books.public-logo', 'logo not loaded', { kind, error: String(error) })
                return null
            }
        },
        staleTime: 5 * 60_000,
    })
    return data ?? null
}
