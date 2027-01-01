import { describe, expect, it } from 'vitest'
import { sequenceUsedMessage } from './messages'

describe('sequenceUsedMessage', () => {
    it('names the highest used number and the first free number', () => {
        expect(sequenceUsedMessage(1004)).toBe(
            'Numbers up to 1004 are already used. The next number must be 1005 or higher.'
        )
    })
})
