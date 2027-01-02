// Which node each cell of the lines has, so that Enter and a new line can move the focus
import type { LineColumn } from '../shared/entry-lines'

export interface FocusNode {
    focus(): void
}

/** A focus for a cell that is not there yet (a new line) waits until the cell comes. */
export function createFocusRegistry() {
    const nodes = new Map<string, FocusNode>()
    let pending: string | null = null
    return {
        /** `key` is the id of the line, which stays when the line moves */
        register(key: string, column: LineColumn) {
            const cell = `${key}:${column}`
            return (node: FocusNode | null) => {
                if (!node) {
                    nodes.delete(cell)
                    return
                }
                nodes.set(cell, node)
                if (pending === cell) {
                    pending = null
                    node.focus()
                }
            }
        },
        /** False: the cell is not there, and gets the focus when it comes */
        focus(key: string, column: LineColumn) {
            const cell = `${key}:${column}`
            const node = nodes.get(cell)
            if (node) {
                pending = null
                node.focus()
            } else pending = cell
            return node !== undefined
        },
    }
}

export type FocusRegistry = ReturnType<typeof createFocusRegistry>
