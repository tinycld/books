import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { TextInput, useForm, useWatch } from '@tinycld/core/client/ui/form'
import { Text, View } from 'react-native'
import { useAccessPeople } from '../../hooks/use-access-people'
import { useBook } from '../../hooks/use-book'
import { useBookAccess } from '../../hooks/use-book-access'
import { filterPeople } from '../../lib/access-levels'
import { OwnAccessError } from '../book/BookFrames'
import { AccessRow } from './AccessRow'

function AccessError({ isVisible, onRetry }: { isVisible: boolean; onRetry: () => void }) {
    if (!isVisible) return null
    return (
        <View
            accessibilityRole="alert"
            className="items-center gap-3 p-4"
            testID="books-settings-access-error"
        >
            <Text className="text-sm text-foreground">People could not be loaded.</Text>
            <Button
                size="sm"
                variant="outline"
                testID="books-settings-access-retry"
                onPress={onRetry}
            >
                <ButtonText>Retry</ButtonText>
            </Button>
        </View>
    )
}

function ArchivedNote({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <Text className="text-sm text-muted-foreground" testID="books-settings-access-archived">
            This book is archived, so its members cannot change.
        </Text>
    )
}

function AccessEmpty({ isVisible, search }: { isVisible: boolean; search: string }) {
    if (!isVisible) return null
    return (
        <Text className="py-4 text-sm text-muted-foreground" testID="books-settings-access-empty">
            {search ? `No one matches ${search}.` : 'No people to show.'}
        </Text>
    )
}

function PeopleLoading({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return <LoadingState />
}

function AccessBody() {
    const book = useBook()
    const { people, viewerId, viewerOrgRole, isReady, isError, retry } = useAccessPeople(book.id)
    const { control } = useForm({ defaultValues: { search: '' } })
    const search = useWatch({ control, name: 'search' }).trim()
    const { isBooksAdmin } = useBookAccess()
    const shown = isReady ? filterPeople(people, search) : []
    const rows = shown.map(person => (
        <AccessRow
            key={person.id}
            book={book}
            person={person}
            viewerId={viewerId}
            viewerOrgRole={viewerOrgRole}
            viewerIsBooksAdmin={isBooksAdmin}
        />
    ))
    return (
        <View className="gap-2" testID="books-settings-access">
            <ArchivedNote isVisible={book.isArchived} />
            <TextInput
                control={control}
                name="search"
                label="Search people"
                testID="books-settings-access-search"
            />
            <AccessError isVisible={isError} onRetry={retry} />
            <PeopleLoading isVisible={!isReady && !isError} />
            <View>{rows}</View>
            <AccessEmpty isVisible={isReady && shown.length === 0} search={search} />
        </View>
    )
}

/** Who has which access to the book of the screen. Only for an admin of that book. */
export function AccessSection() {
    const { isAdmin, isLoading, isError, retry } = useBookAccess()
    if (isError) return <OwnAccessError onRetry={retry} />
    if (isLoading) return <LoadingState />
    if (!isAdmin) {
        return (
            <Text
                className="p-6 text-sm text-muted-foreground"
                testID="books-settings-panel-admin-only"
            >
                Only an admin of this book can open this section.
            </Text>
        )
    }
    return <AccessBody />
}
