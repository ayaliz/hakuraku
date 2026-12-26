/** Apply research replacements only to the factor's own inheritance position. */
export function applyResearchFactors(ids: number[], extensions: unknown, positionId = 1): number[] {
    const replacements = new Map<number, number>();
    if (Array.isArray(extensions)) for (const raw of extensions) {
        if (!raw || typeof raw !== "object") continue;
        const entry = raw as Record<string, unknown>;
        const position = Number(entry.position_id);
        const base = Number(entry.base_factor_id);
        const factor = Number(entry.factor_id);
        if (position !== positionId || !Number.isSafeInteger(base) || !Number.isSafeInteger(factor)
            || base <= 0 || factor <= base || Math.floor(base / 100) !== Math.floor(factor / 100)
            || base % 100 < 1 || factor % 100 > 3) continue;
        replacements.set(base, Math.max(replacements.get(base) ?? base, factor));
    }
    return [...new Set(ids.map(id => {
        let current = id;
        while (replacements.has(current)) current = replacements.get(current)!;
        return current;
    }))].sort((a, b) => a - b);
}
