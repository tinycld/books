import { BookScope } from '../components/book/BookScope'
import { SetupParts } from '../components/setup/SetupParts'
import { useBooksAccessIn } from '../hooks/useBooksAccess'
import { useReadableBooks } from '../hooks/useReadableBooks'
import { useSetupCompletedIn } from '../hooks/useSetupCompleted'
import { defaultBook } from '../lib/book-routes'

// The core first-run wizard has no book in its URL and no book around it; a fresh install
// holds one book, the oldest, so the step and its state act on that one (Q55). The same
// choice as BookScope's pick="first", so the step's state and its body name one book.
function useFirstBookId() {
    return defaultBook(useReadableBooks().books)?.id
}

// The first-run wizard calls these on every render of every step.
export function useIsStepDone(): boolean | undefined {
    return useSetupCompletedIn(useFirstBookId())
}

export function useIsStepVisible(): boolean | undefined {
    const access = useBooksAccessIn(useFirstBookId())
    return access.isReady ? access.isAdmin : undefined
}

export default function SetupAccountingStep({ next }: { next?: () => void }) {
    return (
        <BookScope pick="first">
            <SetupParts next={next} />
        </BookScope>
    )
}
