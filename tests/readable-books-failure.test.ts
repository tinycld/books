import { describe, expect, it, vi } from 'vitest'
import { createFailureReporter } from '../tinycld/books/lib/readable-books-failure'

describe('createFailureReporter', () => {
    it('reports one failure once for many observers', () => {
        const report = vi.fn()
        const observe = createFailureReporter(report)
        for (let frame = 0; frame < 4; frame++) observe('failed')
        expect(report).toHaveBeenCalledTimes(1)
    })

    it('does not report again for an observer that mounts during the failure', () => {
        const report = vi.fn()
        const observe = createFailureReporter(report)
        observe('failed')
        observe('loading')
        observe('failed')
        expect(report).toHaveBeenCalledTimes(1)
    })

    it('reports a new failure after a success', () => {
        const report = vi.fn()
        const observe = createFailureReporter(report)
        observe('failed')
        observe('ready')
        observe('failed')
        expect(report).toHaveBeenCalledTimes(2)
    })

    it('does not report without a failure', () => {
        const report = vi.fn()
        const observe = createFailureReporter(report)
        observe('loading')
        observe('ready')
        expect(report).not.toHaveBeenCalled()
    })
})
