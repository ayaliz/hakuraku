import React from "react";
import type { SkillActivationBuckets, SkillActivationBucketSeries } from "../../types";
import type { SerializedSkillWinBreakdownCell, SerializedSkillWinBreakdownRow } from "../../../../features/umalogs/model/skillCache";
import { STRATS, STRAT_LABELS } from "./skillUtils";
import { filterSkillWinStyles } from './skillBuildShare';

function formatSerializedWinBreakdownCell(cell: SerializedSkillWinBreakdownCell | undefined | null) {
    if (!cell || cell.apps === 0) return { el: <span className="swb-empty">-</span>, title: undefined };
    return {
        el: <span className="swb-pct">{(cell.wins / cell.apps * 100).toFixed(1)}%</span>,
        title: `${cell.wins.toLocaleString('en-US')}W / ${cell.apps.toLocaleString('en-US')}`,
    };
}

export function filterWinBreakdownRows(
    rows: SerializedSkillWinBreakdownRow[] | null | undefined,
    selectedStrategy: string,
    allowedStyles?: readonly string[],
    preserveRows = false,
): SerializedSkillWinBreakdownRow[] | null {
    return filterSkillWinStyles(rows, selectedStrategy, allowedStyles, preserveRows);
}

function sumBucketRange(buckets: number[] | undefined, start: number, end: number): number {
    if (!buckets) return 0;
    let total = 0;
    for (let index = start; index <= end; index++) total += buckets[index] ?? 0;
    return total;
}

export function buildBucketRangeWinBreakdownRows(
    rows: SerializedSkillWinBreakdownRow[] | null | undefined,
    buckets: SkillActivationBuckets,
    start: number,
    end: number,
): SerializedSkillWinBreakdownRow[] | null {
    if (!rows?.length) return null;
    return rows.map((row) => {
        let series: SkillActivationBucketSeries | undefined;
        if (row.cohort === "variant" && row.variantId !== null) {
            series = buckets.byVariant?.[String(row.variantId)];
        } else if (row.cohort === "activatedAny" || row.isTotal) {
            series = buckets;
        }
        // These cohorts have no activation distance. Keep their place in the table.
        if (!series) return {
            ...row,
            apps: 0,
            cellsByStrategy: Object.fromEntries(STRATS.map(strategy => [String(strategy), null])),
            total: null,
        };

        const cellsByStrategy = Object.fromEntries(
            STRATS.map((strategy) => {
                const key = String(strategy);
                const activationBuckets = series.byStrategy[key];
                const winBuckets = series.winByStrategy?.[key];
                if (!activationBuckets || !winBuckets) return [key, null];
                return [key, {
                    apps: sumBucketRange(activationBuckets, start, end),
                    wins: sumBucketRange(winBuckets, start, end),
                }];
            }),
        );
        const total = {
            apps: sumBucketRange(series.all, start, end),
            wins: sumBucketRange(series.win, start, end),
        };
        return { ...row, apps: total.apps, cellsByStrategy, total };
    });
}

interface SerializedWinBreakdownTableProps {
    rows: SerializedSkillWinBreakdownRow[] | null | undefined;
    rangeLabel?: string;
    onClearRange?: () => void;
}

const SerializedWinBreakdownTable: React.FC<SerializedWinBreakdownTableProps> = ({ rows, rangeLabel, onClearRange }) => {
    if (!rows || rows.length === 0) return null;
    const hasNeitherCohort = rows.some((row) => row.cohort === "activatedNeither");

    return (
        <div className="swb-container">
            <div className="swb-header">
                <span>{hasNeitherCohort ? "Win rates by skill activation" : "Win rates if skill activated"}</span>
                {rangeLabel && <span className="swb-range-label">{rangeLabel}</span>}
                {rangeLabel && onClearRange && (
                    <button type="button" className="swb-range-clear" onClick={onClearRange}>Clear range</button>
                )}
            </div>
            <table className="swb-table">
                <thead>
                    <tr>
                        <th className="swb-label-col" />
                        {STRATS.map(s => <th key={s} className="swb-strat-col">{STRAT_LABELS[s]}</th>)}
                        <th className="swb-total-col">Total</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map(({ label, apps, isTotal, variantId, cohort, observationUnit, cellsByStrategy, total }) => {
                        const isNeither = cohort === "activatedNeither";
                        const unavailableInRange = !!rangeLabel && total === null;
                        const rawUnit = (observationUnit === "entries" ? "umas" : observationUnit) ?? (isNeither || cohort === 'notLearned' ? "umas" : "activations");
                        const countNoun = apps === 1
                            ? (rawUnit === "umas" ? "uma" : rawUnit === "activations" ? "activation" : rawUnit)
                            : rawUnit;
                        return (
                            <tr
                                key={cohort === "variant" ? `variant-${variantId}` : cohort ?? variantId ?? "all"}
                                className={isTotal ? "swb-row--total" : ""}
                            >
                                <td
                                    className="swb-label"
                                    title={unavailableInRange
                                        ? `${label} (not available for an activation-distance range)`
                                        : cohort === 'notLearned'
                                        ? `${label} (${apps.toLocaleString('en-US')} ${apps === 1 ? 'uma' : 'umas'} where no skill variant was learned)`
                                        : observationUnit ? `${label} (${apps.toLocaleString('en-US')} ${countNoun})` : isNeither
                                        ? `${label} (${apps.toLocaleString('en-US')} ${apps === 1 ? 'uma' : 'umas'} where no skill variant activated)`
                                        : `${label} (${apps.toLocaleString('en-US')} ${countNoun})`}
                                >
                                    {label}
                                    <span className="swb-apps"> ({unavailableInRange ? '-' : apps.toLocaleString('en-US')} {countNoun})</span>
                                </td>
                                {STRATS.map((strategy) => {
                                    const { el, title } = formatSerializedWinBreakdownCell(cellsByStrategy[String(strategy)]);
                                    return <td key={strategy} className="swb-cell" title={title}>{el}</td>;
                                })}
                                {(() => {
                                    const { el, title } = formatSerializedWinBreakdownCell(total);
                                    return <td className="swb-cell swb-cell--all" title={title}>{el}</td>;
                                })()}
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
};

export default SerializedWinBreakdownTable;
