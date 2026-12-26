import type { SerializedSkillWinBreakdownRow } from '../../../../features/umalogs/model/skillCache';

export type BuildShareThreshold = 0 | 1 | 2 | 3;

export function meetsSkillBuildShare(builds: number, population: number, threshold: BuildShareThreshold): boolean {
    if (threshold === 0) return true;
    return population > 0 && builds >= 10 && builds * 100 >= population * threshold;
}

export function skillBuildShareLabel(builds: number, population: number, style: string): string {
    const share = population > 0 ? builds / population * 100 : 0;
    const percent = share > 0 && share < .1 ? '<0.1%' : `${share.toFixed(1)}%`;
    return `${builds.toLocaleString('en-US')} of ${population.toLocaleString('en-US')} ${style} builds · ${percent} share`;
}

export function filterSkillWinStyles(
    rows: SerializedSkillWinBreakdownRow[] | null | undefined,
    selectedStrategy: string,
    allowedStyles?: readonly string[],
    preserveRows = false,
): SerializedSkillWinBreakdownRow[] | null {
    if (!rows?.length || (selectedStrategy === 'all' && !allowedStyles)) return rows ?? null;
    return rows.map(row => {
        if (preserveRows && row.total === null) return row;
        const cellsByStrategy = Object.fromEntries([5, 1, 2, 3, 4].map(style => {
            const key = String(style);
            return [key, (selectedStrategy === 'all' || selectedStrategy === key)
                && (!allowedStyles || allowedStyles.includes(key)) ? row.cellsByStrategy[key] ?? null : null];
        }));
        const total = Object.values(cellsByStrategy).reduce<{ apps: number; wins: number }>((sum, cell) => ({
            apps: sum.apps + (cell?.apps ?? 0), wins: sum.wins + (cell?.wins ?? 0),
        }), { apps: 0, wins: 0 });
        return { ...row, cellsByStrategy, total, apps: total.apps };
    }).filter(row => preserveRows || row.apps > 0);
}
