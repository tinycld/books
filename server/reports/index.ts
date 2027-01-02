// The reports of books: core's engine runs them at `/api/books/reports/…`

import { routes } from 'ferrobase:server'
import { provideReportSource } from '@tinycld/core/server/reports/registry'
import { sources } from './sources'

for (const source of sources) provideReportSource({ routes }, source)
