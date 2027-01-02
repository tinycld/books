// The keys of the entry form. It owns a `compose` scope, so a dialog or a sheet above it stops them
import { useRegisterShortcuts, useShortcutScope } from '@tinycld/core/client/lib/shortcuts'
import { useId, useRef, useState } from 'react'
import { FORM_KEY_LABELS, FORM_KEYS, type FormKeyAction } from '../lib/entry-shortcuts'

/** An action with no function has no button, so its key does nothing. */
export function useEntryFormKeys(run: Partial<Record<FormKeyAction, () => void>>) {
    const owner = useShortcutScope('compose')
    const instance = useId()
    const latest = useRef(run)
    latest.current = run
    const [shortcuts] = useState(() =>
        (Object.keys(FORM_KEYS) as FormKeyAction[]).map(action => ({
            id: `books.entry-form.${instance}.${action}`,
            keys: FORM_KEYS[action],
            scope: 'compose' as const,
            description: FORM_KEY_LABELS[action],
            group: 'Journal entry',
            allowInInputs: true,
            // Save has no condition, so the browser never gets the key and never asks to save the page
            when: action === 'saveDraft' ? undefined : () => latest.current[action] !== undefined,
            run: () => latest.current[action]?.(),
        }))
    )
    useRegisterShortcuts(shortcuts, owner)
}
