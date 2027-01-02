// The reports of books: core's engine runs them at `/api/books/reports/…`

import { routes } from 'ferrobase:server'
import { provideReportSource, provideShippedReport } from '@tinycld/core/server/reports/registry'
import { balanceSheet } from './balance-sheet'
import { generalLedger } from './general-ledger'
import { sources } from './sources'

for (const source of sources) provideReportSource({ routes }, source)
for (const report of [generalLedger, balanceSheet]) provideShippedReport(report)
