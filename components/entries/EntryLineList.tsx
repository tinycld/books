// The lines of the entry form, with the header fields above them. Only the lines near the screen are mounted, so an
// entry of 1,000 lines stays quick
import { FlashList, type ListRenderItemInfo } from '@shopify/flash-list'
import type { ReactElement } from 'react'
import { useFormContext, useFormState } from 'react-hook-form'
import { Text, View } from 'react-native'
import type { AccountOption } from '../../hooks/use-account-options'
import type { EntryLinesModel } from '../../hooks/use-entry-lines'
import type { EntryMoney } from '../../lib/entry-money'
import type { EntryFormValues } from '../../shared/entry-schema'
import { FullWidthCell } from '../FullWidthCell'
import { EntryLine } from './EntryLine'

// How far above and below the screen the lines stay mounted: Tab and Enter find the next line there
const DRAWN_AROUND = 1000

// One subscriber for the errors of all lines, not one for each line. The messages of a line are one text, so a line
// renders again only for its own
function useLineErrors() {
    const { control } = useFormContext<EntryFormValues>()
    const { errors } = useFormState({ control, name: 'lines' })
    return (index: number) => {
        const line = errors.lines?.[index]
        // A refusal of the server for the line has no input of its own: it stands on the id of the line
        return [line?.id, line?.account, line?.debit, line?.credit, line?.memo]
            .map(error => error?.message)
            .filter(message => message !== undefined && message !== '')
            .join('\n')
    }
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

type Field = EntryLinesModel['fields'][number]

interface ListProps {
    model: EntryLinesModel
    /** False until the form knows its width: else a wide window shows cards for a moment, and a press there is lost */
    isMeasured: boolean
    isTable: boolean
    options: AccountOption[]
    money: EntryMoney
    isLocked: boolean
    header: ReactElement
    footer: ReactElement
}

export function EntryLineList({ model, isMeasured, header, footer, ...line }: ListProps) {
    const { fields, actions, list } = model
    const errorOf = useLineErrors()
    const renderLine = ({ item, index }: ListRenderItemInfo<Field>) => (
        <EntryLine
            // A recycled line would keep the inputs of another one
            key={item.key}
            index={index}
            lineId={item.id}
            total={fields.length}
            errorText={errorOf(index)}
            actions={actions}
            {...line}
        />
    )
    const top = (
        <View className="gap-4 pt-4">
            {header}
            <ColumnHeadings isVisible={line.isTable} />
        </View>
    )
    return (
        <View testID="entry-lines" className="min-h-0 flex-1">
            <FlashList
                ref={list}
                CellRendererComponent={FullWidthCell}
                data={isMeasured ? fields : []}
                // Each change of the form that this list draws: the errors, a post on its way, the count
                extraData={renderLine}
                renderItem={renderLine}
                keyExtractor={field => field.key}
                ListHeaderComponent={top}
                ListFooterComponent={<View className="py-4">{footer}</View>}
                drawDistance={DRAWN_AROUND}
            />
        </View>
    )
}
