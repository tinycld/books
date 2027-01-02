// The lines of an entry that only reads, and their totals: rows of a table, or cards on a phone
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { Text, View } from 'react-native'
import { accountLabel } from '../../hooks/use-account-options'
import { useAccounts } from '../../hooks/use-accounts'
import type { EntryLine } from '../../hooks/use-entry'
import type { EntryMoney } from '../../lib/entry-money'

// Room for the largest amount of a line. It does not shrink: the account and the memo give way
const AMOUNT = 'w-44 shrink-0 items-end'

interface LineViewProps {
    line: EntryLine
    index: number
    account: string
    money: EntryMoney
}

function LineCell({ id, text, className }: { id: string; text: string; className: string }) {
    return (
        <View testID={id} className={className}>
            <Text className="text-sm text-foreground">{text}</Text>
        </View>
    )
}

function LineRow({ line, index, account, money }: LineViewProps) {
    return (
        <View
            testID={`entry-line-${index}`}
            className="min-h-11 flex-row items-center gap-2 border-b border-border px-4 py-1"
        >
            <LineCell
                id={`entry-line-account-${index}`}
                text={account}
                className="min-w-0 flex-[3]"
            />
            <LineCell
                id={`entry-line-debit-${index}`}
                text={money.text(line.debit ?? 0)}
                className={AMOUNT}
            />
            <LineCell
                id={`entry-line-credit-${index}`}
                text={money.text(line.credit ?? 0)}
                className={AMOUNT}
            />
            <LineCell
                id={`entry-line-memo-${index}`}
                text={line.memo ?? ''}
                className="min-w-0 flex-[2]"
            />
        </View>
    )
}

function SideMarker({ isVisible, label }: { isVisible: boolean; label: string }) {
    if (!isVisible) return null
    return <Text className="text-xs text-muted-foreground">{label}</Text>
}

function LineCard({ line, index, account, money }: LineViewProps) {
    const debit = line.debit ?? 0
    const credit = line.credit ?? 0
    return (
        <View testID={`entry-line-${index}`} className="gap-0.5 border-b border-border px-4 py-2">
            <View className="flex-row items-center justify-between gap-3">
                <LineCell
                    id={`entry-line-account-${index}`}
                    text={account}
                    className="min-w-0 flex-1"
                />
                <View className="flex-row items-baseline gap-1">
                    <LineCell
                        id={`entry-line-debit-${index}`}
                        text={money.text(debit)}
                        className=""
                    />
                    <LineCell
                        id={`entry-line-credit-${index}`}
                        text={money.text(credit)}
                        className=""
                    />
                    <SideMarker isVisible={debit !== 0} label="Dr" />
                    <SideMarker isVisible={credit !== 0} label="Cr" />
                </View>
            </View>
            <Text testID={`entry-line-memo-${index}`} className="text-xs text-muted-foreground">
                {line.memo}
            </Text>
        </View>
    )
}

function Heading({ label, className }: { label: string; className: string }) {
    return (
        <View className={className}>
            <Text className="text-xs font-semibold uppercase text-muted-foreground">{label}</Text>
        </View>
    )
}

function HeadingRow({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <View className="flex-row items-center gap-2 border-b border-border px-4 py-1">
            <Heading label="Account" className="min-w-0 flex-[3]" />
            <Heading label="Debit" className={AMOUNT} />
            <Heading label="Credit" className={AMOUNT} />
            <Heading label="Memo" className="min-w-0 flex-[2]" />
        </View>
    )
}

export function EntryReadLines({ lines, money }: { lines: EntryLine[]; money: EntryMoney }) {
    const isWide = useBreakpoint() !== 'mobile'
    const { accounts } = useAccounts()
    const names = new Map(accounts.map(account => [account.id, accountLabel(account)]))
    const Line = isWide ? LineRow : LineCard
    const rows = lines.map((line, index) => (
        <Line
            key={line.id}
            line={line}
            index={index}
            account={names.get(line.account) ?? ''}
            money={money}
        />
    ))
    return (
        <View testID="entry-lines">
            <HeadingRow isVisible={isWide} />
            {rows}
        </View>
    )
}

function Total({ id, label, value }: { id: string; label: string; value: string }) {
    return (
        <View className="flex-row gap-1">
            <Text className="text-sm text-muted-foreground">{label}</Text>
            <Text testID={`entry-total-${id}`} className="text-sm font-semibold text-foreground">
                {value}
            </Text>
        </View>
    )
}

export function EntryReadTotals({ lines, money }: { lines: EntryLine[]; money: EntryMoney }) {
    const debits = lines.reduce((sum, line) => sum + (line.debit ?? 0), 0)
    const credits = lines.reduce((sum, line) => sum + (line.credit ?? 0), 0)
    return (
        <View
            testID="entry-totals"
            className="flex-row flex-wrap items-center justify-end gap-x-6 gap-y-1 border-t border-border bg-surface-secondary px-4 py-2"
        >
            <Total id="debits" label="Debits" value={money.show(debits)} />
            <Total id="credits" label="Credits" value={money.show(credits)} />
        </View>
    )
}
