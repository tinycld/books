import { FAB } from '@tinycld/core/components/FAB'
import { useBreakpoint } from '@tinycld/core/components/workspace/useBreakpoint'
import { useWorkspaceStore } from '@tinycld/core/lib/stores/workspace-store'
import { Plus } from 'lucide-react-native'
import { useBookPathname } from '../hooks/useBookHref'
import { useNewMenu } from '../hooks/useNewMenu'
import { hidesNewFab } from '../lib/shell-nav'
import { useBooksUIStore } from '../stores/books-ui-store'

// The round New button of the phone layout. The New actions are in the Books sidebar, which
// on a phone is the drawer, and core's drawer has no visible control that opens it (only a
// pan from the left edge). So the button opens the drawer with the New section open, drawn
// first (books-ui-store isNewFirst).
export function NewFab() {
    const isMobile = useBreakpoint() === 'mobile'
    const { isVisible } = useNewMenu()
    const isOnEntry = hidesNewFab(useBookPathname())
    const setDrawerOpen = useWorkspaceStore(s => s.setDrawerOpen)
    const openNew = useBooksUIStore(s => s.openNew)
    const showNewActions = () => {
        // The open clears the New-first flag, so openNew goes second.
        setDrawerOpen(true)
        openNew()
    }

    return (
        <FAB
            icon={Plus}
            accessibilityLabel="New"
            isVisible={isMobile && isVisible && !isOnEntry}
            onPress={showNewActions}
        />
    )
}
