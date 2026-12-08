import type { Locator, Page } from '@playwright/test'

// A test id on the screen shown. Books draws its screens, reports too, in a stack: the
// earlier screens stay mounted, hidden, under the one shown, with the same test ids.
export function shownTestId(page: Page, testId: string): Locator {
    return page.getByTestId(testId).filter({ visible: true })
}
