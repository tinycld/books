import { useBookId } from './useBook'
import { usePdfDownload } from './usePdfDownload'

// The Settings "Preview PDF" button: the sample invoice with the saved company
// details and the organization branding of the current book.
export function useDocumentPreview() {
    const book = useBookId()
    const download = usePdfDownload()
    return {
        preview: () => download.mutate({ kind: 'sample', book, fallbackName: 'sample-invoice' }),
        isPending: download.isPending,
        label: download.isPending ? 'Creating PDF…' : 'Preview PDF',
    }
}
