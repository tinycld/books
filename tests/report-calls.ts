// The calls of the report routes of books, for the server tests. Only test files import this file

import { emailOf, OWNER, type PersonName } from '../server/test-books'
import type { Ledger } from './ledger-world'

export interface Cells {
    [column: string]: unknown
}

export interface RunAnswer {
    error?: { code: string; message: string }
    rows?: { kind: string; label?: string; cells: Cells }[]
    heading?: string
    params?: Record<string, unknown>[]
    columns?: Record<string, unknown>[]
    options?: { value: string; label: string; group?: string }[]
}

export const TODAY = '2030-05-20'

export type Who = PersonName | 'owner'

/** One call of a report route as a person. `text` is the body of the answer. */
export function reportCalls({ server }: Pick<Ledger, 'server'>) {
    const sessions = new Map<Who, ReturnType<typeof server.signInAs>>()
    const session = (who: Who) => {
        let found = sessions.get(who)
        if (found === undefined) {
            found = server.signInAs(who === 'owner' ? OWNER : emailOf(who))
            sessions.set(who, found)
        }
        return found
    }

    async function call(who: Who, route: 'run' | 'param-options' | 'export', body: object) {
        const { fetch } = await session(who)
        // raw write: a server test calls the routes of the reports, and no screen is there
        const answer = await fetch(`/api/books/reports/${route}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
        })
        const text = await answer.text()
        const json = answer.headers.get('content-type')?.includes('json')
        return { status: answer.status, text, body: (json ? JSON.parse(text) : {}) as RunAnswer }
    }

    const queryOf = (book: string | undefined) => (book === undefined ? {} : { book })

    const run = (who: Who, book: string | undefined, spec: object, params: object = {}) =>
        call(who, 'run', { spec, params, query: queryOf(book), options: { today: TODAY } })

    const options = (who: Who, book: string | undefined, spec: object, param: string) =>
        call(who, 'param-options', { spec, param, query: queryOf(book), today: TODAY })

    /** An export needs a saved report: one of the person, written by the server. */
    async function exportOf(who: Who, book: string | undefined, spec: object) {
        const { id: owner } = await session(who)
        const report = await server.records.create('core/reports', {
            owner,
            title: 'A saved report',
            spec,
        })
        return call(who, 'export', {
            reportId: report.id,
            format: 'csv',
            query: queryOf(book),
            options: { today: TODAY },
            hour12: false,
        })
    }

    return { session, call, run, options, exportOf }
}
