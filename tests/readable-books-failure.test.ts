import { describe, expect, it, vi } from 'vitest'
import { createFailureReporter } from '../tinycld/books/lib/readable-books-failure'

describe('createFailureReporter', () => {
    it('reports one failure once for many observers', () => {
        const report = vi.fn()
        const observe = createFailureReporter(report)
        for (let frame = 0; frame < 4; frame++) observe(true)
        expect(report).toHaveBeenCalledTimes(1)
    })

    it('reports a new failure after a success', () => {
        const report = vi.fn()
        const observe = createFailureReporter(report)
        observe(true)
        observe(false)
        observe(true)
        expect(report).toHaveBeenCalledTimes(2)
    })

    it('does not report without a failure', () => {
        const report = vi.fn()
        createFailureReporter(report)(false)
        expect(report).not.toHaveBeenCalled()
    })
})
