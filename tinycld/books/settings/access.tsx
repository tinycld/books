import { BookScope } from '../components/book/BookScope'
import { SectionPanelScreen } from '../components/settings/SectionPanel'

export default function AccessSettingsPanel() {
    return (
        <BookScope>
            <SectionPanelScreen section="access" />
        </BookScope>
    )
}
