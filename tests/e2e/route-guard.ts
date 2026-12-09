import type { Page, Route } from '@playwright/test'

// Runs a route handler that can still be in flight when the test ends. Closing the
// context disposes its request context, so a pending route.fetch (or the read of its
// body) fails, and Playwright reports that failure on the next test of the worker. A
// failure after the page or its context started to close is the end of the test, not a
// fault: the request goes to fallback, and the closed page drops it. Any other failure is
// thrown, so a broken fake still fails its own test.
export async function whileOpen(
    page: Page,
    route: Route,
    handle: () => Promise<void>
): Promise<void> {
    try {
        await handle()
    } catch (error) {
        if (!page.isClosed() && !page.context().isClosed()) throw error
        await route.fallback()
    }
}
