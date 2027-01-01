import type { ScopeOwner } from '@tinycld/core/client/lib/shortcuts'
import { FormErrorSummary, useFormErrors } from '@tinycld/core/client/ui/form'
import { PickMenu } from '@tinycld/core/client/ui/pick-menu'
import { useFormState } from 'react-hook-form'
import { Text, View } from 'react-native'
import type { AccountImport } from '../../../hooks/use-account-import'
import { IMPORT_FIELDS } from '../../../shared/account-import'
import { KEYS, KeyButton } from './ImportKeys'

const NOT_MAPPED = 'Not mapped'

const columnName = (header: string[], index: number) => header[index] || `Column ${index + 1}`

interface FieldRowProps {
    state: AccountImport
    field: (typeof IMPORT_FIELDS)[number]
}

function FieldRow({ state, field: { field, label, required } }: FieldRowProps) {
    const chosen = state.columnMap[field]
    const items = [
        {
            id: 'none',
            label: NOT_MAPPED,
            isSelected: chosen === null,
            onSelect: () => state.setColumn(field, null),
        },
        ...state.header.map((_, index) => ({
            id: String(index),
            label: columnName(state.header, index),
            isSelected: chosen === index,
            onSelect: () => state.setColumn(field, index),
        })),
    ]
    const tag = required ? <Text className="text-xs text-muted-foreground">Required</Text> : null
    return (
        <View
            testID={`account-import-map-${field}`}
            className="flex-row flex-wrap items-center justify-between gap-2"
        >
            <View className="flex-row items-center gap-2">
                <Text className="text-sm text-foreground">{label}</Text>
                {tag}
            </View>
            <PickMenu
                size="touch"
                testID={`account-import-map-${field}-pick`}
                purpose={`Column for ${label}`}
                label={chosen === null ? NOT_MAPPED : columnName(state.header, chosen)}
                items={items}
            />
        </View>
    )
}

export function MapStep({ state, scope }: { state: AccountImport; scope: ScopeOwner }) {
    const errors = useFormErrors({ control: state.mapForm.control })
    const { isSubmitted } = useFormState({ control: state.mapForm.control })
    const rows = IMPORT_FIELDS.map(field => (
        <FieldRow key={field.field} state={state} field={field} />
    ))
    return (
        <View className="gap-3">
            <Text className="text-sm text-muted-foreground">
                We matched your file's columns by name. Check each one before you continue. Name and
                Type need a column.
            </Text>
            <FormErrorSummary
                errors={errors}
                testID="account-import-map-errors"
                isEnabled={isSubmitted}
                showFieldNames={false}
            />
            {rows}
            <View className="flex-row justify-end gap-2">
                <KeyButton
                    label="Back"
                    variant="outline"
                    shortcut={KEYS.back}
                    scope={scope}
                    onPress={state.reset}
                />
                <KeyButton
                    label="Continue"
                    testID="account-import-next"
                    shortcut={KEYS.next}
                    scope={scope}
                    onPress={state.goToPreview}
                />
            </View>
        </View>
    )
}
