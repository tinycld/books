import type { Href } from 'one'
import { bookHref } from './book-href'

/** The address of a report in a book. `params` are values of the params of the report, by their ids. */
export function reportHref(
    slug: string,
    reportId: string,
    params: Readonly<Record<string, string>> = {}
): Href {
    // `p-` is the prefix that core's report view gives a param in its address
    const query = new URLSearchParams(
        Object.entries(params).map(([id, value]) => [`p-${id}`, value])
    ).toString()
    const path = `reports/${reportId}`
    return bookHref(slug, query === '' ? path : `${path}?${query}`)
}
