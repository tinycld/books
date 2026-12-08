import { BookPanelScope } from '../components/settings/BookPanelScope'
import { SectionPanelScreen } from '../components/settings/SectionPanel'

export default function AccessSettingsPanel() {
    return (
        <BookPanelScope>
            <SectionPanelScreen section="access" />
        </BookPanelScope>
    )
}
