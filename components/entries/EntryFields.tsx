// The header fields of the entry form
import { TextAreaInput, useController } from '@tinycld/core/client/ui/form'
import { DateField } from '@tinycld/core/client/ui/forms/fields/DateField'
import { useFormContext } from 'react-hook-form'
import { Platform, Text, View } from 'react-native'
import type { EntryFormValues } from '../../shared/entry-schema'

interface DayProps {
    name: 'date' | 'autoReverseOn'
    label: string
    hint: string
    testID: string
    autoFocus?: boolean
    isLocked: boolean
}

function Note({ hint, message }: { hint: string; message?: string }) {
    if (message) {
        return (
            <Text role="alert" className="text-xs text-danger">
                {message}
            </Text>
        )
    }
    return <Text className="text-xs text-muted-foreground">{hint}</Text>
}

function DayField({ name, label, hint, testID, autoFocus = false, isLocked }: DayProps) {
    const { control } = useFormContext<EntryFormValues>()
    const { field, fieldState } = useController({ control, name })
    return (
        <View className="mb-3 gap-1.5">
            <Text className="text-sm font-semibold text-foreground">{label}</Text>
            <DateField
                value={field.value || null}
                onChange={next => field.onChange(next ?? '')}
                withTime={false}
                accessibilityLabel={label}
                isInvalid={fieldState.error !== undefined}
                inputRef={field.ref}
                testID={testID}
                autoFocus={autoFocus}
                disabled={isLocked}
            />
            <Note hint={hint} message={fieldState.error?.message} />
        </View>
    )
}

interface FieldsProps {
    isWide: boolean
    number?: string
    isLocked: boolean
}

export function EntryFields({ isWide, number, isLocked }: FieldsProps) {
    const { control } = useFormContext<EntryFormValues>()
    const cell = isWide ? 'min-w-0 flex-1' : ''
    return (
        <View className="px-4">
            <View className={isWide ? 'flex-row gap-3' : ''}>
                <View className={cell}>
                    <DayField
                        name="date"
                        label="Date"
                        hint="YYYY-MM-DD"
                        testID="entry-date"
                        isLocked={isLocked}
                        // On a phone a focused field opens the keyboard over the form
                        autoFocus={isWide && Platform.OS === 'web'}
                    />
                </View>
                <View className={cell}>
                    <View className="gap-1.5 pb-3">
                        <Text className="text-sm font-semibold text-foreground">Journal no.</Text>
                        <View className="min-h-11 justify-center rounded-md border border-border bg-surface-secondary px-3">
                            <Text testID="entry-number" className="text-sm text-muted-foreground">
                                {number || 'Assigned when posted'}
                            </Text>
                        </View>
                    </View>
                </View>
                <View className={cell}>
                    <DayField
                        name="autoReverseOn"
                        label="Auto-reverse on"
                        hint="Posts a reversing entry on this date"
                        testID="entry-auto-reverse"
                        isLocked={isLocked}
                    />
                </View>
            </View>
            <TextAreaInput
                name="memo"
                control={control}
                label="Memo"
                testID="entry-memo"
                editable={!isLocked}
            />
        </View>
    )
}
