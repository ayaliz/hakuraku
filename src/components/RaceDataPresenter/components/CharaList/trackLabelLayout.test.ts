import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutTrackLabels, type TrackLabelBox } from './trackLabelLayout';

test('nearby slope and phase labels use separate rows, including identical distances', () => {
    const labels: TrackLabelBox[] = [
        { position: 100, width: 35, preferredRow: 1 },
        { position: 105, width: 35, preferredRow: 1 },
        { position: 105, width: 35, preferredRow: 0 },
        { position: 110, width: 35, preferredRow: 1 },
        { position: 220, width: 35, preferredRow: 1 },
    ];
    const before = structuredClone(labels);
    const layout = layoutTrackLabels(labels, 300);
    assert.equal(new Set(layout.slice(0, 4).map(label => label.row)).size, 4);
    assert.equal(layout[4].row, 1); // Reuse the preferred row after the cluster.
    assert.deepEqual(labels, before);
});

test('layout respects measured widths, viewport edges and resize without same-row overlaps', () => {
    for (const width of [180, 500, 1000]) {
        const labels = [0, 0.02, 0.3, 0.31, 0.32, 0.8, 0.99, 1].map((fraction, i) => ({
            position: width * fraction, width: 40 + i, preferredRow: i % 2,
        }));
        const layout = layoutTrackLabels(labels, width);
        for (let i = 0; i < layout.length; i++) {
            const left = layout[i].left - labels[i].width / 2;
            const right = layout[i].left + labels[i].width / 2;
            assert.ok(left >= 0 && right <= width);
            for (let j = 0; j < i; j++) {
                if (layout[i].row !== layout[j].row) continue;
                const otherLeft = layout[j].left - labels[j].width / 2;
                const otherRight = layout[j].left + labels[j].width / 2;
                assert.ok(left >= otherRight + 6 || otherLeft >= right + 6);
            }
        }
    }
    assert.deepEqual(layoutTrackLabels([], 0), []);
});

test('corner boundary distances stagger in their own band and remain inside the plot', () => {
    const distances = [0, 246, 496, 875, 1125, 1375, 1700, 1950, 2190, 2500];
    const labels = distances.map(distance => ({
        position: distance / 2500 * 320,
        width: `${distance}m`.length * 6,
        preferredRow: 0,
    }));
    const layout = layoutTrackLabels(labels, 320);
    assert.ok(layout.some(label => label.row > 0));
    for (let i = 0; i < layout.length; i++) {
        assert.ok(layout[i].left - labels[i].width / 2 >= 0);
        assert.ok(layout[i].left + labels[i].width / 2 <= 320);
        for (let j = 0; j < i; j++) {
            if (layout[i].row === layout[j].row) {
                assert.ok(layout[i].left - labels[i].width / 2 >= layout[j].left + labels[j].width / 2 + 6);
            }
        }
    }
});
