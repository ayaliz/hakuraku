import assert from 'node:assert/strict';
import test from 'node:test';
import { courseCornerNumber } from './courseCornerNumber';

test('Nakayama 2500m encounters corners 3, 4, 1, 2, 3, 4', () => {
    assert.deepEqual(Array.from({ length: 6 }, (_, index) => courseCornerNumber(index, 6)), [3, 4, 1, 2, 3, 4]);
});

test('physical numbering handles two corners, full laps and a mid-corner start', () => {
    for (const expected of [[4], [3, 4], [2, 3, 4], [1, 2, 3, 4], [1, 2, 3, 4, 1, 2, 3, 4]]) {
        assert.deepEqual(expected.map((_, index) => courseCornerNumber(index, expected.length)), expected);
    }
});

test('invalid corner positions are rejected', () => {
    for (const [index, count] of [[0, 0], [-1, 4], [4, 4], [0.5, 4]]) {
        assert.throws(() => courseCornerNumber(index, count), RangeError);
    }
});
