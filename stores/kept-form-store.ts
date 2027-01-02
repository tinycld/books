// The text of a form that is not saved. It stays when the form mounts again, and goes at a change of the user
import { create } from '@tinycld/core/client/lib/store'
import { resetOnUserChange } from '@tinycld/core/client/lib/store-reset'

/** A store of kept forms by key. It knows nothing of the form, so another package can use it. */
export function createKeptForms<T>() {
    const store = create<{ forms: Record<string, T> }>()(() => ({ forms: {} }))
    resetOnUserChange(store)
    return {
        read: (key: string): T | undefined => store.getState().forms[key],
        keep: (key: string, form: T) =>
            store.setState(state => ({ forms: { ...state.forms, [key]: form } })),
        drop: (key: string) =>
            store.setState(({ forms: { [key]: _dropped, ...forms } }) => ({ forms })),
        /** The store, for a value that the screen draws */
        use: <S>(select: (forms: Record<string, T>) => S) => store(state => select(state.forms)),
    }
}
