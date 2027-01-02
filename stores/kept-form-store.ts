// The text of a form that is not saved. It stays when the form mounts again. It belongs to the user who typed it: it
// goes at a change of the user, and what a form of before writes after that change is dropped
import { currentDb, subscribeDb } from '@tinycld/core/client/lib/data'
import { create } from '@tinycld/core/client/lib/store'
import { resetOnUserChange } from '@tinycld/core/client/lib/store-reset'
import { useState } from 'react'

/** Where the store learns who is signed in. A test gives one of its own. */
export interface UserSource {
    current: () => { url: string; userId: string; isClosed: boolean } | null
    subscribe: (listener: () => void) => () => void
}

const SESSION: UserSource = { current: currentDb, subscribe: subscribeDb }

/** A store of kept forms by key. It knows nothing of the form. */
export function createKeptForms<T>(source: UserSource = SESSION) {
    const store = create<{ forms: Record<string, T> }>()(() => ({ forms: {} }))
    resetOnUserChange(store)

    const userNow = () => {
        const db = source.current()
        return db === null ? null : `${db.url} ${db.userId}`
    }
    let user = userNow()
    // Goes up at each change, also when the same user signs out and in again
    let round = 0
    source.subscribe(() => {
        const next = userNow()
        if (next === user) return
        user = next
        round += 1
        store.setState({ forms: {} })
    })

    /** What one mounted form reads and writes. It does nothing after the session of its user ended. */
    function open() {
        const openedIn = round
        const isLive = () => round === openedIn && source.current()?.isClosed === false
        return {
            read: (key: string): T | undefined =>
                isLive() ? store.getState().forms[key] : undefined,
            keep: (key: string, form: T) => {
                if (!isLive()) return
                store.setState(state => ({ forms: { ...state.forms, [key]: form } }))
            },
            drop: (key: string) => {
                if (!isLive()) return
                store.setState(({ forms: { [key]: _dropped, ...forms } }) => ({ forms }))
            },
        }
    }

    return {
        open,
        /** `open` for a component: the forms of the user who was there at its mount. */
        useForms: () => useState(open)[0],
        /** The store, for a value that the screen draws */
        use: <S>(select: (forms: Record<string, T>) => S) => store(state => select(state.forms)),
    }
}
