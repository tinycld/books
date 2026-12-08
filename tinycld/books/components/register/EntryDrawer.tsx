import { useStore } from '@tinycld/core/lib/pocketbase'
import { useThemeColor } from '@tinycld/core/lib/use-app-theme'
import {
    DrawerBackdrop,
    DrawerBody,
    DrawerCloseButton,
    DrawerContent,
    DrawerHeader,
} from '@tinycld/core/ui/drawer'
import { router } from 'expo-router'
import { X } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import { useBookHref } from '../../hooks/useBookHref'
import { useBookRecord } from '../../hooks/useBookRecord'
import { entryHref } from '../../lib/entry-route'
import { amountText } from '../../lib/money'
import { lineStatusTone } from '../../lib/reconcile-status'
import { type EntryDetail, entryNumberLabel } from '../../lib/register'
import { formatDay } from '../../lib/register-range'
import { useRegisterStore } from '../../stores/register-store'
import { BookDrawer } from '../book/BookDrawer'

interface Placement {
    isWide: boolean
    isTablet: boolean
}

interface PlacementProps {
    presentation: 'inline' | 'overlay'
    anchor: 'right' | 'bottom'
    size: 'md'
}

function placementProps({ isWide, isTablet }: Placement): PlacementProps {
    if (isWide && !isTablet) return { presentation: 'inline', anchor: 'right', size: 'md' }
    if (isTablet) return { presentation: 'overlay', anchor: 'right', size: 'md' }
    return { presentation: 'overlay', anchor: 'bottom', size: 'md' }
}

function isInline({ isWide, isTablet }: Placement) {
    return isWide && !isTablet
}

function contentClass({ isWide, isTablet }: Placement) {
    return isInline({ isWide, isTablet }) ? 'w-[380px]' : undefined
}

function Field({ id, label, value }: { id: string; label: string; value: string }) {
    return (
        <View testID={`register-drawer-field-${id}`} className="gap-0.5">
            <Text className="text-xs text-muted-foreground">{label}</Text>
            <Text className="text-sm text-foreground">{value}</Text>
        </View>
    )
}

type DetailLine = EntryDetail['lines'][number]

function LineAccountName({ accountId }: { accountId: string }) {
    const [accountsCollection] = useStore('books_accounts')
    const { record } = useBookRecord(accountsCollection, accountId)
    return (
        <Text numberOfLines={2} className="min-w-0 flex-1 text-sm text-foreground">
            {record?.name ?? ''}
        </Text>
    )
}

function LineMemo({ memo }: { memo: string }) {
    if (memo === '') return null
    return (
        <Text numberOfLines={2} className="text-xs text-muted-foreground">
            {memo}
        </Text>
    )
}

// The line's customer or vendor, under its account; an empty node when it names none, so
// the line's Name is present (blank) like the read view's.
function LineParty({ name, index }: { name: string; index: number }) {
    return (
        <Text
            testID={`entry-line-party-${index}`}
            numberOfLines={1}
            className="text-xs text-foreground"
        >
            {name}
        </Text>
    )
}

// The register line's Status word, and the statement of a reconciled line
// (reconcile spec §3 "The account register").
function LineStatus({ line, statementText }: { line: DetailLine; statementText: string }) {
    const word = line.reconcileWord
    if (word === '') return null
    const tone = lineStatusTone(word)
    return (
        <View
            testID={`register-drawer-status-${line.id}`}
            className="flex-row flex-wrap items-center gap-x-2"
        >
            <Text className={`text-xs ${tone}`}>{word}</Text>
            <StatementNote text={statementText} />
        </View>
    )
}

function StatementNote({ text }: { text: string }) {
    if (text === '') return null
    return <Text className="text-xs text-muted-foreground">{text}</Text>
}

function DrawerLine({
    line,
    index,
    currency,
    statementText,
}: {
    line: DetailLine
    index: number
    currency: string
    statementText: string
}) {
    const bg = line.isThisAccount ? 'bg-accent' : ''
    return (
        <View
            testID={`register-drawer-line-${line.id}`}
            className={`gap-0.5 border-b border-border px-2 py-2 ${bg}`}
        >
            <View className="flex-row items-center gap-2">
                <LineAccountName accountId={line.accountId} />
                <Text className="w-24 text-right text-sm text-foreground">
                    {amountText(line.debit, currency)}
                </Text>
                <Text className="w-24 text-right text-sm text-foreground">
                    {amountText(line.credit, currency)}
                </Text>
            </View>
            <LineParty name={line.partyName} index={index} />
            <LineMemo memo={line.memo} />
            <LineStatus line={line} statementText={statementText} />
        </View>
    )
}

function LinesHeading() {
    const cell = 'text-xs font-semibold uppercase text-muted-foreground'
    return (
        <View className="flex-row items-center gap-2 border-b border-border px-2 py-1">
            <Text className={`min-w-0 flex-1 ${cell}`}>Account</Text>
            <Text className={`w-24 text-right ${cell}`}>Debit</Text>
            <Text className={`w-24 text-right ${cell}`}>Credit</Text>
        </View>
    )
}

function EntryFields({
    detail,
    currency,
    statementTexts,
}: {
    detail: EntryDetail | null
    currency: string
    statementTexts: Readonly<Record<string, string>>
}) {
    if (!detail) return null
    const lines = detail.lines.map((line, index) => (
        <DrawerLine
            key={line.id}
            line={line}
            index={index}
            currency={currency}
            statementText={statementTexts[line.id] ?? ''}
        />
    ))
    return (
        <View className="gap-3">
            <View className="flex-row flex-wrap gap-x-6 gap-y-3">
                <Field id="date" label="Date" value={formatDay(detail.date)} />
                <Field id="number" label="Number" value={entryNumberLabel(detail.number)} />
                <Field id="type" label="Type" value={detail.typeLabel} />
                <Field id="status" label="Status" value={detail.statusLabel} />
            </View>
            <Field id="memo" label="Memo" value={detail.memo} />
            <View>
                <LinesHeading />
                {lines}
            </View>
        </View>
    )
}

function OpenEntryLink({ detail, onClose }: { detail: EntryDetail | null; onClose: () => void }) {
    const bookHref = useBookHref()
    const entryId = useRegisterStore(s => s.selected?.entryId)
    if (!entryId) return null
    const href = entryHref({
        id: entryId,
        doc_type: detail?.docType ?? 'journal',
        origin: detail?.origin ?? 'manual',
        document: detail?.document ?? '',
        sequence: detail?.sequence ?? 0,
        status: detail?.status ?? 'draft',
    })
    return (
        <Pressable
            testID="register-drawer-open-entry"
            accessibilityRole="link"
            onPress={() => {
                onClose()
                router.push(bookHref(href))
            }}
            style={{ minHeight: 44, justifyContent: 'center' }}
        >
            <Text className="text-sm font-medium text-primary">Open entry</Text>
        </Pressable>
    )
}

interface EntryDrawerProps extends Placement {
    detail: EntryDetail | null
    // "Statement of Oct 31, 2026" for each reconciled line of the register's account, by line id.
    statementTexts: Readonly<Record<string, string>>
    currency: string
    onClose: () => void
}

export function EntryDrawer({
    detail,
    statementTexts,
    currency,
    onClose,
    ...placement
}: EntryDrawerProps) {
    const closeColor = useThemeColor('foreground')
    const number = entryNumberLabel(detail?.number ?? '')
    return (
        <BookDrawer isOpen={detail !== null} onClose={onClose} {...placementProps(placement)}>
            <DrawerBackdrop testID="register-drawer-backdrop" />
            <DrawerContent
                testID="register-entry-drawer"
                role={isInline(placement) ? 'complementary' : 'dialog'}
                accessibilityLabel={`Entry ${number}`}
                className={contentClass(placement)}
            >
                <DrawerHeader className="border-b border-border">
                    <Text className="text-lg font-semibold text-foreground">{number}</Text>
                    <DrawerCloseButton
                        accessibilityLabel="Close"
                        testID="register-drawer-close"
                        style={{ minWidth: 44, minHeight: 44 }}
                    >
                        <X size={18} color={closeColor} />
                    </DrawerCloseButton>
                </DrawerHeader>
                <DrawerBody style={{ flexShrink: 1 }}>
                    <OpenEntryLink detail={detail} onClose={onClose} />
                    <EntryFields
                        detail={detail}
                        currency={currency}
                        statementTexts={statementTexts}
                    />
                </DrawerBody>
            </DrawerContent>
        </BookDrawer>
    )
}
