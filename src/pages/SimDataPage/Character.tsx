import { useMemo, useState } from 'react';
import { BubblePlotPanel, type BubblePlotPoint } from '../MultiRacePage/components/WinDistributionCharts/BubblePlotPanel';
import { CharacterBreakdownPanel } from '../MultiRacePage/components/WinDistributionCharts/CharacterBreakdownPanel';
import type { PieSlice } from '../MultiRacePage/components/WinDistributionCharts/types';
import { DATA_ROOT, simDataApiUrl, useSimData } from './data';
import { rate, useStrategyColors, type FindTeams } from './components';
import StyleTrioSynergy from './StyleTrioSynergy';
import { UmaUsageRows } from './UmaUsageView';
import { allTeamUmaUsage, bubbleUsagePairs, umaBreakdownPlayerCounts, type UmaUsage } from './umaUsage';
import type { Contexts, Summary } from './types';
import '../MultiRacePage/components/WinDistributionCharts/CharacterAnalysis.css';

export default function Character({ data, usage, selectedKey, onPair, onTeams }: { data: Summary; usage?: UmaUsage; selectedKey: string | null; onPair: (key: string) => void; onTeams: FindTeams }) {
    const strategyColors = useStrategyColors();
    const breakdownUsage = useMemo(() => (usage ? allTeamUmaUsage(usage) : undefined), [usage]);
    const [minPop, setMinPop] = useState(.03);
    const breakdownRows = useMemo(() => [...data.pairs].sort((a, b) => b.pop - a.pop), [data.pairs]);
    const selected = useMemo(
        () => data.pairs.find(p => p.key === selectedKey) ?? breakdownRows[0],
        [data.pairs, selectedKey, breakdownRows],
    );
    const playerCounts = useMemo(() => umaBreakdownPlayerCounts(data.pairs, usage), [data.pairs, usage]);
    const contextFile = selected.key.replace(':', '-');
    const context = useSimData<Contexts>(
        simDataApiUrl(`/api/simdata/snapshots/${encodeURIComponent(data.snapshotId)}/characters/${contextFile}`),
        data.snapshotId,
        `${DATA_ROOT}/${data.snapshotId}/characters/${contextFile}.json`,
    );
    const bubblePoints = useMemo((): BubblePlotPoint[] => {
        return bubbleUsagePairs(data.pairs, usage)
            .map(p => ({
                key: `${p.chara}_${p.card}_${p.style}`,
                label: p.name,
                charaId: p.chara,
                cardId: p.card,
                strategyId: p.style,
                popPct: p.pop * 100,
                stylePopPct: p.stylePop * 100,
                winRate: rate(p, 'individual'),
                count: p.runnerExposures,
                players: p.owners,
                teamWinRate: rate(p, 'team'),
            }));
    }, [data, usage]);
    const rawWinsSlices = useMemo<PieSlice[]>(() => breakdownRows.map(pair => ({
        value: pair.individualWins,
        percentage: pair.winShare * 100,
        label: pair.name,
        fullLabel: pair.name,
        color: strategyColors[pair.style],
        charaId: `${pair.chara}_${pair.card}_${pair.style}`,
        strategyId: pair.style,
        cardId: pair.card,
    })), [breakdownRows, strategyColors]);
    const rawPopSlices = useMemo<PieSlice[]>(() => breakdownRows.map(pair => ({
        value: pair.runnerExposures,
        percentage: pair.pop * 100,
        label: pair.name,
        fullLabel: pair.name,
        color: strategyColors[pair.style],
        charaId: `${pair.chara}_${pair.card}_${pair.style}`,
        strategyId: pair.style,
        cardId: pair.card,
    })), [breakdownRows, strategyColors]);
    return <div className="sim-sections">
        <div className="sim-character-top">
            <CharacterBreakdownPanel
                title="Uma Breakdown"
                rawWinsSlices={rawWinsSlices}
                rawPopSlices={rawPopSlices}
                strategyColors={strategyColors}
                includeZeroWinEntries
                useBayesianWinRate={false}
                playerCountDescription="Unique players with at least one team using this uma in this style."
                populationLabel="Players"
                shareLabel="Players"
                playerCounts={playerCounts}
                umaUsagePreview={breakdownUsage && <UmaUsageRows usage={breakdownUsage} data={data} strategyColors={strategyColors} onTeams={onTeams} limit={6} />}
                umaUsageView={breakdownUsage && <UmaUsageRows usage={breakdownUsage} data={data} strategyColors={strategyColors} onTeams={onTeams} />}
                onSelectCharacter={key => {
                    const [, card, style] = key.split('_').map(Number);
                    const pair = data.pairs.find(candidate => candidate.card === card && candidate.style === style);
                    if (pair) onTeams([{ card: pair.card, chara: pair.chara, style: pair.style }, {}, {}]);
                }}
            />
            <BubblePlotPanel points={bubblePoints} strategyColors={strategyColors} minPopPct={(minPop * 100) as 0 | 1 | 3} onMinPopPctChange={value => setMinPop(value / 100)} populationLabel={usage?.allTeamCounts ? "all-team usage share" : usage ? "popularity in each player's strongest team" : "population share"} stylePopulationLabel="Style share"
                onSelectPoint={point => onTeams([{ card: point.cardId, chara: point.charaId, style: point.strategyId }, {}, {}])} />
        </div>
        <StyleTrioSynergy bestTeamPlayerCounts={Boolean(usage)} pairs={data.pairs} selected={selected} rows={usage ? context.data?.rows.map(row => ({ ...row, owners: usage.contexts?.[`${selected.key}/${row.key}`] ?? 0 })) : context.data?.rows}
            error={context.error} retry={context.retry} onPair={onPair} onTeams={onTeams} />
    </div>;
}
