// The reports of books, in the shown book
import { HelpIcon } from '@tinycld/core/client/components/help/HelpIcon'
import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useShortcutScope } from '@tinycld/core/client/lib/shortcuts'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { ShortcutButton } from '@tinycld/core/client/ui/shortcut-button'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useBook } from '../../hooks/use-book'
import { type ReportGroup, useBookReports } from '../../hooks/use-book-reports'
import { reportHref } from '../../lib/report-href'
import { BookPage } from '../book/BookPage'
import { NewReportDialog } from './NewReportDialog'

const NEW = { keys: 'n', scope: 'list' } as const

function ReportRow({ id, title }: { id: string; title: string }) {
    const { slug } = useBook()
    return (
        <Pressable
            testID={`books-reports-row-${id}`}
            accessibilityRole="link"
            onPress={() => openPage(reportHref(slug, id))}
            className="min-h-11 justify-center rounded-md px-3 py-2 hover:bg-accent"
        >
            <Text className="text-base text-foreground">{title}</Text>
        </Pressable>
    )
}

function Group({ group }: { group: ReportGroup }) {
    const rows = group.reports.map(report => (
        <ReportRow key={report.id} id={report.id} title={report.title} />
    ))
    return (
        <View testID={`books-reports-group-${group.key}`} className="gap-1">
            <Text
                accessibilityRole="header"
                aria-level={2}
                className="px-3 text-sm font-semibold text-muted-foreground"
            >
                {group.title}
            </Text>
            {rows}
        </View>
    )
}

function LoadError({ isVisible, onRetry }: { isVisible: boolean; onRetry: () => void }) {
    if (!isVisible) return null
    return (
        <View testID="books-reports-error" className="items-start gap-2">
            <Text role="alert" className="text-sm text-danger">
                Could not load the reports
            </Text>
            <Button variant="outline" size="sm" onPress={onRetry}>
                <ButtonText>Retry</ButtonText>
            </Button>
        </View>
    )
}

function Loading({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <View testID="books-reports-loading">
            <LoadingState />
        </View>
    )
}

const EMPTY_OF_MAKER =
    'No reports for you yet. A report shows here when you save one, or when a person shares one with you.'
const EMPTY_OF_READER =
    'No reports for you yet. A report shows here when a person shares one with you.'

// A guest of one book has no report that comes with books
function Empty({ isVisible, canCreate }: { isVisible: boolean; canCreate: boolean }) {
    if (!isVisible) return null
    const text = canCreate ? EMPTY_OF_MAKER : EMPTY_OF_READER
    return (
        <Text testID="books-reports-empty" className="p-3 text-sm text-muted-foreground">
            {text}
        </Text>
    )
}

function NewReportButton({ isVisible, onPress }: { isVisible: boolean; onPress: () => void }) {
    const scope = useShortcutScope('list')
    if (!isVisible) return null
    return (
        <ShortcutButton
            label="New report"
            size="sm"
            testID="books-reports-new"
            shortcut={NEW}
            scopeOwner={scope}
            onPress={onPress}
        />
    )
}

export function ReportList() {
    const { groups, canCreate, isListReady, isReady, isError, retry } = useBookReports()
    // A dialog of this screen only
    const [isChoosing, setChoosing] = useState(false)
    const shown = isListReady ? groups.map(group => <Group key={group.key} group={group} />) : null
    return (
        <BookPage title="Reports">
            <View className="flex-row items-center justify-end gap-2">
                <HelpIcon topic="books:reports" />
                <NewReportButton isVisible={canCreate} onPress={() => setChoosing(true)} />
            </View>
            <LoadError isVisible={isError} onRetry={retry} />
            <Loading isVisible={!isReady && !isError} />
            <View testID="books-reports" className="gap-4">
                {shown}
                <Empty isVisible={isReady && groups.length === 0} canCreate={canCreate} />
            </View>
            <NewReportDialog isVisible={isChoosing} onClose={() => setChoosing(false)} />
        </BookPage>
    )
}
