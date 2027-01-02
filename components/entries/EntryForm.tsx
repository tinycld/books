// The form of a journal entry: a new one, a saved draft, or a correction of a posted entry
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { log } from '@tinycld/core/client/lib/logger'
import { useLeaveGuard } from '@tinycld/core/client/lib/use-leave-guard'
import { useState } from 'react'
import { FormProvider, useFormContext, useFormState } from 'react-hook-form'
import { type LayoutChangeEvent, Pressable, ScrollView, Text, View } from 'react-native'
import { useAccountOptions } from '../../hooks/use-account-options'
import { type EntryBase, type SaveOutcome, useEntryForm } from '../../hooks/use-entry-form'
import { useEntryFormKeys } from '../../hooks/use-entry-form-keys'
import { useEntryLines } from '../../hooks/use-entry-lines'
import { ENTRY_LOAD_FAILED } from '../../lib/entry-failure'
import type { EntryMoney } from '../../lib/entry-money'
import type { EntryFormValues } from '../../shared/entry-schema'
import { DiscardDialog } from './DiscardDialog'
import { EntryActionBar } from './EntryActionBar'
import { EntryFields } from './EntryFields'
import { type BackTarget, EntryHeader } from './EntryHeader'
import { EntryLine } from './EntryLine'
import { EntryStatusBadge } from './EntryStatusBadge'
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

function Conflict({ onReload }: { onReload?: () => Promise<void> }) {
    const { control } = useFormContext<EntryFormValues>()
    const { errors } = useFormState({ control })
    const { isLoading, load: read } = useLoad(onReload)
    const conflict = errors.root?.conflict as { message?: string } | undefined
    if (!conflict) return null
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

function ColumnHeadings({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    const text = 'text-xs font-semibold uppercase text-muted-foreground'
    return (
        <View className="flex-row items-center gap-2 border-b border-border px-2 py-2">
            <Text className={`w-8 text-center ${text}`}>#</Text>
            <Text className={`min-w-0 flex-[2] ${text}`}>Account</Text>
            <View className="w-64 flex-row gap-2">
                <Text className={`flex-1 text-right ${text}`}>Debit</Text>
                <Text className={`flex-1 text-right ${text}`}>Credit</Text>
            </View>
            <Text className={`min-w-0 flex-[2] ${text}`}>Memo</Text>
            <View className="w-11" />
        </View>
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
    const { fields, actions } = useEntryLines(model.form)
    const [storedAccounts] = useState(() => initial.lines.map(line => line.account))
    const { options } = useAccountOptions(storedAccounts)
    const guard = useLeaveGuard(model.isDirty && !props.isDeleted)
    const discard = () => {
        model.discard()
        guard.discard()
    }
    // The guard asks before a way out that would lose typed text
    const cancel = () => {
        if (!model.isDirty) model.discard()
        back.go()
    }
    const { entryId, isPending, isLocked } = model
    const remove = entryId && onDelete ? () => onDelete(entryId) : undefined
    const unlessPending = (action?: () => void) => (isPending ? undefined : action)
    useEntryFormKeys({
        post: unlessPending(model.post),
        postAndNew: unlessPending(model.postAndNew),
        saveDraft: unlessPending(model.saveDraft),
        cancel: unlessPending(cancel),
        deleteDraft: unlessPending(remove),
        addLine: isLocked ? undefined : actions.add,
    })
    // The lines wait for the width: else a wide window shows cards for a moment, and a press there is lost
    const shown = width === 0 ? [] : fields
    const lines = shown.map((field, index) => (
        <EntryLine
            key={field.key}
            index={index}
            lineId={field.id}
            isFirst={index === 0}
            isLast={index === fields.length - 1}
            isTable={isTable}
            options={options}
            actions={actions}
            money={money}
            isLocked={isLocked}
        />
    ))
    return (
        <FormProvider {...model.form}>
            <View testID="entry-screen" className="min-w-0 flex-1 bg-background" onLayout={measure}>
                <EntryHeader
                    title={title}
                    back={{ label: back.label, go: cancel }}
                    badge={<EntryStatusBadge status="draft" />}
                    total={<EntryBigTotal money={money} />}
                >
                    <Title note={note} />
                </EntryHeader>
                <Conflict onReload={props.onReload} />
                <Summary />
                <ScrollView className="flex-1" contentContainerClassName="gap-4 py-4">
                    <EntryFields isWide={isWide} number={number} isLocked={isLocked} />
                    <View testID="entry-lines">
                        <ColumnHeadings isVisible={isTable} />
                        {lines}
                    </View>
                    <AddLine onPress={actions.add} isLocked={isLocked} />
                </ScrollView>
                <EntryTotals money={money} />
                <EntryActionBar
                    isWide={isWide}
                    isPending={isPending}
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
