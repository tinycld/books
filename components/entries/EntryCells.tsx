// The inputs of one line
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useController } from '@tinycld/core/client/ui/form'
import { PlainInput } from '@tinycld/core/client/ui/PlainInput'
import { useFormContext } from 'react-hook-form'
import { Platform } from 'react-native'
import type { LineActions } from '../../hooks/use-entry-lines'
import type { EntryMoney } from '../../lib/entry-money'
import type { EntryFormValues } from '../../shared/entry-schema'

interface CellProps {
    index: number
    lineId: string
    column: 'debit' | 'credit' | 'memo'
    actions: LineActions
    money: EntryMoney
    isLocked: boolean
}

export function EntryCell({ index, lineId, column, actions, money, isLocked }: CellProps) {
    const { control, setValue, getValues, clearErrors } = useFormContext<EntryFormValues>()
    const color = useThemeColor('foreground')
    const placeholderColor = useThemeColor('field-placeholder')
    const { field, fieldState } = useController({ control, name: `lines.${index}.${column}` })
    const isAmount = column !== 'memo'
    // Typing in one side empties the other. It is done in the change itself, not by a watch
    const onChangeText = (text: string) => {
        field.onChange(text)
        const other = `lines.${index}.${column === 'debit' ? 'credit' : 'debit'}` as const
        // Only a side that has a text: a set tells the whole list of a change
        if (isAmount && text.trim() !== '' && getValues(other) !== '') {
            setValue(other, '')
            // The message was about the text that is gone
            clearErrors(other)
        }
    }
    const onBlur = () => {
        if (isAmount) field.onChange(money.tidy(field.value))
        field.onBlur()
    }
    const register = actions.register(lineId, column)
    const edge = fieldState.error ? 'border-danger' : 'border-border'
    return (
        <PlainInput
            accessibilityLabel={`Line ${index + 1} ${column}`}
            testID={`entry-line-${column}-${index}`}
            placeholder={isAmount ? undefined : 'Line memo'}
            placeholderTextColor={placeholderColor}
            value={field.value}
            editable={!isLocked}
            onChangeText={onChangeText}
            onBlur={onBlur}
            ref={node => {
                field.ref(node)
                register(node)
            }}
            returnKeyType="next"
            blurOnSubmit={false}
            onSubmitEditing={() => actions.next(index, column)}
            keyboardType={isAmount && Platform.OS !== 'web' ? 'decimal-pad' : undefined}
            className={`w-full min-w-0 rounded-lg border bg-background px-3 text-base text-foreground ${edge}`}
            // In the style: PlainInput's own minimum height is in the style, which is over a class. React Native Web
            // does not read the prop `textAlign`
            style={{ color, minHeight: 44, textAlign: isAmount ? 'right' : 'left' }}
        />
    )
}
