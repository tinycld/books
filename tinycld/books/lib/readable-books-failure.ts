export type ReadState = 'failed' | 'loading' | 'ready'

// The readable-books read is shared: many mounted frames and screens observe one failed
// query. This reports that failure once, not once per observer. Only a real success re-arms
// the report for the next failure: an observer that mounts during the outage is still
// loading, and that is not a recovery.
export function createFailureReporter(report: () => void) {
    let isReported = false
    return (state: ReadState) => {
        if (state === 'ready') isReported = false
        if (state !== 'failed' || isReported) return
        isReported = true
        report()
    }
}
