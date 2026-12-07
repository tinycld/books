import { BookScope } from '../components/book/BookScope'
import { SetupParts } from '../components/setup/SetupParts'
import { useBooksAccess } from '../hooks/useBooksAccess'
import { useSetupCompleted } from '../hooks/useSetupCompleted'

// The first-run wizard calls these on every render of every step.
export function useIsStepDone(): boolean | undefined {
    return useSetupCompleted()
}

export function useIsStepVisible(): boolean | undefined {
    const access = useBooksAccess()
    return access.isReady ? access.isAdmin : undefined
}

// The core first-run wizard has no book in its URL; a fresh install holds one book, the
// oldest, so the step sets up that one.
export default function SetupAccountingStep({ next }: { next?: () => void }) {
    return (
        <BookScope pick="first">
            <SetupParts next={next} />
        </BookScope>
    )
}
