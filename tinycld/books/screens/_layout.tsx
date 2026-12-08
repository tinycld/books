import { Stack } from 'expo-router'

// Books' outer stack: the landing (index), one book's screens ([bookSlug]) and the legacy
// redirect for slug-less links ([...legacy]).
export default function BooksRootLayout() {
    return <Stack screenOptions={{ headerShown: false }} />
}
