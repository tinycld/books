import { BookScope } from '../components/book/BookScope'
import { BooksSection } from '../components/settings/BooksSection'
import { PanelScroller } from '../components/settings/SectionPanel'

// The section spans books, so it has no book picker. The scope only gives any Books hook
// below it a book in core Settings, which has no book in its URL.
export default function BooksSettingsPanel() {
    return (
        <PanelScroller>
            <BookScope>
                <BooksSection />
            </BookScope>
        </PanelScroller>
    )
}
