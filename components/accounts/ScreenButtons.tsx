// The two buttons of the chart with a key, which the toolbar, the title of a phone and an empty chart show
import { openPage } from '@tinycld/core/client/lib/open-page'
import type { ScopeOwner } from '@tinycld/core/client/lib/shortcuts'
import { ShortcutButton } from '@tinycld/core/client/ui/shortcut-button'
import { useBookHref } from '../../hooks/use-book'
import { useAccountsUiStore } from '../../stores/accounts-ui-store'

const NEW = { keys: 'n', scope: 'list' } as const
const IMPORT = { keys: 'i', scope: 'list' } as const

interface NewProps {
    isVisible: boolean
    testID?: string
    scope: ScopeOwner
}

export function NewAccountButton({ isVisible, testID, scope }: NewProps) {
    const openNew = useAccountsUiStore(s => s.openNew)
    if (!isVisible) return null
    return (
        <ShortcutButton
            label="New account"
            size="sm"
            testID={testID}
            shortcut={NEW}
            scopeOwner={scope}
            serverAction
            onPress={() => openNew()}
        />
    )
}

export function ImportButton({
    label,
    testID,
    scope,
}: {
    label: string
    testID: string
    scope: ScopeOwner
}) {
    const href = useBookHref()
    return (
        <ShortcutButton
            label={label}
            variant="outline"
            size="sm"
            testID={testID}
            shortcut={IMPORT}
            scopeOwner={scope}
            onPress={() => openPage(href('accounts/import'))}
        />
    )
}
