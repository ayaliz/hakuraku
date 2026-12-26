export function bayesianWinRate(wins: number, trials: number, prior: number, k: number): number {
    return (wins + k * prior) / (trials + k);
}

export function median(values: readonly number[]): number {
    if (values.length === 0) return NaN;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function meanAndMedian(values: readonly number[]): { mean: number; median: number } {
    if (values.length === 0) return { mean: NaN, median: NaN };
    let sum = 0;
    for (let i = 0; i < values.length; i++) sum += values[i];
    return { mean: sum / values.length, median: median(values) };
}
