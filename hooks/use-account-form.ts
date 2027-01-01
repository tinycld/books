// The two forms of the account panel: a new account, and one that is there
import { usePackage } from '@ferrobase/client/react'
import { handleMutationErrorsWithForm } from '@tinycld/core/client/lib/errors'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { saveNewRecord, useNewRecordId } from '@tinycld/core/client/lib/new-record'
import { useForm, zodResolver } from '@tinycld/core/client/ui/form'
import { useLiveForm } from '@tinycld/core/client/ui/forms'
import { useEffect, useRef } from 'react'
import type { FieldValues, UseFormReturn } from 'react-hook-form'
import {
    type AccountFormValues,
    accountFormSchema,
    accountFormValues,
    accountWrite,
} from '../lib/account-schema'
import schema from '../schema'
import { useAccountsUiStore } from '../stores/accounts-ui-store'
import { useBook } from './use-book'

const useAccountRows = () => usePackage('books').collection(schema.accounts)

/** A refusal of no field is about the values as they were, so it leaves with the next change. */
function useClearRootOnEdit<T extends FieldValues>({ watch, clearErrors }: UseFormReturn<T>) {
    useEffect(() => {
        const subscription = watch(() => clearErrors('root'))
        return () => subscription.unsubscribe()
    }, [watch, clearErrors])
}

interface NewAccountInput {
    defaults: AccountFormValues
    close: () => void
    /** After "Save and new", when the form is blank again */
    onNext: () => void
}

export function useNewAccount({ defaults, close, onNext }: NewAccountInput) {
    const book = useBook()
    const rows = useAccountRows()
    const record = useNewRecordId()
    const form = useForm<AccountFormValues>({
        resolver: zodResolver(accountFormSchema),
        defaultValues: defaults,
    })
    useClearRootOnEdit(form)
    const inFlight = useRef(false)
    const show = handleMutationErrorsWithForm<AccountFormValues>({
        setError: form.setError,
        getValues: form.getValues,
        operation: 'books.account.create',
        rootMessage: true,
    })
    const create = useMutation({
        mutationFn: (values: AccountFormValues) =>
            saveNewRecord(rows, record, {
                values,
                insert: id =>
                    rows.insert({
                        id,
                        book: book.id,
                        inactive: false,
                        name: values.name,
                        type: values.type,
                        detail_type: values.detail_type,
                        description: values.description,
                        number: values.number || null,
                        parent: values.parent || null,
                    }),
                change: (id, changed) =>
                    rows.update(id, draft => {
                        Object.assign(draft, accountWrite(changed))
                    }),
            }),
        onError: show,
    })

    const submit = (afterSave: () => void) =>
        form.handleSubmit(async values => {
            if (inFlight.current) return
            inFlight.current = true
            const opened = useAccountsUiStore.getState().seq
            try {
                await create.mutateAsync(values)
                // Another panel can be open by now
                if (useAccountsUiStore.getState().seq === opened) afterSave()
            } catch {
                // `onError` put the refusal on the form
            } finally {
                inFlight.current = false
            }
        })()

    return {
        form,
        save: () => void submit(close),
        saveAndNew: () =>
            void submit(() => {
                form.reset(defaults)
                onNext()
            }),
        isSaving: create.isPending,
    }
}

interface EditAccountInput {
    id: string
    /** Undefined when another person deleted it */
    account: Parameters<typeof accountFormValues>[0] | undefined
    close: () => void
}

export function useEditAccount({ id, account, close }: EditAccountInput) {
    const rows = useAccountRows()
    const live = useLiveForm<AccountFormValues>({
        schema: accountFormSchema,
        name: id,
        values: account && accountFormValues(account),
        collection: 'books/accounts',
        rootMessage: true,
    })
    useClearRootOnEdit(live.form)
    const save = useMutation({
        mutationFn: function* (changes: Partial<AccountFormValues>) {
            yield rows.update(id, draft => {
                Object.assign(draft, accountWrite(changes))
            })
        },
        onSuccess: (_saved, changes) => {
            if (live.markSaved(changes).isClean) close()
        },
        onError: live.onError,
    })
    // Two presses in one tick see the same state, and the second would find no change and close before the answer
    const inFlight = useRef(false)
    const onSave = async () => {
        if (inFlight.current) return
        inFlight.current = true
        try {
            const changes = await live.changes()
            if (!changes) return
            if (Object.keys(changes).length === 0) close()
            // `onError` put the refusal on the form
            else await save.mutateAsync(changes).catch(() => {})
        } finally {
            inFlight.current = false
        }
    }

    return {
        form: live.form,
        save: () => void onSave(),
        isSaving: save.isPending || live.isReading,
    }
}
