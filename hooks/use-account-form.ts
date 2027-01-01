// The two forms of the account panel: a new account, and one that is there
import { FerrobaseError } from '@ferrobase/client'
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
import { ACCOUNT_NAME_TAKEN, ACCOUNT_NUMBER_TAKEN } from '../shared/account-messages'
import { useAccountsUiStore } from '../stores/accounts-ui-store'
import type { Account } from './use-accounts'
import { useBook } from './use-book'

const useAccountRows = () => usePackage('books').collection(schema.accounts)

// The server says `conflict` with a text for a developer. The chart of this page tells which of the two is taken
function asFormError(error: unknown, accounts: Account[], number: string, ownId: string) {
    if (!(error instanceof FerrobaseError) || error.code !== 'conflict') return error
    const isNumber =
        error.field === 'number' ||
        (number !== '' && accounts.some(row => row.id !== ownId && row.number === number))
    return isNumber
        ? { errors: { number: ACCOUNT_NUMBER_TAKEN } }
        : { errors: { name: ACCOUNT_NAME_TAKEN } }
}

/** A refusal of no field is about the values as they were, so it leaves with the next change. */
function useClearRootOnEdit<T extends FieldValues>({ watch, clearErrors }: UseFormReturn<T>) {
    useEffect(() => {
        const subscription = watch(() => clearErrors('root'))
        return () => subscription.unsubscribe()
    }, [watch, clearErrors])
}

interface NewAccountInput {
    defaults: AccountFormValues
    accounts: Account[]
    close: () => void
}

export function useNewAccount({ defaults, accounts, close }: NewAccountInput) {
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
        onError: (error, values) => show(asFormError(error, accounts, values.number, record.id)),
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
        saveAndNew: () => void submit(() => form.reset(defaults)),
        isSaving: create.isPending,
    }
}

interface EditAccountInput {
    id: string
    /** Undefined when another person deleted it */
    account: Account | undefined
    accounts: Account[]
    close: () => void
}

export function useEditAccount({ id, account, accounts, close }: EditAccountInput) {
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
        onError: (error, changes) =>
            live.onError(asFormError(error, accounts, live.form.getValues('number'), id), changes),
    })
    const onSave = async () => {
        const changes = await live.changes()
        if (!changes) return
        if (Object.keys(changes).length === 0) close()
        else save.mutate(changes)
    }

    return {
        form: live.form,
        save: () => void onSave(),
        isSaving: save.isPending || live.isReading,
    }
}
