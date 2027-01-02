import { describe, expect, it } from 'vitest'
import { createKeptForms, type UserSource } from '../stores/kept-form-store'

function session(first: string) {
    let opened = 0
    let db: { key: string; url: string; userId: string } | null = null
    const listeners = new Set<() => void>()
    const source: UserSource = {
        current: () => db,
        subscribe: listener => {
            listeners.add(listener)
            return () => listeners.delete(listener)
        },
    }
    const notify = () => {
        for (const listener of listeners) listener()
    }
    const signIn = (userId: string) => {
        opened += 1
        db = { key: `${userId}-${opened}`, url: 'http://server', userId }
        notify()
    }
    /** The `Db` is gone and the app has not heard of it yet */
    const close = () => {
        db = null
    }
    const signOut = () => {
        close()
        notify()
    }
    signIn(first)
    return { source, signIn, signOut, close }
}

describe('a kept form belongs to the user who typed it', () => {
    it('is there for a new form when another Db of the same user takes over', () => {
        const { source, signIn } = session('ann')
        const forms = createKeptForms<string>(source)
        const before = forms.open()
        before.keep('new', 'text')
        signIn('ann')
        // The screens start again with the new `Db`: what the old one still writes is dropped
        before.keep('new', 'late')
        expect(forms.open().read('new')).toBe('text')
    })

    it('goes at a change of the user, and the writer of before writes nothing', () => {
        const { source, signIn, signOut } = session('ann')
        const forms = createKeptForms<string>(source)
        const ann = forms.open()
        ann.keep('new', 'text of ann')
        signOut()
        ann.keep('new', 'late')
        signIn('bob')
        ann.keep('new', 'later')
        expect(forms.open().read('new')).toBeUndefined()
        expect(ann.read('new')).toBeUndefined()
    })

    it('writes nothing after the same user signed out and in again', () => {
        const { source, signIn, signOut } = session('ann')
        const forms = createKeptForms<string>(source)
        const before = forms.open()
        signOut()
        signIn('ann')
        before.keep('new', 'late')
        forms.open().keep('other', 'text')
        before.drop('other')
        expect(forms.open().read('new')).toBeUndefined()
        expect(forms.open().read('other')).toBe('text')
    })

    it('writes nothing when the Db is closed and the app has not heard of it yet', () => {
        const { source, signIn, close } = session('ann')
        const forms = createKeptForms<string>(source)
        const ann = forms.open()
        close()
        ann.keep('new', 'late')
        signIn('ann')
        expect(forms.open().read('new')).toBeUndefined()
    })
})
