import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import type { ScopeOwner } from '@tinycld/core/client/lib/shortcuts'
import { FlatList, type ListRenderItemInfo, Text, View } from 'react-native'
import type { AccountImport } from '../../../hooks/use-account-import'
import type { ImportRow } from '../../../shared/account-import'
import { accountTypeDef } from '../../../shared/account-types'
import { KEYS, KeyButton } from './ImportKeys'

// The file can have 2,000 rows, so the list draws the rows near the view only
const ROW_HEIGHT = 64

const STATUS = {
    ready: { text: () => 'Ready', tone: 'text-foreground' },
    skipped: { text: (reason: string) => `Skipped: ${reason}`, tone: 'text-muted-foreground' },
    error: { text: (reason: string) => `Error: ${reason}`, tone: 'text-danger' },
}

const typeLabel = (type: string) => accountTypeDef(type)?.label ?? type

function WideCells({ row, isVisible }: { row: ImportRow; isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <>
            <Text
                testID="account-import-type"
                numberOfLines={1}
                className="w-28 text-sm text-foreground"
            >
                {typeLabel(row.type)}
            </Text>
            <Text
                testID="account-import-parent"
                numberOfLines={1}
                className="w-32 text-sm text-muted-foreground"
            >
                {row.parentPath || '—'}
            </Text>
        </>
    )
}

function PreviewRow({ row, total, isWide }: { row: ImportRow; total: number; isWide: boolean }) {
    const status = STATUS[row.status]
    const narrow = isWide ? [] : [typeLabel(row.type), row.parentPath || '—']
    const detail = [`Row ${row.line}`, row.number || 'no number', ...narrow].join(' · ')
    return (
        <View
            testID={`account-import-row-${row.line}`}
            role="listitem"
            aria-posinset={row.line}
            aria-setsize={total}
            style={{ height: ROW_HEIGHT }}
            className="flex-row items-center gap-2 border-b border-border px-2"
        >
            <Text numberOfLines={2} className={`w-28 text-xs ${status.tone}`}>
                {status.text(row.reason ?? '')}
            </Text>
            <View className="min-w-0 flex-1">
                <Text numberOfLines={1} className="text-sm text-foreground">
                    {row.name}
                </Text>
                <Text numberOfLines={1} className="text-xs text-muted-foreground">
                    {detail}
                </Text>
            </View>
            <WideCells row={row} isVisible={isWide} />
        </View>
    )
}

function RunState({ state }: { state: AccountImport }) {
    const { progress, failure } = state
    const row = failure?.line ? ` at Row ${failure.line}, ${failure.name}` : ''
    return (
        <View className="gap-1">
            <Text className="text-sm text-muted-foreground">
                {progress ? `${progress.done} of ${progress.total} imported` : ''}
            </Text>
            <Failure text={failure ? `The import stopped${row}: ${failure.message}` : ''} />
        </View>
    )
}

function Failure({ text }: { text: string }) {
    if (text === '') return null
    return (
        <Text role="alert" className="text-sm text-danger">
            {text}
        </Text>
    )
}

function runLabel(count: number) {
    if (count === 0) return 'Import'
    return count === 1 ? 'Import 1 account' : `Import ${count} accounts`
}

const layoutOf = (_: ArrayLike<ImportRow> | null | undefined, index: number) => ({
    length: ROW_HEIGHT,
    offset: ROW_HEIGHT * index,
    index,
})

export function PreviewStep({ state, scope }: { state: AccountImport; scope: ScopeOwner }) {
    const isWide = useBreakpoint() !== 'mobile'
    const { preview, readyCount, isRunning } = state
    const skipped = preview.filter(row => row.status === 'skipped').length
    const errors = preview.filter(row => row.status === 'error').length
    const renderRow = ({ item }: ListRenderItemInfo<ImportRow>) => (
        <PreviewRow row={item} total={preview.length} isWide={isWide} />
    )
    // The list is the one scroller of the page: a list in a scroller draws each row, and native warns
    return (
        <View className="min-h-0 flex-1 gap-3">
            <Text className="text-sm text-foreground">
                {`${readyCount} to import, ${skipped} skipped, ${errors} with errors. Rows with errors are not imported.`}
            </Text>
            <RunState state={state} />
            <FlatList
                role="list"
                accessibilityLabel={`${preview.length} rows`}
                data={preview}
                renderItem={renderRow}
                keyExtractor={row => String(row.line)}
                getItemLayout={layoutOf}
                className="min-h-0 shrink grow-0 rounded-md border border-border"
            />
            <View className="flex-row justify-end gap-2">
                <KeyButton
                    label="Back"
                    variant="outline"
                    shortcut={KEYS.back}
                    scope={scope}
                    isDisabled={isRunning}
                    onPress={state.goToMap}
                />
                <KeyButton
                    label={runLabel(readyCount)}
                    testID="account-import-run"
                    shortcut={KEYS.next}
                    scope={scope}
                    serverAction
                    isDisabled={isRunning || readyCount === 0}
                    onPress={state.runImport}
                />
            </View>
        </View>
    )
}
