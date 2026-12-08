import { expect, type Locator, type Page } from '@playwright/test'

// The bare /a/books or /a/books/<slug>, before it moves on (an optional trailing slash,
// query or hash).
const BOOKS_LANDING = /\/a\/books(\/[a-z0-9-]+)?\/?(?:[?#].*)?$/

// The bare /a/books renders nothing: once focused it replaces its own entry with the
// dashboard (screens/index.tsx, useLandOnRoute). The sidebar shows before that, and a press
// in that window pushes over the empty landing, so the dashboard, the stack root, never
// mounts and a later helper that waits on it finds nothing. Waits until Books has left the
// bare landing; on any other page it returns at once.
export async function waitForBooksLanding(page: Page): Promise<void> {
    await expect(page).not.toHaveURL(BOOKS_LANDING)
}

// Presses the Books sidebar item `books-nav-<slug>` once Books shows a screen: the visible
// one on the page, or the one inside `scope` (the phone's Books menu).
export async function pressBooksNav(page: Page, slug: string, scope?: Locator): Promise<void> {
    await waitForBooksLanding(page)
    await (scope ?? page).getByTestId(`books-nav-${slug}`).filter({ visible: true }).click()
}
