import type { Page, Route } from '@playwright/test'

// Playwright's answer when the request already left the route before the handler acted.
// The route server releases each request still in flight (it sends it on to the network)
// when the page's interception ends: page.unroute or page.unrouteAll removing the last
// handler. With unrouteAll({ behavior: 'wait' }) this also hits a handler the call waits
// for: the first handler that finishes sees an empty route list and ends the
// interception, which releases every other one still in flight (playwright-core 1.64,
// Page._onRoute and Route.removeHandler).
const RELEASED = 'Route is already handled!'

function wasReleased(error: unknown): boolean {
    return error instanceof Error && error.message.includes(RELEASED)
}

// Runs a route handler that can still be in flight when the test ends or removes its
// routes. Closing the context disposes its request context, so a pending route.fetch (or
// the read of its body) fails, and Playwright reports that failure on the next test of
// the worker. A failure after the page or its context started to close is the end of the
// test, not a fault; so is a request that the end of the interception already released,
// which is what the caller asked for. Either request goes to fallback: the closed page
// drops it, and a released request has no other handler left. Any other failure is
// thrown, so a broken fake still fails its own test. Each handler makes one terminal
// call (fulfill, abort, continue or fallback), so the fake itself never handles a route
// twice.
export async function whileOpen(
    page: Page,
    route: Route,
    handle: () => Promise<void>
): Promise<void> {
    try {
        await handle()
    } catch (error) {
        const isClosing = page.isClosed() || page.context().isClosed()
        if (!isClosing && !wasReleased(error)) throw error
        await route.fallback()
    }
}
