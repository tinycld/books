import { SettingsShell } from '../../../components/settings/SettingsShell'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function BookAccessScreen() {
    return <SettingsShell section="access" />
}
