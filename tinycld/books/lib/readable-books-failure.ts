export type ReadState = 'failed' | 'loading' | 'ready'

// The readable-books read is shared: many mounted frames and screens observe it, and each
// owns its own live query. This reports a failure once, not once per observer. Only a real
// success re-arms the report for the next failure, and only when no observer is still
// failed: an observer that mounts during the outage is still loading, and one observer
// that is ready while another is failed is not a recovery.
export function createFailureReporter<Key>(report: () => void) {
    const states = new Map<Key, ReadState>()
    let isReported = false
    const settle = () => {
        const all = [...states.values()]
        if (all.includes('failed')) {
            if (isReported) return
            isReported = true
            report()
            return
        }
        if (all.includes('ready')) isReported = false
    }
    return {
        observe(key: Key, state: ReadState) {
            states.set(key, state)
            settle()
        },
        forget(key: Key) {
            states.delete(key)
            settle()
        },
    }
}
