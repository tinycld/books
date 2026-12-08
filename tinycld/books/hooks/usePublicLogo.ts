import { useQuery } from '@tanstack/react-query'
import { getResolvedAddress } from '@tinycld/core/lib/server-address'
import { serverFetch } from '@tinycld/core/lib/server-fetch'
import { useOrgInfo } from '@tinycld/core/lib/use-org-info'
import { logoUrlOf, type PublicPageKind, publicLogoPath } from '../lib/public-page'

// The logo route answers 404 when the book has no logo of its own, so the page asks first
// and draws the book's image only for a logo that exists: an image that fails to load would
// leave a broken box. The route lets the browser keep the file for a while
// (writeBookLogo), so the image's own request is served from that cache.
async function fetchLogoUrl(url: string): Promise<string | null> {
    return logoUrlOf(await serverFetch(url), url)
}

export type PublicLogo =
    | { kind: 'none' }
    | { kind: 'book'; url: string }
    | { kind: 'org'; org: NonNullable<ReturnType<typeof useOrgInfo>['org']> }

/**
 * The logo a customer's page shows: the book's own, through the signed-out token route,
 * else the organization logo with its crop, else none. Nothing shows until the route has
 * answered, so the organization logo never flashes before a book logo. The page has no
 * user, so this is no per-user read.
 */
export function usePublicLogo(kind: PublicPageKind, token: string): PublicLogo {
    const { org } = useOrgInfo()
    const url = `${getResolvedAddress() ?? ''}${publicLogoPath(kind, token)}`
    // Only a 404 means "no book logo" and is kept. A server or network failure is retried and
    // never kept as "no book logo": that would show the organization logo, which in an
    // organization of several companies is another company's brand.
    const { data, isPending, isError } = useQuery({
        queryKey: ['books.public-logo', kind, token],
        queryFn: () => fetchLogoUrl(url),
        staleTime: 5 * 60_000,
    })
    if (isPending || isError) return { kind: 'none' }
    if (data) return { kind: 'book', url: data }
    // Core OrgLogo draws an initials avatar when the deployment has no logo; the page shows
    // a logo only when one is set.
    if (org?.logoUrl) return { kind: 'org', org }
    return { kind: 'none' }
}
