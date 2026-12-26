/** Physical corner number, counting backwards from the final (fourth) corner.
 * The course list contains encounters and can start mid-lap or span several laps.
 */
export function courseCornerNumber(index: number, cornerCount: number): number {
    if (!Number.isInteger(index) || !Number.isInteger(cornerCount)
        || cornerCount < 1 || index < 0 || index >= cornerCount) {
        throw new RangeError('Invalid course corner index or count.');
    }
    return ((index - cornerCount + 4) % 4 + 4) % 4 + 1;
}
