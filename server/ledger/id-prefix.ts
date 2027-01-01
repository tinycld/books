/**
 * The 22 characters that each id of one raw insert starts with, from one `newId()`: its time and the last 12 of its 16
 * random characters. Not its first 22 characters: the ids of one runtime go up by one in the same millisecond, so two
 * such ids differ in their last characters only, and two statements would make the same ids.
 */
export function idPrefix(seed: string): string {
    return seed.slice(0, 10) + seed.slice(14)
}
