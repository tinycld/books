// A small book with posted entries in two fiscal years, for the tests of the numbers of the reports. Only test files
// import this file

import { type Ledger, type LineOf, startLedger } from './ledger-world'
import { reportCalls } from './report-calls'

export async function startReportBook() {
    const ledger = await startLedger()
    const calls = reportCalls(ledger)
    const { main } = ledger.books

    const named = (type: 'bank' | 'income' | 'expense' | 'equity', name: string) =>
        ledger.account(type, { name, full_name: name, name_key: `:${name.toLowerCase()}` })

    async function post(date: string, lines: LineOf[], memo = '') {
        const draft = await ledger.draft(lines, { date, memo })
        await ledger.post(draft)
        return draft
    }

    return { ledger, calls, main, named, post }
}

export type ReportBook = Awaited<ReturnType<typeof startReportBook>>
export type { Ledger }
