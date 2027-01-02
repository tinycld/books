// The keys of the entry form and of the page of an entry
export const FORM_KEYS = {
    post: '$mod+Enter',
    postAndNew: '$mod+Shift+Enter',
    saveDraft: '$mod+s',
    cancel: 'Escape',
    deleteDraft: '$mod+Backspace',
    addLine: 'Alt+Enter',
} as const

export type FormKeyAction = keyof typeof FORM_KEYS

export const FORM_KEY_LABELS: Record<FormKeyAction, string> = {
    post: 'Post',
    postAndNew: 'Post & new',
    saveDraft: 'Save draft',
    cancel: 'Cancel',
    deleteDraft: 'Delete draft',
    addLine: 'Add line',
}

export const READ_KEYS = { edit: 'e', void: 'v', reverse: 'r' } as const

export type ReadKeyAction = keyof typeof READ_KEYS

export const READ_KEY_LABELS: Record<ReadKeyAction, string> = {
    edit: 'Edit',
    void: 'Void',
    reverse: 'Reverse',
}
