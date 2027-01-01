// The keys of a name. Both sides use them: the server stores them, and a screen finds a name in what it has

import { fold } from '@ferrobase/client/text'

// `Default_Ignorable_Code_Point` has the Hangul fillers, which are letters that show nothing
const VISIBLE = /[^\p{White_Space}\p{Cc}\p{Cf}\p{M}\p{Default_Ignorable_Code_Point}]/u

/** True when the name has a character that a person sees. */
export const hasVisibleText = (name: string) => VISIBLE.test(name)

/** NFD, fold, NFC: composed and decomposed letters give one name (Unicode D145). */
export const nameKey = (name: string) => (fold(name.trim().normalize('NFD')) ?? '').normalize('NFC')

/** As `nameKey`, with no accents and no control characters: the order of a list. */
export const sortName = (name: string) =>
    nameKey(name)
        .normalize('NFD')
        .replace(/[\p{Mn}\p{Cc}]/gu, '')
        .normalize('NFC')
