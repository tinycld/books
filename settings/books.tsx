import { KeyboardScrollView } from '@tinycld/core/client/components/KeyboardScrollView'
import { View } from 'react-native'
import { BooksSection } from '../components/book/BooksSection'

export default function BooksSettings() {
    // Core gives a panel of a package no scroll view of its own
    return (
        <KeyboardScrollView contentContainerClassName="p-4">
            <View testID="books-settings-panel">
                <BooksSection />
            </View>
        </KeyboardScrollView>
    )
}
