// The list of lines of the entry form: add, remove, move and the walk of the focus. Its actions keep their identity, so
// that a line renders again only for its own change
import { useFieldArray } from '@tinycld/core/client/ui/form'
import { useRef, useState } from 'react'
import type { UseFormReturn } from 'react-hook-form'
import { emptyLine } from '../lib/entry-values'
import { createFocusRegistry } from '../lib/line-focus'
import { type LineColumn, nextCell } from '../shared/entry-lines'
import type { EntryFormValues } from '../shared/entry-schema'

export function useEntryLines(form: UseFormReturn<EntryFormValues>) {
    const { fields, append, remove, swap } = useFieldArray({
        control: form.control,
        name: 'lines',
        keyName: 'key',
    })
    const latest = useRef({ append, remove, swap })
    latest.current = { append, remove, swap }

    const [actions] = useState(() => {
        const focus = createFocusRegistry()
        const lineId = (index: number) => form.getValues(`lines.${index}.id`)
        // A message about the whole entry is checked again only while it shows, so a clean form is not checked early
        const recheck = () => {
            if (form.getFieldState('lines').error) void form.trigger('lines')
        }
        const add = () => {
            const line = emptyLine()
            latest.current.append(line, { shouldFocus: false })
            focus.focus(line.id, 'account')
        }
        const move = (index: number, direction: -1 | 1) => {
            latest.current.swap(index, index + direction)
            recheck()
        }
        return {
            register: focus.register,
            add,
            remove: (index: number) => {
                latest.current.remove(index)
                recheck()
            },
            moveUp: (index: number) => move(index, -1),
            moveDown: (index: number) => move(index, 1),
            focus: focus.focus,
            /** Enter in a cell */
            next: (index: number, column: LineColumn) => {
                const next = nextCell(index, column)
                if (next.index >= form.getValues('lines').length) add()
                else focus.focus(lineId(next.index), next.column)
            },
            recheck,
        }
    })
    return { fields, actions }
}

export type LineActions = ReturnType<typeof useEntryLines>['actions']
