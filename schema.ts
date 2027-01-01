import { defineSchema } from '@ferrobase/client/schema'
// A relative path: Ferrobase refuses an import by a package name in a schema
import { bookCollections } from './schema/books'
import { ledgerCollections } from './schema/ledger'
import { masterCollections } from './schema/masters'

export default defineSchema({ ...bookCollections, ...ledgerCollections, ...masterCollections })
