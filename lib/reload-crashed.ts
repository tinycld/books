/**
 * `reload` of a query refuses a collection that crashed. A cleanup ends the crash, and the next query then starts the
 * collection again.
 */
export async function reloadCrashed(
    source: { status: string; cleanup: (options?: { dependents?: boolean }) => Promise<void> },
    query:
        | { status: string; cleanup: () => Promise<void>; reload(): Promise<void> }
        | null
        | undefined
): Promise<void> {
    if (source.status === 'crashed') await source.cleanup({ dependents: true })
    if (query?.status === 'crashed') await query.cleanup()
    await query?.reload()
}
