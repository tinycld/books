// The readable-books read is shared: many mounted frames and screens observe one failed
// query. This reports that failure once, not once per observer. A later success re-arms
// the report for the next failure.
export function createFailureReporter(report: () => void) {
    let isReported = false
    return (isError: boolean) => {
        if (!isError) {
            isReported = false
            return
        }
        if (isReported) return
        isReported = true
        report()
    }
}
