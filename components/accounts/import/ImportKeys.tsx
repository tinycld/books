// A button of the import with its key
import type { ScopeOwner } from '@tinycld/core/client/lib/shortcuts'
import { type ButtonShortcut, ShortcutButton } from '@tinycld/core/client/ui/shortcut-button'

export const KEYS = {
    choose: { keys: 'o', scope: 'list' },
    copy: { keys: 'c', scope: 'list' },
    cancel: { keys: 'Escape', scope: 'list' },
    back: { keys: 'b', scope: 'list' },
    next: { keys: '$mod+Enter', scope: 'list' },
} as const satisfies Record<string, ButtonShortcut>

interface ImportButtonProps {
    label: string
    shortcut: ButtonShortcut
    scope: ScopeOwner
    onPress: () => void
    variant?: 'outline'
    testID?: string
    isDisabled?: boolean
    serverAction?: boolean
}

export function KeyButton({ shortcut, scope, ...button }: ImportButtonProps) {
    return <ShortcutButton size="sm" shortcut={shortcut} scopeOwner={scope} {...button} />
}
