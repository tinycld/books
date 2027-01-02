// E, V and R on the page of an entry, for the actions that it offers
import { useRegisterShortcuts, useShortcutScope } from '@tinycld/core/client/lib/shortcuts'
import { useId, useRef, useState } from 'react'
import { READ_KEY_LABELS, READ_KEYS, type ReadKeyAction } from '../lib/entry-shortcuts'

export function useReadViewKeys(run: Partial<Record<ReadKeyAction, () => void>>) {
    const owner = useShortcutScope('thread')
    const instance = useId()
    const latest = useRef(run)
    latest.current = run
    const [shortcuts] = useState(() =>
        (Object.keys(READ_KEYS) as ReadKeyAction[]).map(action => ({
            id: `books.entry-view.${instance}.${action}`,
            keys: READ_KEYS[action],
            scope: 'thread' as const,
            description: READ_KEY_LABELS[action],
            group: 'Journal entry',
            when: () => latest.current[action] !== undefined,
            run: () => latest.current[action]?.(),
        }))
    )
    useRegisterShortcuts(shortcuts, owner)
}
