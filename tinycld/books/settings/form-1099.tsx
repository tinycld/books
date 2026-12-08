import { BookPanelScope } from '../components/settings/BookPanelScope'
import { SectionPanelScreen } from '../components/settings/SectionPanel'

export default function Form1099SettingsPanel() {
    return (
        <BookPanelScope>
            <SectionPanelScreen section="form-1099" />
        </BookPanelScope>
    )
}
