import { defineSchema } from '@ferrobase/client/schema'
// A relative path: Ferrobase refuses an import by a package name in a schema
import { bookCollections } from './schema/books'

export default defineSchema({ ...bookCollections })
