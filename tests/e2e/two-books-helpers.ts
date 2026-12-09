import { expect, type Locator, type Page } from '@playwright/test'
import { isPhone, swipeFromLeftEdge } from './account-register-helpers'
import { waitForBooksLanding } from './books-nav-helpers'

// Shared by the two-book e2e: the owner reads the e2e book and the seeded second book.

// Every mounted copy of a book's stack, shown or covered (a covered screen stays mounted).
export function bookStacks(page: Page, slug: string): Locator {
    return page.locator(`[data-testid="books-book-stack-${slug}"]`)
}

// The phone's Books menu, the drawer, opened with a swipe from the left edge.
// ActivePkgSync closes the drawer on every route change, so the caller waits until Books
// has left its bare landing, and the swipe waits until the drawer is mounted.
async function openDrawer(page: Page): Promise<Locator> {
    const panel = page.getByTestId('mobile-drawer-panel')
    await panel.waitFor({ state: 'attached' })
    await swipeFromLeftEdge(page)
    await expect.poll(async () => (await panel.boundingBox())?.x).toBe(0)
    return panel
}

// Opens the book switcher and chooses a book (desktop sidebar, or the phone drawer).
export async function switchToBook(page: Page, slug: string): Promise<void> {
    await waitForBooksLanding(page)
    const scope = isPhone(page) ? await openDrawer(page) : page
    await scope.getByTestId('books-book-switcher').filter({ visible: true }).click()
    await page.getByTestId(`books-book-switcher-item-${slug}`).filter({ visible: true }).click()
}

// Searches the palette for text and presses the first Books hit.
export async function openSearchHit(page: Page, text: string): Promise<void> {
    await page.keyboard.press('/')
    // The palette focuses its input a frame after it shows; keys typed before that
    // frame are lost.
    const dialog = page.getByRole('dialog', { name: 'Search' })
    await expect(dialog.getByRole('textbox')).toBeFocused()
    const searched = page.waitForResponse(
        r =>
            r.url().includes('/api/search') &&
            r.status() === 200 &&
            new URL(r.url()).searchParams.get('q') === text
    )
    await page.keyboard.type(text)
    await searched
    await page.getByRole('option').filter({ hasText: text }).first().click()
}
