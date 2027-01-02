import { useParams } from 'one'
import { RegisterScreen } from '../../../components/register/RegisterScreen'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function AccountRegisterRoute() {
    const { id = '' } = useParams<{ id: string }>()
    // Another account is another register, which starts with its own range and order
    return <RegisterScreen key={id} accountId={id} />
}
