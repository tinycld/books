import { defineSchema } from '@ferrobase/client/schema'
// A relative path: Ferrobase refuses an import by a package name in a schema
import { bookCollections } from './schema/books'
import { ledgerCollections } from './schema/ledger'

export default defineSchema({ ...bookCollections, ...ledgerCollections })
