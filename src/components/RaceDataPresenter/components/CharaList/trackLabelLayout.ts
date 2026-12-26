export interface TrackLabelBox {
    position: number;
    width: number;
    preferredRow: number;
}

/** Place labels in the nearest free row without moving their distance anchors. */
export function layoutTrackLabels(labels: TrackLabelBox[], containerWidth: number, gap = 6) {
    const rows: number[] = [];
    const result = labels.map(() => ({ left: 0, row: 0 }));
    labels.map((label, index) => ({ ...label, index }))
        .sort((a, b) => a.position - b.position || a.index - b.index)
        .forEach(label => {
            const width = Math.min(Math.max(0, label.width), Math.max(0, containerWidth));
            const left = Math.max(0, Math.min(containerWidth - width, label.position - width / 2));
            const preferred = Math.max(0, Math.floor(label.preferredRow));
            const choices = [preferred, ...Array.from({ length: rows.length + 1 }, (_, row) => row)
                .filter(row => row !== preferred)];
            const row = choices.find(row => rows[row] === undefined || left >= rows[row] + gap)!;
            rows[row] = left + width;
            result[label.index] = { left: left + width / 2, row };
        });
    return result;
}
