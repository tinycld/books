import { beforeEach, describe, expect, it } from 'vitest'
import { useEntriesUiStore } from '../stores/entries-ui-store'

const store = () => useEntriesUiStore.getState()

describe('the dialog of the journal list', () => {
    beforeEach(() => store().closeDialog())

    it('closeDialog(target) clears the dialog only when it is that target', () => {
        store().openDialog('void', 'entry-1')

        // The late result of an older action
        store().closeDialog({ kind: 'delete', entryId: 'entry-1' })
        store().closeDialog({ kind: 'void', entryId: 'entry-2' })
        expect(store().dialog).toEqual({ kind: 'void', entryId: 'entry-1' })

        store().closeDialog({ kind: 'void', entryId: 'entry-1' })
        expect(store().dialog).toBeNull()
    })
})
