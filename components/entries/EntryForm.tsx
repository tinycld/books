// The form of a journal entry: a new one, a saved draft, or a correction of a posted entry
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { log } from '@tinycld/core/client/lib/logger'
import { useLeaveGuard } from '@tinycld/core/client/lib/use-leave-guard'
import { useState } from 'react'
import { FormProvider, useFormContext, useFormState } from 'react-hook-form'
import { type LayoutChangeEvent, Pressable, Text, View } from 'react-native'
import { useAccountOptions } from '../../hooks/use-account-options'
import {
    type EntryBase,
    type SaveOutcome,
    type TakenEntry,
    useEntryForm,
} from '../../hooks/use-entry-form'
import { useEntryFormKeys } from '../../hooks/use-entry-form-keys'
import { ENTRY_LOAD_FAILED } from '../../lib/entry-failure'
import type { EntryMoney } from '../../lib/entry-money'
import type { EntryFormValues } from '../../shared/entry-schema'
import { DiscardDialog } from './DiscardDialog'
import { EntryActionBar } from './EntryActionBar'
import { EntryFields } from './EntryFields'
import { type BackTarget, EntryHeader } from './EntryHeader'
import { EntryLineList } from './EntryLineList'
import { EntryStatusBadge } from './EntryStatusBadge'
import { EntryTaken } from './EntryTaken'
import { EntryBigTotal, EntryTotals } from './EntryTotals'

/** Below this width of the form, the columns of a line do not fit side by side */
export const ENTRY_TABLE_MIN_WIDTH = 720

export interface EntryFormProps {
    formKey: string
    initial: EntryBase
    money: EntryMoney
    title: string
    /** Under the title */
    note?: string
    /** The number that a correction keeps */
    number?: string
    back: BackTarget
    onSaved: (entryId: string, outcome: SaveOutcome) => void
    /** Reads the draft again and starts the form anew. Only a saved draft has it. Rejects when the read fails */
    onReload?: () => Promise<void>
    /** Opens the question of the delete of a saved draft */
    onDelete?: (entryId: string) => void
    /** The delete of this draft is done: the way out asks nothing */
    isDeleted?: boolean
    /** Another person posted or deleted the draft under this form */
    taken?: TakenEntry
    /** Goes on after the person left the text of a deleted draft */
    onLeaveDeleted?: () => void
}

/** The load of the entry. A failure stays in the summary, and the form stays as it is */
function useLoad(onReload?: () => Promise<void>) {
    const { setError, clearErrors } = useFormContext<EntryFormValues>()
    const [isLoading, setLoading] = useState(false)
    if (!onReload) return { isLoading, load: undefined }
    const load = () => {
        if (isLoading) return
        clearErrors('root.server')
        setLoading(true)
        onReload()
            .catch(error => {
                log.error('books.entry', error, { operation: 'reload' })
                setError('root.server', { type: 'client', message: ENTRY_LOAD_FAILED })
            })
            .finally(() => setLoading(false))
    }
    return { isLoading, load }
}

interface ConflictProps {
    isVisible: boolean
    onReload?: () => Promise<void>
}

function Conflict({ isVisible, onReload }: ConflictProps) {
    const { control } = useFormContext<EntryFormValues>()
    const { errors } = useFormState({ control })
    const { isLoading, load: read } = useLoad(onReload)
    const conflict = errors.root?.conflict as { message?: string } | undefined
    if (!isVisible || !conflict) return null
    const load = read ? (
        <Pressable
            testID="entry-conflict-load"
            accessibilityRole="button"
            accessibilityState={{ busy: isLoading, disabled: isLoading }}
            aria-busy={isLoading}
            aria-disabled={isLoading}
            disabled={isLoading}
            onPress={read}
            className="min-h-11 justify-center self-start"
        >
            <Text className="text-sm font-medium text-primary">
                {isLoading ? 'Loading…' : 'Load the current entry'}
            </Text>
        </Pressable>
    ) : null
    const advice = onReload ? null : (
        <Text className="text-sm text-foreground">Open it again from Journal Entries.</Text>
    )
    return (
        <View testID="entry-conflict" role="alert" className="gap-1 px-4 pt-3">
            <Text className="text-sm text-danger">{conflict.message}</Text>
            {advice}
            {load}
        </View>
    )
}

// A message that belongs to no field. A field shows its own
function Summary() {
    const { control } = useFormContext<EntryFormValues>()
    const { errors } = useFormState({ control })
    const messages = [
        errors.lines?.root?.message ?? errors.lines?.message,
        (errors.root?.server as { message?: string } | undefined)?.message,
    ].filter(message => message !== undefined && message !== '')
    if (messages.length === 0) return null
    const texts = messages.map(message => (
        <Text key={message} className="text-sm text-danger">
            {message}
        </Text>
    ))
    return (
        <View testID="entry-error-summary" role="alert" className="gap-1 px-4 pt-3">
            {texts}
        </View>
    )
}

function AddLine({ onPress, isLocked }: { onPress: () => void; isLocked: boolean }) {
    if (isLocked) return <View className="min-h-11" />
    return (
        <Pressable
            testID="entry-add-line"
            accessibilityRole="button"
            onPress={onPress}
            className="mx-4 min-h-11 justify-center self-start"
        >
            <Text className="text-sm font-medium text-primary">+ Add line</Text>
        </Pressable>
    )
}

function Title({ note }: { note?: string }) {
    if (!note) return null
    return (
        <Text testID="entry-note" className="text-sm text-muted-foreground">
            {note}
        </Text>
    )
}

export function EntryForm(props: EntryFormProps) {
    const { formKey, initial, money, title, note, number, back, onSaved, onDelete } = props
    const isWide = useBreakpoint() !== 'mobile'
    const [width, setWidth] = useState(0)
    const measure = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)
    const isTable = width >= ENTRY_TABLE_MIN_WIDTH
    const model = useEntryForm({ formKey, initial, money, onSaved })
    const { actions } = model.lineList
    const [storedAccounts] = useState(() => initial.lines.map(line => line.account))
    const { options } = useAccountOptions(storedAccounts)
    const guard = useLeaveGuard(model.isDirty && !props.isDeleted)
    const discard = () => {
        model.discard()
        guard.discard()
    }
    // The guard asks before a way out that would lose typed text
    const cancel = () => {
        if (!model.flush()) model.discard()
        back.go()
    }
    const taken = props.taken ?? model.posted ?? undefined
    const leaveTaken = (left: TakenEntry) => {
        model.discard()
        if (left.kind === 'posted') onSaved(left.entryId, 'post')
        else props.onLeaveDeleted?.()
    }
    const { entryId, isPending, isLocked } = model
    const remove = entryId && onDelete ? () => onDelete(entryId) : undefined
    const unlessPending = (action?: () => void) => (isPending ? undefined : action)
    // Nothing can be written to a draft that another person deleted, so it offers no save
    const canSave = taken?.kind !== 'deleted'
    const ifCanSave = (action?: () => void) => (canSave ? unlessPending(action) : undefined)
    useEntryFormKeys({
        post: ifCanSave(model.post),
        postAndNew: ifCanSave(model.postAndNew),
        saveDraft: ifCanSave(model.saveDraft),
        cancel: unlessPending(cancel),
        deleteDraft: ifCanSave(remove),
        addLine: isLocked ? undefined : actions.add,
    })
    return (
        <FormProvider {...model.form}>
            <View
                testID="entry-screen"
                className="min-w-0 flex-1 bg-background"
                onLayout={measure}
                // A blur of any field copies the typed text to the kept forms
                onBlur={model.flush}
            >
                <EntryHeader
                    title={title}
                    back={{ label: back.label, go: cancel }}
                    badge={<EntryStatusBadge status="draft" />}
                    total={<EntryBigTotal money={money} sums={model.sums} />}
                >
                    <Title note={note} />
                </EntryHeader>
                <EntryTaken taken={taken} onLeave={leaveTaken} />
                <Conflict isVisible={!taken} onReload={props.onReload} />
                <Summary />
                <EntryLineList
                    model={model.lineList}
                    isMeasured={width > 0}
                    isTable={isTable}
                    options={options}
                    money={money}
                    isLocked={isLocked}
                    header={<EntryFields isWide={isWide} number={number} isLocked={isLocked} />}
                    footer={<AddLine onPress={actions.add} isLocked={isLocked} />}
                />
                <EntryTotals money={money} sums={model.sums} />
                <EntryActionBar
                    isWide={isWide}
                    isPending={isPending}
                    canSave={canSave}
                    onCancel={cancel}
                    onSaveDraft={model.saveDraft}
                    onPost={model.post}
                    onPostAndNew={model.postAndNew}
                    onDelete={remove}
                />
                <DiscardDialog
                    isVisible={guard.isConfirming}
                    onDiscard={discard}
                    onKeepEditing={guard.cancel}
                />
            </View>
        </FormProvider>
    )
}
