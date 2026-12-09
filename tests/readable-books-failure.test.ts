import { describe, expect, it, vi } from 'vitest'
import { createFailureReporter } from '../tinycld/books/lib/readable-books-failure'

describe('createFailureReporter', () => {
    it('reports one failure once for many observers', () => {
        const report = vi.fn()
        const reporter = createFailureReporter<string>(report)
        for (const observer of ['a', 'b', 'c', 'd']) reporter.observe(observer, 'failed')
        expect(report).toHaveBeenCalledTimes(1)
    })

    it('does not report again for an observer that mounts during the failure', () => {
        const report = vi.fn()
        const reporter = createFailureReporter<string>(report)
        reporter.observe('a', 'failed')
        reporter.observe('b', 'loading')
        reporter.observe('b', 'failed')
        expect(report).toHaveBeenCalledTimes(1)
    })

    it('does not re-arm when one observer is ready while another is still failed', () => {
        const report = vi.fn()
        const reporter = createFailureReporter<string>(report)
        reporter.observe('a', 'failed')
        reporter.observe('b', 'ready')
        reporter.observe('c', 'failed')
        expect(report).toHaveBeenCalledTimes(1)
    })

    it('reports a new failure after every observer recovered', () => {
        const report = vi.fn()
        const reporter = createFailureReporter<string>(report)
        reporter.observe('a', 'failed')
        reporter.observe('a', 'ready')
        reporter.observe('a', 'failed')
        expect(report).toHaveBeenCalledTimes(2)
    })

    it('re-arms when the failed observer unmounts and the others are ready', () => {
        const report = vi.fn()
        const reporter = createFailureReporter<string>(report)
        reporter.observe('a', 'ready')
        reporter.observe('b', 'failed')
        reporter.forget('b')
        reporter.observe('c', 'failed')
        expect(report).toHaveBeenCalledTimes(2)
    })

    it('does not report without a failure', () => {
        const report = vi.fn()
        const reporter = createFailureReporter<string>(report)
        reporter.observe('a', 'loading')
        reporter.observe('a', 'ready')
        expect(report).not.toHaveBeenCalled()
    })
})
