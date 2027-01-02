// The sums of the lines, and what stops a post
import { useFormContext, useWatch } from 'react-hook-form'
import { Text, View } from 'react-native'
import type { EntryMoney } from '../../lib/entry-money'
import { dropBlankLines, type LineTotals, sumLines } from '../../shared/entry-lines'
import type { EntryFormValues } from '../../shared/entry-schema'
import { MAX_ENTRY_LINES } from '../../shared/field-limits'
import { tooManyLinesMessage } from '../../shared/messages'

const TOO_LARGE = 'Too large'

/** Renders again at each change of a line, so nothing above it watches the lines */
function useTotals(money: EntryMoney) {
    const { control } = useFormContext<EntryFormValues>()
    const lines = useWatch({ control, name: 'lines' })
    return { totals: sumLines(lines, money.parse), count: dropBlankLines(lines).length }
}

function balanceStatus(totals: LineTotals, money: EntryMoney) {
    if (totals.isTooLarge) return { text: TOO_LARGE, tone: 'text-danger' }
    if (totals.hasInvalid) return { text: 'Check the amounts', tone: 'text-danger' }
    if (!totals.isBalanced) {
        const text = `Out of balance by ${money.show(totals.difference)}`
        return { text, tone: 'text-danger' }
    }
    return { text: 'In balance', tone: 'text-success' }
}

function LineCount({ count }: { count: number }) {
    if (count < MAX_ENTRY_LINES) return null
    const tone = count > MAX_ENTRY_LINES ? 'text-danger' : 'text-muted-foreground'
    return (
        <Text testID="entry-line-limit" className={`text-sm ${tone}`}>
            {tooManyLinesMessage(MAX_ENTRY_LINES)}
        </Text>
    )
}

function Side({ id, label, value }: { id: string; label: string; value: string }) {
    return (
        <View className="flex-row gap-1">
            <Text className="text-sm text-muted-foreground">{label}</Text>
            <Text testID={`entry-total-${id}`} className="text-sm font-semibold text-foreground">
                {value}
            </Text>
        </View>
    )
}

export function EntryTotals({ money }: { money: EntryMoney }) {
    const { totals, count } = useTotals(money)
    const status = balanceStatus(totals, money)
    const side = (cents: number) => (totals.isTooLarge ? TOO_LARGE : money.show(cents))
    return (
        <View
            testID="entry-totals"
            className="flex-row flex-wrap items-center justify-end gap-x-6 gap-y-1 border-t border-border bg-surface-secondary px-4 py-2"
        >
            <LineCount count={count} />
            <Side id="debits" label="Debits" value={side(totals.debits)} />
            <Side id="credits" label="Credits" value={side(totals.credits)} />
            <Text testID="entry-balance-status" className={`text-sm font-semibold ${status.tone}`}>
                {status.text}
            </Text>
        </View>
    )
}

export function EntryBigTotal({ money }: { money: EntryMoney }) {
    const { totals } = useTotals(money)
    return (
        <Text testID="entry-big-total" className="shrink-0 text-xl font-semibold text-foreground">
            {totals.isTooLarge ? TOO_LARGE : money.show(totals.bigTotal)}
        </Text>
    )
}
