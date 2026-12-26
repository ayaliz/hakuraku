import { useEffect, useMemo, useRef, useState } from 'react';
import { Loading, number, Panel, percent } from './components';
import type { TeamDistributionResponse } from './types';

type Props = {
    distribution?: TeamDistributionResponse;
    distinct: boolean;
    sort: 'rate' | 'lower';
    loading: boolean;
    error?: string;
    retry: () => void;
};

type Bin = { index: number; min: number; max: number; count: number; observedMin: number; observedMax: number };

// Thirty-three equal bins put 33.3% (1/3) and 66.7% (2/3) exactly on bin
// boundaries (bins 11 and 22) instead of splitting a bar.
const BIN_COUNT = 33;
const BIN_WIDTH = 100 / BIN_COUNT;
const NEUTRAL_BIN = 11; // 33.33%
const DOMINANT_BIN = 22; // 66.67%

const SVG_H = 240;
const ML = 50;
const MR = 20;
const MT = 14;
const MB = 42;
const PLOT_H = SVG_H - MT - MB;

function niceYMax(maxCount: number): { yMax: number; ticks: number[] } {
    if (maxCount <= 0) return { yMax: 1, ticks: [0, 1] };
    const rawStep = maxCount / 4;
    const mag = 10 ** Math.floor(Math.log10(rawStep));
    const norm = rawStep / mag;
    const niceStep = norm <= 1 ? mag : norm <= 2 ? 2 * mag : norm <= 5 ? 5 * mag : 10 * mag;
    const step = Math.max(1, Math.ceil(niceStep));
    const yMax = Math.ceil(maxCount / step) * step;
    const ticks: number[] = [];
    for (let v = 0; v <= yMax; v += step) ticks.push(v);
    return { yMax, ticks };
}

export default function PerformanceDistribution({ distribution, distinct: _distinct, sort: _sort, loading, error, retry }: Props) {
    const [hoveredBin, setHoveredBin] = useState<number | null>(null);
    const chartRef = useRef<HTMLDivElement>(null);
    const [chartWidth, setChartWidth] = useState(1080);

    useEffect(() => {
        const el = chartRef.current;
        if (!el) return;
        const measure = () => {
            const width = Math.round(el.getBoundingClientRect().width);
            if (width > 0) setChartWidth(Math.max(460, width));
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => observer.disconnect();
    }, [loading, distribution]);

    const stats = useMemo(() => {
        if (!distribution?.totalTeams || distribution.median === null || distribution.topDecile === null) return null;
        return {
            median: distribution.median,
            topDecile: distribution.topDecile,
        };
    }, [distribution]);

    const bins = useMemo(() => {
        if (!stats) return [];
        const result: Bin[] = Array.from({ length: BIN_COUNT }, (_, index) => ({
            index,
            min: index * BIN_WIDTH,
            max: (index + 1) * BIN_WIDTH,
            count: 0,
            observedMin: 100,
            observedMax: 0,
        }));
        for (const source of distribution?.bins ?? []) {
            const bin = result[source.index];
            if (!bin) continue;
            bin.count = source.count;
            bin.observedMin = source.observedMin * 100;
            bin.observedMax = source.observedMax * 100;
        }
        return result;
    }, [distribution, stats]);

    const { yMax, ticks, aboveNeutralShare, aboveDominantShare } = useMemo(() => {
        let maxCount = 0;
        let aboveNeutral = 0;
        let aboveDominant = 0;
        for (const bin of bins) {
            if (bin.count > maxCount) maxCount = bin.count;
            if (bin.index >= NEUTRAL_BIN) aboveNeutral += bin.count;
            if (bin.index >= DOMINANT_BIN) aboveDominant += bin.count;
        }
        const total = distribution?.totalTeams ?? 0;
        return {
            ...niceYMax(maxCount),
            aboveNeutralShare: total > 0 ? aboveNeutral / total : 0,
            aboveDominantShare: total > 0 ? aboveDominant / total : 0,
        };
    }, [bins, distribution?.totalTeams]);

    const plotW = Math.max(200, chartWidth - ML - MR);
    const toX = (pct: number) => ML + (pct / 100) * plotW;
    const toY = (count: number) => MT + PLOT_H - (count / yMax) * PLOT_H;
    const barSlotW = plotW / BIN_COUNT;
    const barGap = Math.max(2, Math.min(6, barSlotW * 0.16));
    const barW = Math.max(2, barSlotW - barGap);

    const averagePercent = distribution?.averageWinRate == null ? null : distribution.averageWinRate * 100;
    const neutralPercent = 100 / 3;
    const activeBin = hoveredBin !== null ? bins[hoveredBin] : null;

    return <Panel title="Team performance distribution" className="sim-performance-panel" controls={
        <span className="sim-performance-count">{distribution ? `${number(distribution.totalTeams)} matching teams` : loading ? 'Loading teams…' : 'Team count unavailable'}</span>
    }>
        {loading ? <Loading error={error} retry={retry} /> : error ? <Loading error={error} retry={retry} /> : !stats ?
            <p className="sim-empty">No evaluated teams match these requirements.</p> : <>
                <figure className="sim-performance-figure">
                    <div className="sim-performance-legend" aria-label="Chart reference lines">
                        {distribution?.averageWinRate != null && <span><i className="sim-performance-line sim-performance-line-population" aria-hidden="true" />Average {percent(distribution.averageWinRate)}</span>}
                        <span><i className="sim-performance-line sim-performance-line-neutral" aria-hidden="true" />33.3% neutral</span>
                        <span><i className="sim-performance-swatch" aria-hidden="true" />Lower bound ≥33.3%</span>
                    </div>
                    <div
                        ref={chartRef}
                        className="sim-performance-chart"
                        style={{ position: 'relative' }}
                        role="img"
                        aria-label={`Histogram of ${number(distribution?.totalTeams ?? 0)} matching evaluated teams across 33 equal 95% interval lower-bound bins. Median lower bound ${percent(stats.median)}; top ten percent begin at ${percent(stats.topDecile)}.`}
                        onMouseLeave={() => setHoveredBin(null)}
                    >
                        <svg width="100%" height={SVG_H} viewBox={`0 0 ${chartWidth} ${SVG_H}`} style={{ display: 'block' }}>
                            {ticks.map(t => {
                                const y = toY(t);
                                return <g key={t}>
                                    <line x1={ML} x2={ML + plotW} y1={y} y2={y} stroke="#344056" strokeDasharray={t === 0 ? undefined : '4 3'} strokeWidth={1} />
                                    <text x={ML - 8} y={y + 4} textAnchor="end" fill="#aebdd0" fontSize={11}>{number(t)}</text>
                                </g>;
                            })}
                            <text x={14} y={MT + PLOT_H / 2} transform={`rotate(-90 14 ${MT + PLOT_H / 2})`} textAnchor="middle" fill="#9fb0c6" fontSize={11}>Teams</text>

                            {[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(pct => {
                                const x = toX(pct);
                                return <g key={pct}>
                                    <line x1={x} x2={x} y1={MT + PLOT_H} y2={MT + PLOT_H + 4} stroke="#526178" strokeWidth={1} />
                                    <text x={x} y={MT + PLOT_H + 17} textAnchor="middle" fill="#aebdd0" fontSize={11}>{pct}%</text>
                                </g>;
                            })}
                            <text x={ML + plotW / 2} y={SVG_H - 6} textAnchor="middle" fill="#9fb0c6" fontSize={11}>95% interval lower bound</text>
                            <line x1={ML} x2={ML + plotW} y1={MT + PLOT_H} y2={MT + PLOT_H} stroke="#526178" strokeWidth={1} />

                            {bins.map(bin => {
                                const fill = bin.index >= NEUTRAL_BIN ? '#65c18c' : '#4d6685';
                                const x = ML + bin.index * barSlotW + barGap / 2;
                                const y = toY(bin.count);
                                const h = Math.max(0, MT + PLOT_H - y);
                                const isHovered = hoveredBin === bin.index;
                                return <g key={bin.index} onMouseEnter={() => setHoveredBin(bin.index)} style={{ cursor: 'default' }}>
                                    {isHovered && <rect x={ML + bin.index * barSlotW} y={MT} width={barSlotW} height={PLOT_H} fill="rgba(255,255,255,0.06)" />}
                                    {bin.count > 0 && <rect x={x} y={y} width={barW} height={h} rx={2} fill={fill} opacity={isHovered ? 1 : 0.92} />}
                                    <rect x={ML + bin.index * barSlotW} y={MT} width={barSlotW} height={PLOT_H} fill="transparent" />
                                </g>;
                            })}

                            <line x1={toX(neutralPercent)} x2={toX(neutralPercent)} y1={MT} y2={MT + PLOT_H} stroke="#9aa8ba" strokeDasharray="5 4" strokeWidth={1.5} pointerEvents="none" />
                            {averagePercent !== null && (
                                <line x1={toX(averagePercent)} x2={toX(averagePercent)} y1={MT} y2={MT + PLOT_H} stroke="#f2bf66" strokeWidth={2} pointerEvents="none" />
                            )}
                        </svg>
                        {activeBin && (
                            <div
                                style={{
                                    position: 'absolute',
                                    top: 8,
                                    left: activeBin.index > BIN_COUNT / 2 ? 12 : undefined,
                                    right: activeBin.index <= BIN_COUNT / 2 ? 12 : undefined,
                                    background: 'rgba(21, 32, 51, 0.95)',
                                    border: '1px solid #52647a',
                                    borderRadius: 6,
                                    padding: '6px 10px',
                                    fontSize: 12,
                                    color: '#eef5ff',
                                    pointerEvents: 'none',
                                    lineHeight: 1.45,
                                    zIndex: 5,
                                }}
                            >
                                <strong>{activeBin.min.toFixed(1)}–{activeBin.max.toFixed(1)}% lower bound</strong>
                                <div>{number(activeBin.count)} teams ({percent(activeBin.count / (distribution?.totalTeams ?? 1))})</div>
                                {activeBin.count > 0 && (
                                    <div>
                                        Observed win rate: {activeBin.observedMin === activeBin.observedMax
                                            ? `${activeBin.observedMin.toFixed(1)}%`
                                            : `${activeBin.observedMin.toFixed(1)}–${activeBin.observedMax.toFixed(1)}%`}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </figure>
                <dl className="sim-performance-summary" aria-label="Filtered team performance summary">
                    <div>
                        <dt title="Average win rate across matching teams.">Average win rate</dt>
                        <dd>{distribution?.averageWinRate == null ? 'Unavailable' : percent(distribution.averageWinRate)}</dd>
                    </div>
                    <div>
                        <dt title="Median 95% interval lower bound across matching teams.">Median</dt>
                        <dd>{percent(stats.median)}</dd>
                    </div>
                    <div>
                        <dt title="90th percentile 95% interval lower bound (top 10% threshold).">Top 10%</dt>
                        <dd>{percent(stats.topDecile)}</dd>
                    </div>
                    <div>
                        <dt title="Share of matching teams with a 95% lower bound of at least 33.3% (beating 1-in-3).">Beat 33.3%</dt>
                        <dd>{percent(aboveNeutralShare)}</dd>
                    </div>
                    <div>
                        <dt title="Share of matching teams with a 95% lower bound of at least 66.7% (2-in-3 wins).">Beat 66.7%</dt>
                        <dd>{percent(aboveDominantShare)}</dd>
                    </div>
                </dl>
            </>}
    </Panel>;
}
