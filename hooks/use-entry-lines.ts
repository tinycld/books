// The list of lines of the entry form: add, remove, move and the walk of the focus. Only the lines near the screen are
// mounted, so a walk or a jump can need a scroll first. The actions keep their identity, so that a line renders again
// only for its own change
import type { FlashListRef } from '@shopify/flash-list'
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
    const latest = useRef({ append, remove, swap, count: fields.length })
    latest.current = { append, remove, swap, count: fields.length }
    const list = useRef<FlashListRef<(typeof fields)[number]>>(null)

    const [actions] = useState(() => {
        const focus = createFocusRegistry()
        const lineId = (index: number) => form.getValues(`lines.${index}.id`)
        const scrollTo = (index: number) => {
            if (index >= latest.current.count) return
            void list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false })
        }
        // A new line is not in the list until the form renders again, so the scroll waits a frame
        const go = (index: number, column: LineColumn) => {
            if (focus.focus(lineId(index), column)) return
            requestAnimationFrame(() => scrollTo(index))
        }
        const add = () => {
            const line = emptyLine()
            latest.current.append(line, { shouldFocus: false })
            go(form.getValues('lines').length - 1, 'account')
        }
        return {
            register: focus.register,
            add,
            remove: (index: number) => latest.current.remove(index),
            moveUp: (index: number) => latest.current.swap(index, index - 1),
            moveDown: (index: number) => latest.current.swap(index, index + 1),
            focus: focus.focus,
            /** Enter in a cell */
            next: (index: number, column: LineColumn) => {
                const next = nextCell(index, column)
                if (next.index >= form.getValues('lines').length) add()
                else go(next.index, next.column)
            },
            /** Brings a line into view and gives a cell of it the focus */
            show: (index: number, column: LineColumn) => {
                scrollTo(index)
                focus.focus(lineId(index), column)
            },
        }
    })
    return { fields, list, actions }
}

export type EntryLinesModel = ReturnType<typeof useEntryLines>
export type LineActions = EntryLinesModel['actions']
