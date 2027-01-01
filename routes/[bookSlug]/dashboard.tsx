import { BookPage } from '../../components/book/BookPage'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function Dashboard() {
    return <BookPage title="Dashboard" />
}
