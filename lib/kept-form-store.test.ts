import { describe, expect, it } from 'vitest'
import { createKeptForms, type UserSource } from '../stores/kept-form-store'

function session(first: string) {
    let db: { url: string; userId: string; isClosed: boolean } | null = null
    const listeners = new Set<() => void>()
    const source: UserSource = {
        current: () => db,
        subscribe: listener => {
            listeners.add(listener)
            return () => listeners.delete(listener)
        },
    }
    const signIn = (userId: string | null) => {
        if (db) db.isClosed = true
        db = userId === null ? null : { url: 'http://server', userId, isClosed: false }
        for (const listener of listeners) listener()
    }
    signIn(first)
    return { source, signIn, close: () => db && Object.assign(db, { isClosed: true }) }
}

describe('a kept form belongs to the user who typed it', () => {
    it('is read and written while that user is signed in', () => {
        const { source, signIn } = session('ann')
        const forms = createKeptForms<string>(source)
        const ann = forms.open()
        ann.keep('new', 'text')
        // The app connects again: another `Db` of the same user
        signIn('ann')
        ann.keep('new', 'more text')
        expect(forms.open().read('new')).toBe('more text')
    })

    it('goes at a change of the user, and the writer of before writes nothing', () => {
        const { source, signIn } = session('ann')
        const forms = createKeptForms<string>(source)
        const ann = forms.open()
        ann.keep('new', 'text of ann')
        signIn(null)
        ann.keep('new', 'late')
        signIn('bob')
        ann.keep('new', 'later')
        expect(forms.open().read('new')).toBeUndefined()
        expect(ann.read('new')).toBeUndefined()
    })

    it('writes nothing after the same user signed out and in again', () => {
        const { source, signIn } = session('ann')
        const forms = createKeptForms<string>(source)
        const before = forms.open()
        signIn(null)
        signIn('ann')
        before.keep('new', 'late')
        forms.open().keep('other', 'text')
        before.drop('other')
        expect(forms.open().read('new')).toBeUndefined()
        expect(forms.open().read('other')).toBe('text')
    })

    it('writes nothing when the session is closed and the app has not heard of it yet', () => {
        const { source, close } = session('ann')
        const forms = createKeptForms<string>(source)
        const ann = forms.open()
        close()
        ann.keep('new', 'late')
        expect(forms.open().read('new')).toBeUndefined()
    })
})
