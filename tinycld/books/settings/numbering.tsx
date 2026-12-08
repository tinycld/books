import { BookPanelScope } from '../components/settings/BookPanelScope'
import { SectionPanelScreen } from '../components/settings/SectionPanel'

export default function NumberingSettingsPanel() {
    return (
        <BookPanelScope>
            <SectionPanelScreen section="numbering" />
        </BookPanelScope>
    )
}
