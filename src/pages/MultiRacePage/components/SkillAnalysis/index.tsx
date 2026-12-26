import React, { useState, useMemo, useEffect, useRef } from "react";
import { SkillStats, SkillActivationPoint, SkillActivationBuckets, CharacterStats, StrategyStats, HorseEntry } from "../../types";
import { CharaHpSpurtStats } from "../HpSpurtAnalysis/types";
import AssetLoader from "../../../../data/AssetLoader";
import UMDatabaseWrapper from "../../../../data/UMDatabaseWrapper";
import PortraitSelect, { PortraitSelectOption } from "../PortraitSelect";
import type { GroupSkillDetailPayload } from "../../../../features/umalogs/model/skillCache";
import { STRATS, DoubleProcBreakdown, LocalDoubleProcSummary, matchesRepresentativeSkillGroup, isGuaranteedSkill } from "./skillUtils";
import WinBreakdownTable from "./WinBreakdownTable";
import SerializedWinBreakdownTable, { buildBucketRangeWinBreakdownRows, filterWinBreakdownRows } from "./SerializedWinBreakdownTable";
import DoubleProcTable, { computeDoubleProcSummary, estimateDoubleOpportunityRate } from "./DoubleProcTable";
import { STRATEGY_COLORS, STRATEGY_NAMES } from "../WinDistributionCharts/constants";
import { meetsSkillBuildShare, skillBuildShareLabel, type BuildShareThreshold } from "./skillBuildShare";
import PaginationControls from "../../../../components/PaginationControls";

const SKILLS_PER_PAGE = 50;

interface SkillAnalysisProps {
    skillStats: Map<number, SkillStats>;
    skillActivations: Map<number, SkillActivationPoint[]>;
    avgRaceDistance: number;
    characterStats: CharacterStats[];
    strategyStats: StrategyStats[];
    allHorses?: HorseEntry[];
    ownCharas?: CharaHpSpurtStats[];
    precomputedBuckets?: Map<number, SkillActivationBuckets>;
    lazySkillDetails?: Map<number, GroupSkillDetailPayload>;
    onLoadLazySkillDetail?: (skillId: number) => void;
    lazySkillDetailLoadingIds?: Set<number>;
    showStrategyProcRates?: boolean;
    enableActivationSortCycle?: boolean;
    bestTeamPlayerCounts?: boolean;
    simulationCountLabel?: 'Players' | 'Umas';
    simulationPlayerCounts?: Map<number, { all: number; byStrategy: Record<string, number> }>;
    simulationBuildPopulation?: Record<string, number>;
}

type SortKey = "skillName" | "timesActivated" | "learnedByHorses" | "uniqueRaces" | "winRate" | "avgFinishPosition" | "meanDistance" | "medianDistance";
type SortDir = "asc" | "desc";
type ActivationSortMode = "raw" | "rate" | "both";
type SkillBucketRange = { start: number; end: number };

const MIN_ACTIVATIONS_FOR_RATE_SORT = 100;

function activationRate(skill: SkillStats): number {
    const opportunities = skill.activationOpportunities ?? skill.learnedByHorses;
    return opportunities > 0 ? skill.uniqueHorses / opportunities : 0;
}

const SkillAnalysis: React.FC<SkillAnalysisProps> = ({
    skillStats,
    skillActivations,
    avgRaceDistance,
    strategyStats,
    allHorses = [],
    ownCharas,
    precomputedBuckets,
    lazySkillDetails,
    onLoadLazySkillDetail,
    lazySkillDetailLoadingIds,
    showStrategyProcRates = false,
    enableActivationSortCycle = false,
    simulationPlayerCounts,
    simulationBuildPopulation,
    bestTeamPlayerCounts = false,
    simulationCountLabel = 'Players',
}) => {
    const [searchQuery, setSearchQuery] = useState("");
    const [minBuildShare, setMinBuildShare] = useState<BuildShareThreshold>(1);
    const hasBuildShareFilter = Boolean(simulationBuildPopulation && simulationPlayerCounts?.size);
    const isStyleFeatured = (skillId: number, strategy: string) => !hasBuildShareFilter || meetsSkillBuildShare(
        simulationPlayerCounts?.get(skillId)?.byStrategy[strategy] ?? 0,
        simulationBuildPopulation?.[strategy] ?? 0, minBuildShare,
    );
    const [selectedStrategy, setSelectedStrategy] = useState<string>("all");
    const [selectedCharaFilter, setSelectedCharaFilter] = useState<string>("all");
    const [selectedOwnCharaFilter, setSelectedOwnCharaFilter] = useState<string>("all");
    const [minDist, setMinDist] = useState<string>("");
    const [maxDist, setMaxDist] = useState<string>("");
    const [bucketRanges, setBucketRanges] = useState<Record<number, SkillBucketRange>>({});
    const bucketDragRef = useRef<{ skillId: number; anchor: number; pointerId: number } | null>(null);

    const allCharaDropdownOptions = useMemo((): PortraitSelectOption[] => {
        const cardsByChara = new Map<number, { name: string; cardIds: Set<number> }>();
        allHorses.forEach(h => {
            if (!cardsByChara.has(h.charaId)) cardsByChara.set(h.charaId, { name: h.charaName, cardIds: new Set() });
            cardsByChara.get(h.charaId)!.cardIds.add(h.cardId);
        });
        const sorted = Array.from(cardsByChara.entries()).sort(([, a], [, b]) => a.name.localeCompare(b.name));
        const options: PortraitSelectOption[] = [];
        sorted.forEach(([charaId, { name, cardIds }]) => {
            const cardIdArr = Array.from(cardIds);
            if (cardIdArr.length === 1) {
                options.push({ value: `chara:${charaId}`, label: name, portrait: AssetLoader.getCharaThumb(cardIdArr[0]) ?? undefined });
            } else {
                options.push({ value: `chara:${charaId}`, label: `${name} (All)` });
                cardIdArr.forEach(cardId => {
                    const cardName = UMDatabaseWrapper.cards[cardId]?.name ?? name;
                    options.push({ value: `card:${charaId}:${cardId}`, label: cardName, portrait: AssetLoader.getCharaThumb(cardId) ?? undefined, indent: true });
                });
            }
        });
        return options;
    }, [allHorses]);

    const ownCharaDropdownOptions = useMemo((): PortraitSelectOption[] => {
        if (!ownCharas || ownCharas.length === 0) return [];
        const grouped = new Map<number, CharaHpSpurtStats[]>();
        ownCharas.forEach(c => {
            if (!grouped.has(c.charaId)) grouped.set(c.charaId, []);
            grouped.get(c.charaId)!.push(c);
        });
        const options: PortraitSelectOption[] = [
            { label: "Own umas", value: "own" },
        ];
        grouped.forEach((versions, charaId) => {
            if (versions.length === 1) {
                options.push({ label: versions[0].charaName, value: `unique:${versions[0].uniqueId}`, portrait: AssetLoader.getCharaThumb(versions[0].cardId) ?? undefined });
            } else {
                options.push({ label: `${versions[0].charaName} (All)`, value: `chara:${charaId}` });
                versions.forEach(v => {
                    options.push({ label: `${v.charaName} (${v.trainedChara.rankScore})`, value: `unique:${v.uniqueId}`, portrait: AssetLoader.getCharaThumb(v.cardId) ?? undefined, indent: true });
                });
            }
        });
        return options;
    }, [ownCharas]);

    const ownCharaHorseKeys = useMemo(() => {
        if (selectedOwnCharaFilter === "all" || !ownCharas) return null;
        let relevantStats: CharaHpSpurtStats[] = [];
        if (selectedOwnCharaFilter === "own") {
            relevantStats = ownCharas;
        } else if (selectedOwnCharaFilter.startsWith("unique:")) {
            const uid = selectedOwnCharaFilter.slice(7);
            const stat = ownCharas.find(c => c.uniqueId === uid);
            if (stat) relevantStats = [stat];
        } else if (selectedOwnCharaFilter.startsWith("chara:")) {
            const cid = Number(selectedOwnCharaFilter.slice(6));
            relevantStats = ownCharas.filter(c => c.charaId === cid);
        }
        const keys = new Set<string>();
        relevantStats.forEach(stat => {
            stat.sourceRuns.forEach(({ race, horseFrameOrder }) => {
                keys.add(`${race.id}_${horseFrameOrder}`);
            });
        });
        return keys;
    }, [ownCharas, selectedOwnCharaFilter]);
    const [expandedSkillId, setExpandedSkillId] = useState<number | null>(null);
    const [sortKey, setSortKey] = useState<SortKey>("timesActivated");
    const [sortDir, setSortDir] = useState<SortDir>("desc");
    const [activationSortMode, setActivationSortMode] = useState<ActivationSortMode>("raw");
    const supportsLocalHorseFilters = !precomputedBuckets && !onLoadLazySkillDetail;
    const hasLazyBucketMode = !precomputedBuckets && !!onLoadLazySkillDetail;

    const handleSort = (key: SortKey) => {
        if (key === "timesActivated" && enableActivationSortCycle) {
            setSortKey(key);
            setSortDir("desc");
            setActivationSortMode(prev => sortKey !== key ? "raw" : prev === "raw" ? "rate" : prev === "rate" ? "both" : "raw");
            return;
        }
        if (sortKey === key) {
            setSortDir(prev => prev === "asc" ? "desc" : "asc");
        } else {
            setSortKey(key);
            setSortDir("desc");
        }
    };

    const renderSortIndicator = (key: SortKey) => {
        if (sortKey !== key) return <span className="sort-indicator">↕</span>;
        if (key === "timesActivated" && enableActivationSortCycle) {
            const label = activationSortMode === "raw" ? "#" : activationSortMode === "rate" ? "%" : "# + %";
            return <span className="sort-indicator active">↓ {label}</span>;
        }
        return <span className="sort-indicator active">{sortDir === "asc" ? "↑" : "↓"}</span>;
    };

    const skillsArray = useMemo(() => {
        return Array.from(skillStats.values());
    }, [skillStats]);

    // Filter horses based on selection
    const filteredHorses = useMemo(() => {
        return allHorses.filter(h => {
            const matchesStrategy = selectedStrategy === "all" || h.strategy === Number(selectedStrategy);
            let matchesChara = true;
            if (selectedCharaFilter.startsWith("chara:")) {
                matchesChara = h.charaId === Number(selectedCharaFilter.slice(6));
            } else if (selectedCharaFilter.startsWith("card:")) {
                const parts = selectedCharaFilter.split(":");
                matchesChara = h.charaId === Number(parts[1]) && h.cardId === Number(parts[2]);
            }
            const matchesOwnChara = ownCharaHorseKeys === null
                || ownCharaHorseKeys.has(`${h.raceId}_${h.frameOrder}`);
            return matchesStrategy && matchesChara && matchesOwnChara;
        });
    }, [allHorses, selectedStrategy, selectedCharaFilter, ownCharaHorseKeys]);

    // Recalculate skill stats based on filtered horses
    const activeSkillStats = useMemo(() => {
        // Precomputed mode
        if (precomputedBuckets) {
            if (selectedStrategy === "all") return Array.from(skillStats.values());

            const stratKey = String(selectedStrategy);
            const result: SkillStats[] = [];

            for (const skill of skillStats.values()) {
                const b = precomputedBuckets.get(skill.skillId);
                if (!b) continue;
                const stratBuckets = b.byStrategy[stratKey] ?? [];
                if (!stratBuckets.some(c => c > 0)) continue;

                const timesActivated = stratBuckets.reduce((s, c) => s + c, 0);
                const learnedByHorses = skill.learnedByHorsesByStrategy?.[stratKey]
                    ?? filteredHorses.filter(h => {
                        for (const sid of h.learnedSkillIds)
                            if (matchesRepresentativeSkillGroup(sid, skill.skillId)) return true;
                        return false;
                    }).length;

                const horsesWhoActivated = filteredHorses.filter(h => {
                    for (const sid of h.activatedSkillIds)
                        if (matchesRepresentativeSkillGroup(sid, skill.skillId)) return true;
                    return false;
                });
                const uniqueHorses = skill.uniqueHorsesByStrategy?.[stratKey] ?? horsesWhoActivated.length;
                const winsWithSkill = horsesWhoActivated.filter(h => h.finishOrder === 1).length;
                const winRate = uniqueHorses > 0 ? (winsWithSkill / uniqueHorses) * 100 : 0;
                const meanDistance = skill.meanDistanceByStrategy?.[stratKey] ?? skill.meanDistance;
                const medianDistance = skill.medianDistanceByStrategy?.[stratKey] ?? skill.medianDistance;
                const forcedActivationHorses = skill.forcedActivationHorsesByStrategy?.[stratKey] ?? 0;
                const activationOpportunities = skill.activationOpportunitiesByStrategy?.[stratKey]
                    ?? Math.max(0, learnedByHorses - forcedActivationHorses);

                result.push({
                    ...skill,
                    timesActivated,
                    learnedByHorses,
                    uniqueHorses,
                    activationOpportunities,
                    forcedActivationHorses,
                    winRate,
                    meanDistance,
                    medianDistance,
                });
            }

            return result;
        }

        if (hasLazyBucketMode) {
            if (selectedStrategy === "all") {
                return Array.from(skillStats.values());
            }
            const stratKey = String(selectedStrategy);
            return Array.from(skillStats.values())
                .filter((skill) => (simulationBuildPopulation
                    ? skill.learnedByHorsesByStrategy?.[stratKey] ?? 0
                    : skill.timesActivatedByStrategy?.[stratKey] ?? 0) > 0)
                .map((skill) => ({
                    ...skill,
                    timesActivated: skill.timesActivatedByStrategy?.[stratKey] ?? skill.timesActivated,
                    learnedByHorses: skill.learnedByHorsesByStrategy?.[stratKey] ?? skill.learnedByHorses,
                    activationOpportunities: skill.activationOpportunitiesByStrategy?.[stratKey]
                        ?? skill.learnedByHorsesByStrategy?.[stratKey]
                        ?? skill.activationOpportunities
                        ?? skill.learnedByHorses,
                    forcedActivationHorses: skill.forcedActivationHorsesByStrategy?.[stratKey] ?? 0,
                    // Backward-compatible fallback: older cached payloads may not include uniqueHorsesByStrategy yet.
                    uniqueHorses: skill.uniqueHorsesByStrategy?.[stratKey] ?? skill.timesActivatedByStrategy?.[stratKey] ?? skill.uniqueHorses,
                    meanDistance: skill.meanDistanceByStrategy?.[stratKey] ?? skill.meanDistance,
                    medianDistance: skill.medianDistanceByStrategy?.[stratKey] ?? skill.medianDistance,
                }));
        }

        // If no filters active, use original stats (optimization)
        if (selectedStrategy === "all" && selectedCharaFilter === "all" && ownCharaHorseKeys === null && minDist === "" && maxDist === "") {
            return Array.from(skillStats.values());
        }

        const minD = minDist === "" ? -1 : Number(minDist);
        const maxD = maxDist === "" ? Number.MAX_SAFE_INTEGER : Number(maxDist);

        const validHorseKeys = new Set(filteredHorses.map(h => `${h.raceId}_${h.frameOrder}`));
        const filteredStats: SkillStats[] = [];

        skillStats.forEach((baseStat) => {
            // Filter activations
            const baseActivations = skillActivations.get(baseStat.skillId) || [];
            const filteredActivations = baseActivations.filter(p =>
                validHorseKeys.has(`${p.raceId}_${p.horseFrameOrder}`) &&
                (minD === -1 || p.distance >= minD) &&
                (maxD === Number.MAX_SAFE_INTEGER || p.distance <= maxD)
            );

            // A horse learned this representative skill group if it has any matching rank/inherit variant.
            const horsesWhoLearned = filteredHorses.filter(h => {
                for (const learnedId of h.learnedSkillIds) {
                    if (matchesRepresentativeSkillGroup(learnedId, baseStat.skillId)) return true;
                }
                return false;
            });
            const learnedByHorses = horsesWhoLearned.length;
            const forcedActivationHorses = horsesWhoLearned.filter(h => {
                const naturallyActivated = Array.from(h.activatedSkillIds)
                    .some(id => matchesRepresentativeSkillGroup(id, baseStat.skillId));
                const forceActivated = Array.from(h.forcedActivatedSkillIds ?? [])
                    .some(id => matchesRepresentativeSkillGroup(id, baseStat.skillId));
                return forceActivated && !naturallyActivated;
            }).length;
            const activationOpportunities = Math.max(0, learnedByHorses - forcedActivationHorses);

            if (filteredActivations.length === 0) return;

            // Recalculate derived stats
            const uniqueRaces = new Set(filteredActivations.map(p => p.raceId)).size;
            const uniqueHorses = new Set(filteredActivations.map(p => `${p.raceId}_${p.horseFrameOrder}`)).size;



            const horsesWhoActivated = filteredHorses.filter(h => {
                for (const actId of h.activatedSkillIds) {
                    if (matchesRepresentativeSkillGroup(actId, baseStat.skillId)) return true;
                }
                return false;
            });

            const winsWithSkill = horsesWhoActivated.filter(h => h.finishOrder === 1).length;
            const winRate = horsesWhoActivated.length > 0 ? (winsWithSkill / horsesWhoActivated.length) * 100 : 0;

            const uniqueParticipations = new Map<string, SkillActivationPoint>();
            filteredActivations.forEach(p => {
                const key = `${p.raceId}_${p.horseFrameOrder}`;
                if (!uniqueParticipations.has(key)) uniqueParticipations.set(key, p);
            });

            let normalizedActivations = Array.from(uniqueParticipations.values()).reduce((sum, p) => {
                return sum + (1 / p.activationChance);
            }, 0);

            if (isGuaranteedSkill(baseStat.skillId)) normalizedActivations = uniqueParticipations.size;

            const avgFinishPosition = horsesWhoActivated.length > 0
                ? horsesWhoActivated.reduce((sum, h) => sum + h.finishOrder, 0) / horsesWhoActivated.length
                : 0;

            const distances = filteredActivations.map(p => p.distance).sort((a, b) => a - b);
            let meanDistance = 0;
            let medianDistance = 0;

            if (distances.length > 0) {
                meanDistance = distances.reduce((a, b) => a + b, 0) / distances.length;
                const mid = Math.floor(distances.length / 2);
                medianDistance = distances.length % 2 !== 0
                    ? distances[mid]
                    : (distances[mid - 1] + distances[mid]) / 2;
            }

            filteredStats.push({
                ...baseStat,
                timesActivated: filteredActivations.length,
                normalizedActivations,
                uniqueRaces,
                uniqueHorses,
                learnedByHorses,
                activationOpportunities,
                forcedActivationHorses,
                winRate,
                avgFinishPosition,
                activationDistances: distances,
                meanDistance,
                medianDistance,
            });
        });

        return filteredStats;
    }, [skillStats, precomputedBuckets, hasLazyBucketMode, skillActivations, filteredHorses, selectedStrategy, selectedCharaFilter, ownCharaHorseKeys, minDist, maxDist, simulationBuildPopulation]);

    const filteredSkills = useMemo(() => {
        const query = searchQuery.toLowerCase().trim();
        return activeSkillStats.filter(skill => {
            const matchesSearch = !query ||
                (skill.skillNames?.some(n => n.toLowerCase().includes(query)) || skill.skillName.toLowerCase().includes(query)) ||
                skill.skillId.toString().includes(query);
            return matchesSearch && (selectedStrategy === "all"
                ? STRATS.some(strategy => isStyleFeatured(skill.skillId, String(strategy)))
                : isStyleFeatured(skill.skillId, selectedStrategy));
        });
    }, [activeSkillStats, searchQuery, selectedStrategy, minBuildShare, simulationPlayerCounts, simulationBuildPopulation]);

    const sortedSkills = useMemo(() => {
        return [...filteredSkills].sort((a, b) => {
            let cmp = 0;
            switch (sortKey) {
                case "skillName":
                    cmp = a.skillName.localeCompare(b.skillName);
                    break;
                case "timesActivated":
                    if (enableActivationSortCycle && activationSortMode !== "raw") {
                        const aEligible = a.timesActivated >= MIN_ACTIVATIONS_FOR_RATE_SORT;
                        const bEligible = b.timesActivated >= MIN_ACTIVATIONS_FOR_RATE_SORT;
                        if (aEligible !== bEligible) return aEligible ? -1 : 1;

                        if (activationSortMode === "rate") {
                            cmp = activationRate(a) - activationRate(b);
                            if (cmp === 0) cmp = a.timesActivated - b.timesActivated;
                        } else {
                            cmp = a.timesActivated - b.timesActivated;
                            if (cmp === 0) cmp = activationRate(a) - activationRate(b);
                        }
                    } else {
                        cmp = a.timesActivated - b.timesActivated;
                    }
                    break;
                case "uniqueRaces":
                    cmp = a.uniqueRaces - b.uniqueRaces;
                    break;
                case "learnedByHorses":
                    cmp = simulationPlayerCounts
                        ? playerCount(a.skillId) - playerCount(b.skillId)
                        : a.learnedByHorses - b.learnedByHorses;
                    break;
                case "winRate":
                    cmp = a.winRate - b.winRate;
                    break;
                case "avgFinishPosition":
                    cmp = a.avgFinishPosition - b.avgFinishPosition;
                    break;
                case "meanDistance":
                    cmp = a.meanDistance - b.meanDistance;
                    break;
                case "medianDistance":
                    cmp = a.medianDistance - b.medianDistance;
                    break;
            }
            return sortDir === "asc" ? cmp : -cmp;
        });
    }, [filteredSkills, sortKey, sortDir, activationSortMode, enableActivationSortCycle, simulationPlayerCounts, selectedStrategy]);

    const [page, setPage] = useState(1);
    useEffect(() => { setPage(1); }, [searchQuery, selectedStrategy, selectedCharaFilter, minDist, maxDist, minBuildShare, sortKey, sortDir, activationSortMode]);
    const pagedSkills = useMemo(
        () => sortedSkills.slice((page - 1) * SKILLS_PER_PAGE, page * SKILLS_PER_PAGE),
        [sortedSkills, page],
    );



    const toggleSkill = (skillId: number) => {
        setExpandedSkillId(prev => {
            const next = prev === skillId ? null : skillId;
            if (next !== null && hasLazyBucketMode && !lazySkillDetails?.has(skillId)) {
                onLoadLazySkillDetail?.(skillId);
            }
            return next;
        });
    };

    useEffect(() => {
        if (expandedSkillId !== null && hasLazyBucketMode && !lazySkillDetails?.has(expandedSkillId)) {
            onLoadLazySkillDetail?.(expandedSkillId);
        }
    }, [expandedSkillId, hasLazyBucketMode, lazySkillDetails, onLoadLazySkillDetail]);

    const clearBucketRange = (skillId: number) => {
        setBucketRanges((current) => {
            const next = { ...current };
            delete next[skillId];
            return next;
        });
    };
    function playerCount(skillId: number) {
        const counts = simulationPlayerCounts?.get(skillId);
        return selectedStrategy === "all" ? counts?.all ?? 0 : counts?.byStrategy[selectedStrategy] ?? 0;
    }

    const bucketIndexFromPointer = (event: React.PointerEvent<HTMLDivElement>, bucketCount: number) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        const ratio = bounds.width > 0 ? (event.clientX - bounds.left) / bounds.width : 0;
        return Math.max(0, Math.min(bucketCount - 1, Math.floor(ratio * bucketCount)));
    };

    const beginBucketDrag = (skillId: number, bucketCount: number, event: React.PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        event.preventDefault();
        const anchor = bucketIndexFromPointer(event, bucketCount);
        bucketDragRef.current = { skillId, anchor, pointerId: event.pointerId };
        event.currentTarget.setPointerCapture(event.pointerId);
        setBucketRanges((current) => ({ ...current, [skillId]: { start: anchor, end: anchor } }));
    };

    const updateBucketDrag = (skillId: number, bucketCount: number, event: React.PointerEvent<HTMLDivElement>) => {
        const drag = bucketDragRef.current;
        if (!drag || drag.skillId !== skillId || drag.pointerId !== event.pointerId) return;
        const currentBucket = bucketIndexFromPointer(event, bucketCount);
        setBucketRanges((current) => ({
            ...current,
            [skillId]: {
                start: Math.min(drag.anchor, currentBucket),
                end: Math.max(drag.anchor, currentBucket),
            },
        }));
    };

    const endBucketDrag = (event: React.PointerEvent<HTMLDivElement>) => {
        if (bucketDragRef.current?.pointerId !== event.pointerId) return;
        bucketDragRef.current = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }
    };

    const renderHeatmap = (skill: SkillStats) => {
        // Precomputed path
        if (precomputedBuckets) {
            const b = precomputedBuckets.get(skill.skillId);
            if (!b) return null;
            const buckets = selectedStrategy === "all"
                ? b.all
                : (b.byStrategy[String(selectedStrategy)] ?? b.all);
            const doubleProcBreakdown: DoubleProcBreakdown = selectedStrategy === "all"
                ? {
                    overall: b.doubleProc,
                    byStrategy: b.doubleProcByStrategy,
                }
                : {
                    byStrategy: {
                        [String(selectedStrategy)]: b.doubleProcByStrategy?.[String(selectedStrategy)] ?? null,
                    },
                };
            const totalActivations = buckets.reduce((s, c) => s + c, 0);
            if (totalActivations === 0) return null;
            const maxCount = Math.max(...buckets, 1);
            const getBarColor = (count: number) => {
                if (count === 0) return "transparent";
                const intensity = count / maxCount;
                return `hsla(240, 80%, ${60 + intensity * 20}%, ${0.15 + intensity * 0.85})`;
            };
            return (
                <tr key={`heatmap-${skill.skillId}`} className="heatmap-row">
                    <td colSpan={6} className="p-0">
                        <div className="inline-heatmap-container">
                            <div className="heatmap-track">
                                {buckets.map((count, i) => {
                                    const pct = (count / totalActivations) * 100;
                                    const distStart = ((i / buckets.length) * avgRaceDistance).toFixed(0);
                                    const distEnd = (((i + 1) / buckets.length) * avgRaceDistance).toFixed(0);
                                    return (
                                        <div key={i} style={{ flex: 1, height: "100%", background: getBarColor(count), transition: "background 0.2s ease", cursor: count > 0 ? "help" : "default" }}
                                            title={count > 0 ? `${distStart}-${distEnd}m: ${count} activation${count > 1 ? 's' : ''} (${pct.toFixed(1)}%)` : undefined} />
                                    );
                                })}
                                <div className="heatmap-phase-marker heatmap-phase-marker--mid" />
                                <div className="heatmap-phase-marker heatmap-phase-marker--late" />
                                <div className="heatmap-phase-marker heatmap-phase-marker--spurt" />
                            </div>
                            <div className="inline-heatmap-legend">
                                <span className="heatmap-label--start">0m</span>
                                <span className="heatmap-label--mid">Middle</span>
                                <span className="heatmap-label--late">Late</span>
                                <span className="heatmap-label--spurt">Spurt</span>
                                <span className="heatmap-label--end">{Math.round(avgRaceDistance)}m</span>
                            </div>
                            <DoubleProcTable breakdown={doubleProcBreakdown} />
                            <WinBreakdownTable skill={skill} horses={filteredHorses} />
                        </div>
                    </td>
                </tr>
            );
        }

        if (hasLazyBucketMode) {
            const detailData = lazySkillDetails?.get(skill.skillId);
            const isLoading = lazySkillDetailLoadingIds?.has(skill.skillId) ?? false;
            if (!detailData) {
                return (
                    <tr key={`heatmap-${skill.skillId}`} className="heatmap-row">
                        <td colSpan={6} className="skill-no-data-cell">
                            {isLoading ? "Loading skill heatmap..." : "Click again to load skill heatmap."}
                        </td>
                    </tr>
                );
            }

            const bucketData = detailData.buckets;
            const buckets = selectedStrategy === "all"
                ? bucketData.all
                : (bucketData.byStrategy[String(selectedStrategy)] ?? bucketData.all);
            const doubleProcBreakdown: DoubleProcBreakdown = selectedStrategy === "all"
                ? {
                    overall: bucketData.doubleProc,
                    byStrategy: bucketData.doubleProcByStrategy,
                }
                : {
                    byStrategy: {
                        [String(selectedStrategy)]: bucketData.doubleProcByStrategy?.[String(selectedStrategy)] ?? null,
                    },
                };
            const totalActivations = buckets.reduce((s, c) => s + c, 0);
            const selectedBucketRange = bucketRanges[skill.skillId];
            const canSelectRange = selectedStrategy === "all" || !!(detailData.rangeBuckets ?? bucketData).winByStrategy?.[String(selectedStrategy)];
            const rangeStart = selectedBucketRange
                ? Math.max(0, Math.min(selectedBucketRange.start, buckets.length - 1))
                : undefined;
            const rangeEnd = selectedBucketRange && rangeStart !== undefined
                ? Math.max(rangeStart, Math.min(selectedBucketRange.end, buckets.length - 1))
                : undefined;
            const allowedWinStyles = hasBuildShareFilter
                ? STRATS.filter(strategy => isStyleFeatured(skill.skillId, String(strategy))).map(String)
                : undefined;
            const visibleWinBreakdown = filterWinBreakdownRows(detailData.winBreakdown, selectedStrategy, allowedWinStyles);
            const filteredWinBreakdown = rangeStart !== undefined && rangeEnd !== undefined
                ? filterWinBreakdownRows(buildBucketRangeWinBreakdownRows(visibleWinBreakdown,
                    detailData.rangeBuckets ?? bucketData, rangeStart, rangeEnd), selectedStrategy, allowedWinStyles, true)
                : visibleWinBreakdown;
            const rangeLabel = rangeStart !== undefined && rangeEnd !== undefined
                ? `${Math.round((rangeStart / buckets.length) * avgRaceDistance)}–${Math.round(((rangeEnd + 1) / buckets.length) * avgRaceDistance)}m${detailData.rangeObservationLabel ? ` - ${detailData.rangeObservationLabel}` : ''}`
                : undefined;
            if (totalActivations === 0) {
                return (
                    <tr key={`heatmap-${skill.skillId}`} className="heatmap-row">
                        <td colSpan={6} className="skill-no-data-cell">
                            No activation data for the current filter.
                        </td>
                    </tr>
                );
            }
            const maxCount = Math.max(...buckets, 1);
            const getBarColor = (count: number) => {
                if (count === 0) return "transparent";
                const intensity = count / maxCount;
                return `hsla(240, 80%, ${60 + intensity * 20}%, ${0.15 + intensity * 0.85})`;
            };
            return (
                <tr key={`heatmap-${skill.skillId}`} className="heatmap-row">
                    <td colSpan={6} className="p-0">
                        <div className="inline-heatmap-container">
                            <DoubleProcTable breakdown={doubleProcBreakdown} />
                            <SerializedWinBreakdownTable
                                rows={filteredWinBreakdown}
                                rangeLabel={rangeLabel}
                                onClearRange={rangeLabel ? () => clearBucketRange(skill.skillId) : undefined}
                            />
                            <section className="swb-container" aria-label="Activation timing">
                            <h5 className="swb-header">Activation timing</h5>
                            <div
                                className={selectedBucketRange ? "heatmap-track heatmap-track--has-selection" : "heatmap-track"}
                                onPointerDown={canSelectRange ? (event) => beginBucketDrag(skill.skillId, buckets.length, event) : undefined}
                                onPointerMove={canSelectRange ? (event) => updateBucketDrag(skill.skillId, buckets.length, event) : undefined}
                                onPointerUp={canSelectRange ? endBucketDrag : undefined}
                                onPointerCancel={canSelectRange ? endBucketDrag : undefined}
                                onDoubleClick={canSelectRange ? () => clearBucketRange(skill.skillId) : undefined}
                                title={canSelectRange ? "Click and drag to filter win rates by activation distance. Double-click to clear." : undefined}
                            >
                                {buckets.map((count, i) => {
                                    const pct = (count / totalActivations) * 100;
                                    const distStart = ((i / buckets.length) * avgRaceDistance).toFixed(0);
                                    const distEnd = (((i + 1) / buckets.length) * avgRaceDistance).toFixed(0);
                                    return (
                                        <div
                                            key={i}
                                            className="heatmap-bucket"
                                            style={{ flex: 1, height: "100%", background: getBarColor(count), transition: "background 0.2s ease" }}
                                            title={`${distStart}-${distEnd}m: ${count} activation${count === 1 ? '' : 's'}${count > 0 ? ` (${pct.toFixed(1)}%)` : ''}`}
                                        />
                                    );
                                })}
                                {rangeStart !== undefined && rangeEnd !== undefined && (
                                    <div
                                        className="heatmap-range-selection"
                                        style={{
                                            left: `${(rangeStart / buckets.length) * 100}%`,
                                            width: `${((rangeEnd - rangeStart + 1) / buckets.length) * 100}%`,
                                        }}
                                    />
                                )}
                                <div className="heatmap-phase-marker heatmap-phase-marker--mid" />
                                <div className="heatmap-phase-marker heatmap-phase-marker--late" />
                                <div className="heatmap-phase-marker heatmap-phase-marker--spurt" />
                            </div>
                            <div className="inline-heatmap-legend">
                                <span className="heatmap-label--start">0m</span>
                                <span className="heatmap-label--mid">Middle</span>
                                <span className="heatmap-label--late">Late</span>
                                <span className="heatmap-label--spurt">Spurt</span>
                                <span className="heatmap-label--end">{Math.round(avgRaceDistance)}m</span>
                            </div>
                            </section>
                        </div>
                    </td>
                </tr>
            );
        }

        const baseActivations = skillActivations.get(skill.skillId) || [];

        const minD = minDist === "" ? -1 : Number(minDist);
        const maxD = maxDist === "" ? Number.MAX_SAFE_INTEGER : Number(maxDist);

        let activations = baseActivations;
        // Always filter if we have any active filters
        if (selectedStrategy !== "all" || selectedCharaFilter !== "all" || ownCharaHorseKeys !== null || minDist !== "" || maxDist !== "") {
            const validHorseKeys = new Set(filteredHorses.map(h => `${h.raceId}_${h.frameOrder}`));
            activations = baseActivations.filter(p =>
                validHorseKeys.has(`${p.raceId}_${p.horseFrameOrder}`) &&
                (minD === -1 || p.distance >= minD) &&
                (maxD === Number.MAX_SAFE_INTEGER || p.distance <= maxD)
            );
        }

        const doubleProcSummary = computeDoubleProcSummary(activations);
        const doubleProcBreakdown: DoubleProcBreakdown = {};
        if (doubleProcSummary) {
            doubleProcBreakdown.overall = doubleProcSummary;
            const procCountsByHorse = new Map<string, number>();
            activations.forEach((activation) => {
                const key = `${activation.raceId}_${activation.horseFrameOrder}`;
                procCountsByHorse.set(key, (procCountsByHorse.get(key) ?? 0) + 1);
            });
            const learnedHorsesForSkill = filteredHorses.filter((horse) => {
                for (const learnedId of horse.learnedSkillIds) {
                    if (matchesRepresentativeSkillGroup(learnedId, skill.skillId)) return true;
                }
                return false;
            });
            doubleProcSummary.estimatedDoubleOpportunityRate = estimateDoubleOpportunityRate(
                learnedHorsesForSkill.map((horse) => ({
                    activationChance: horse.activationChance,
                    observedCount: procCountsByHorse.get(`${horse.raceId}_${horse.frameOrder}`) ?? 0,
                }))
            );

            const byStrategy: Record<string, LocalDoubleProcSummary | null> = {};
            STRATS.forEach((strategy) => {
                const strategyLearnedHorses = learnedHorsesForSkill.filter((horse) => horse.strategy === strategy);
                const strategyActivations = activations.filter((activation) => {
                    const horse = filteredHorses.find((h) => h.raceId === activation.raceId && h.frameOrder === activation.horseFrameOrder);
                    return horse?.strategy === strategy;
                });
                const strategySummary = computeDoubleProcSummary(strategyActivations);
                if (!strategySummary) return;
                const strategyProcCounts = new Map<string, number>();
                strategyActivations.forEach((activation) => {
                    const key = `${activation.raceId}_${activation.horseFrameOrder}`;
                    strategyProcCounts.set(key, (strategyProcCounts.get(key) ?? 0) + 1);
                });
                strategySummary.estimatedDoubleOpportunityRate = estimateDoubleOpportunityRate(
                    strategyLearnedHorses.map((horse) => ({
                        activationChance: horse.activationChance,
                        observedCount: strategyProcCounts.get(`${horse.raceId}_${horse.frameOrder}`) ?? 0,
                    }))
                );
                byStrategy[String(strategy)] = strategySummary;
            });
            doubleProcBreakdown.byStrategy = byStrategy;
        }

        // Create density buckets (50 buckets across the track)
        const numBuckets = 50;
        const buckets = new Array(numBuckets).fill(0);

        activations.forEach(act => {
            const bucketIndex = Math.min(
                Math.floor((act.distance / avgRaceDistance) * numBuckets),
                numBuckets - 1
            );
            if (bucketIndex >= 0) {
                buckets[bucketIndex]++;
            }
        });

        const maxCount = Math.max(...buckets, 1);

        // Generate color based on density (0 = transparent, max = bright purple)
        const getBarColor = (count: number) => {
            if (count === 0) return "transparent";
            const intensity = count / maxCount;
            // Use a non-linear scale for better visibility of low-density areas
            const alpha = 0.15 + (intensity * 0.85);
            const lightness = 60 + (intensity * 20); // Brighter for higher density
            return `hsla(240, 80%, ${lightness}%, ${alpha})`;
        };

        return (
            <tr key={`heatmap-${skill.skillId}`} className="heatmap-row">
                <td colSpan={6} className="p-0">
                    <div className="inline-heatmap-container">
                        <div className="heatmap-track">
                            {buckets.map((count, i) => {
                                const pct = activations.length > 0 ? (count / activations.length) * 100 : 0;
                                const distStart = ((i / numBuckets) * avgRaceDistance).toFixed(0);
                                const distEnd = (((i + 1) / numBuckets) * avgRaceDistance).toFixed(0);
                                return (
                                    <div
                                        key={i}
                                        style={{
                                            flex: 1,
                                            height: "100%",
                                            background: getBarColor(count),
                                            transition: "background 0.2s ease",
                                            cursor: count > 0 ? "help" : "default",
                                        }}
                                        title={count > 0 ? `${distStart}-${distEnd}m: ${count} activation${count > 1 ? 's' : ''} (${pct.toFixed(1)}%)` : undefined}
                                    />
                                );
                            })}

                            {/* Phase markers: 1/6 = Middle, 2/3 = Late, 5/6 = Spurt */}
                            <div className="heatmap-phase-marker heatmap-phase-marker--mid" />
                            <div className="heatmap-phase-marker heatmap-phase-marker--late" />
                            <div className="heatmap-phase-marker heatmap-phase-marker--spurt" />
                        </div>

                        <div className="inline-heatmap-legend">
                            <span className="heatmap-label--start">0m</span>
                            <span className="heatmap-label--mid">Middle</span>
                            <span className="heatmap-label--late">Late</span>
                            <span className="heatmap-label--spurt">Spurt</span>
                            <span className="heatmap-label--end">{Math.round(avgRaceDistance)}m</span>
                        </div>

                        <DoubleProcTable breakdown={doubleProcBreakdown} />
                        <WinBreakdownTable skill={skill} horses={filteredHorses} />
                    </div>
                </td>
            </tr>
        );
    };

    if (skillsArray.length === 0) {
        return (
            <div className="empty-state">
                <div className="empty-state-title">No skill data available</div>
            </div>
        );
    }

    return (
        <>
            <div className={`skill-search-container${hasBuildShareFilter ? ' skill-search-container--build-share' : ''}`}>
                <input
                    type="text"
                    className="skill-search-input"
                    placeholder="Search skills by name or ID..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                />

                <select
                    className="skill-search-input skill-strategy-select"
                    value={selectedStrategy}
                    onChange={e => setSelectedStrategy(e.target.value)}
                >
                    <option value="all">All Styles</option>
                    {strategyStats.map(s => (
                        <option key={s.strategy} value={s.strategy}>{s.strategyName}</option>
                    ))}
                </select>

                {supportsLocalHorseFilters && (
                    <PortraitSelect
                        value={selectedCharaFilter}
                        defaultLabel="All umas"
                        options={allCharaDropdownOptions}
                        onChange={setSelectedCharaFilter}
                    />
                )}

                {supportsLocalHorseFilters && ownCharaDropdownOptions.length > 0 && (
                    <PortraitSelect
                        value={selectedOwnCharaFilter}
                        defaultLabel="Any uma"
                        options={ownCharaDropdownOptions}
                        onChange={v => {
                            setSelectedOwnCharaFilter(v);
                            if (v !== "all") {
                                setSelectedCharaFilter("all");
                                setSelectedStrategy("all");
                            }
                        }}
                    />
                )}

                {supportsLocalHorseFilters && (
                    <div className="skill-range-filter">
                        <input
                            type="number"
                            className="skill-search-input skill-range-input"
                            placeholder="Min dist"
                            value={minDist}
                            onChange={e => setMinDist(e.target.value)}
                        />
                        <span className="skill-range-sep">-</span>
                        <input
                            type="number"
                            className="skill-search-input skill-range-input"
                            placeholder="Max dist"
                            value={maxDist}
                            onChange={e => setMaxDist(e.target.value)}
                        />
                    </div>
                )}
                <span className="skill-count-label">
                    {filteredSkills.length} of {skillsArray.length} skills
                </span>
                {hasBuildShareFilter && (
                    <div className="sim-performer-mode-control skill-build-share-toggle">
                        <span title="Share of builds within each running style.">Minimum skill popularity within style</span>
                        <div className="sim-segmented" role="group" aria-label="Skill build share">
                        {([1, 2, 3, 0] as const).map(value => (
                            <button key={value} type="button" className={minBuildShare === value ? 'is-active' : ''}
                                aria-pressed={minBuildShare === value} onClick={() => setMinBuildShare(value)}
                                title={value ? `At least ${value}% of the style's builds and at least 10 builds` : 'Show all builds, including small samples'}>
                                {value ? `≥${value}%` : 'All'}
                            </button>
                        ))}
                        </div>
                    </div>
                )}
            </div>

            <div className="analysis-table-container">
                <table className="analysis-table skill-table-expandable">
                    <thead>
                        <tr>
                            <th className="sortable" onClick={() => handleSort("skillName")}>
                                Skill {renderSortIndicator("skillName")}
                            </th>
                            <th className="sortable" onClick={() => handleSort("learnedByHorses")}>
                                {simulationPlayerCounts ? simulationCountLabel : 'Learned'} {renderSortIndicator("learnedByHorses")}
                            </th>
                            <th
                                className="sortable"
                                onClick={() => handleSort("timesActivated")}
                                title={simulationPlayerCounts ? 'Number of procs.' : "Rate excludes observations forced by 564 Escapades."}
                            >
                                {simulationPlayerCounts ? 'Activations' : 'Natural activations'} {renderSortIndicator("timesActivated")}
                            </th>
                            <th className="sortable" onClick={() => handleSort("meanDistance")}>
                                Mean Dist {renderSortIndicator("meanDistance")}
                            </th>
                            <th className="sortable" onClick={() => handleSort("medianDistance")}>
                                Median Dist {renderSortIndicator("medianDistance")}
                            </th>
                            <th className="skill-rank-col"></th>
                        </tr>
                    </thead>
                    <tbody>
                        {pagedSkills.map(skill => {
                            const isExpanded = expandedSkillId === skill.skillId;
                            const activationOpportunities = skill.activationOpportunities ?? skill.learnedByHorses;
                            const activationPct = activationOpportunities > 0
                                ? (skill.uniqueHorses / activationOpportunities) * 100
                                : 0;
                            return [
                                <tr
                                    key={`row-${skill.skillId}`}
                                    className={`skill-row ${isExpanded ? 'expanded' : ''}`}
                                    onClick={() => toggleSkill(skill.skillId)}
                                >
                                    <td>
                                        <div>
                                            {skill.skillNames && skill.skillNames.length > 0 ? (
                                                skill.skillNames.map((name, i) => (
                                                    <div key={i} className="skill-name-line">
                                                        <strong style={{ opacity: i === 0 ? 1 : 0.7 }}>{name}</strong>
                                                    </div>
                                                ))
                                            ) : (
                                                <strong>{skill.skillName}</strong>
                                            )}
                                        </div>
                                    </td>
                                    <td title={simulationCountLabel === 'Umas' ? 'Unique builds with this skill.' : simulationPlayerCounts ? bestTeamPlayerCounts ? 'Players whose best team has this skill.' : `${skill.learnedByHorses.toLocaleString('en-US')} umas` : undefined}>{simulationPlayerCounts ? simulationPlayerCounts.has(skill.skillId) ? playerCount(skill.skillId).toLocaleString('en-US') : '—' : skill.learnedByHorses.toLocaleString('en-US')}</td>
                                    <td>
                                        {skill.timesActivated.toLocaleString('en-US')}
                                        <span
                                            className="skill-activation-pct"
                                            title={simulationPlayerCounts ? `${skill.uniqueHorses.toLocaleString('en-US')} / ${activationOpportunities.toLocaleString('en-US')} umas activated` : `${skill.uniqueHorses} / ${activationOpportunities} umas procced naturally${(skill.forcedActivationHorses ?? 0) > 0 ? ` (${skill.forcedActivationHorses} 564 forced excluded)` : ""}`}
                                        >
                                            ({activationPct.toFixed(1)}%)
                                        </span>
                                        {showStrategyProcRates && selectedStrategy === "all" && (
                                            <div className="skill-style-proc-rates">
                                                {STRATS.map(strategy => {
                                                    const strategyKey = String(strategy);
                                                    const learned = skill.learnedByHorsesByStrategy?.[strategyKey] ?? 0;
                                                    const opportunities = skill.activationOpportunitiesByStrategy?.[strategyKey] ?? learned;
                                                    const available = opportunities > 0 && isStyleFeatured(skill.skillId, strategyKey);
                                                    const activations = skill.uniqueHorsesByStrategy?.[strategyKey]
                                                        ?? skill.timesActivatedByStrategy?.[strategyKey]
                                                        ?? 0;
                                                    const procRate = activations / opportunities * 100;
                                                    const styleName = STRATEGY_NAMES[strategy];
                                                    return (
                                                        <span
                                                            key={strategy}
                                                            className={`skill-style-proc-rate${available ? '' : ' skill-style-proc-rate--unavailable'}`}
                                                            title={`${!available ? opportunities === 0 ? 'No umas with this skill for this style. ' : 'Below the current minimum skill popularity. ' : ''}${simulationPlayerCounts ? `${styleName}: ${activations.toLocaleString('en-US')} / ${opportunities.toLocaleString('en-US')} umas activated${simulationBuildPopulation ? `; ${skillBuildShareLabel(simulationPlayerCounts.get(skill.skillId)?.byStrategy[strategyKey] ?? 0, simulationBuildPopulation[strategyKey] ?? 0, styleName)}` : ''}` : `${styleName}: ${activations} / ${opportunities} umas procced naturally${opportunities !== learned ? ` (${learned - opportunities} 564 forced excluded)` : ""}`}`}
                                                        >
                                                            <span
                                                                className="skill-style-proc-dot"
                                                                style={{ backgroundColor: STRATEGY_COLORS[strategy] }}
                                                            />
                                                            <span>{styleName.split(" ")[0]}</span>
                                                            <strong>{available ? `${procRate.toFixed(1)}%` : '-'}</strong>
                                                        </span>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </td>
                                    <td>{Number.isFinite(skill.meanDistance) ? `${simulationPlayerCounts ? '~' : ''}${skill.meanDistance.toFixed(0)}m` : '—'}</td>
                                    <td>{Number.isFinite(skill.medianDistance) ? `${simulationPlayerCounts ? '~' : ''}${skill.medianDistance.toFixed(0)}m` : '—'}</td>
                                    <td>
                                        <span className={`expand-icon${isExpanded ? " is-expanded" : ""}`} aria-hidden="true">
                                            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" style={{ transform: isExpanded ? "rotate(90deg)" : undefined, transition: "transform 0.15s ease", display: "block" }}>
                                                <path d="M4.25 2.5L7.75 6L4.25 9.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                                            </svg>
                                        </span>
                                    </td>
                                </tr>,
                                isExpanded && renderHeatmap(skill)
                            ];
                        })}
                    </tbody>
                </table>
            </div>
            {sortedSkills.length > SKILLS_PER_PAGE && (
                <PaginationControls
                    currentPage={page}
                    totalItems={sortedSkills.length}
                    pageSize={SKILLS_PER_PAGE}
                    allowPageJump
                    className="pagination-controls--compact mt-3"
                    onPageChange={setPage}
                />
            )}
        </>
    );
};

export default SkillAnalysis;
