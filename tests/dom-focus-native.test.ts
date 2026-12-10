import { Platform } from 'react-native'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { activeElementMatches, releaseDomFocus } from '../tinycld/books/lib/dom-focus'
import { focusPressesKey } from '../tinycld/books/lib/review-shortcuts'

// On a React Native build `document` exists but is not a DOM: a crypto library sets
// `global.document = { attachEvent }` and the app's DOM shim adds `documentElement`.
// It has no `activeElement`, and `HTMLElement` is not defined. A hardware-keyboard
// Enter on an iPad reaches these helpers, so they must answer "no DOM focus" there.
describe('DOM focus helpers on native', () => {
    const realOS = Platform.OS
    const hadDocument = 'document' in globalThis

    beforeEach(() => {
        Object.assign(Platform, { OS: 'ios' })
        Object.assign(globalThis, {
            document: { attachEvent: () => {}, documentElement: { style: {} } },
        })
    })

    afterEach(() => {
        Object.assign(Platform, { OS: realOS })
        if (!hadDocument) Reflect.deleteProperty(globalThis, 'document')
    })

    it('says no focused element presses Enter or Space', () => {
        expect(focusPressesKey('Enter')).toBe(false)
        expect(focusPressesKey('Space')).toBe(false)
    })

    it('says the focused element matches no selector', () => {
        expect(activeElementMatches('[data-testid]')).toBe(false)
    })

    it('releases no focus', () => {
        expect(() => releaseDomFocus()).not.toThrow()
    })
})
