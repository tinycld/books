// Each report of books waits for this module, so it names no screen
import { reportHostOf } from '../lib/report-host'
import { useBookStore } from '../stores/book-store'

export default reportHostOf(useBookStore.getState)
