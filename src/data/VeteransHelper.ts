import UMDatabaseWrapper from "../data/UMDatabaseWrapper";
import { applyResearchFactors } from "./researchFactors";
import { Veteran, OptimizerConfig } from "../pages/VeteransPage/types";

type FactorItem = {
    name: string;
    level: number;
    isGold: boolean;
    factorId: number;
    category: number;
    sourceSlot: 'self' | 'gp1' | 'gp2';
};

// 1: Blue, 2: Aptitude, 3: Unique, 4: Races, 5: Skills
export const getFactorCategory = (factorId: number): number => {
    const idStr = String(factorId);
    const length = idStr.length;

    if (length === 3) return 1;
    if (length === 4) return 2;
    if (length === 8) return 3;
    if (length === 7 && (idStr.startsWith('1') || idStr.startsWith('3'))) return 4;
    return 5;
};

export const getFactorColor = (factorId: number): string => {
    const category = getFactorCategory(factorId);
    switch (category) {
        case 1: return 'rgb(55, 183, 244)'; // Blue
        case 2: return 'rgb(255, 118, 178)'; // Pink/Red
        case 3: return 'rgb(120, 208, 96)';  // Green
        case 4: return 'rgb(200, 162, 200)'; // Purple
        default: return '#fff';
    }
};

export const formatFactor = (factorId: number): { name: string; level: number } | null => {
    const level = factorId % 100;
    const textData = UMDatabaseWrapper.getTextData(147, factorId);

    if (textData?.text && textData.category === 147) {
        return { name: textData.text, level };
    }
    return null;
};

export function getFactorIds(source: { factor_id_array?: number[]; factor_info_array?: Array<{ factor_id: number }>; factor_extend_array?: unknown }, inheritedExtensions?: unknown, positionId = 1): number[] {
    const ids = source.factor_id_array?.length ? source.factor_id_array
        : (source.factor_info_array ?? []).map(factor => factor.factor_id).filter(Number.isFinite);
    return applyResearchFactors(applyResearchFactors(ids, source.factor_extend_array), inheritedExtensions, positionId);
}

export const aggregateFactors = (veteran: Veteran): FactorItem[] => {
    const allFactors: FactorItem[] = [];

    const processIDs = (ids: number[], isGold: boolean, sourceSlot: 'self' | 'gp1' | 'gp2') => {
        ids.forEach(factorId => {
            const formatted = formatFactor(factorId);
            if (formatted) {
                allFactors.push({
                    name: formatted.name,
                    level: formatted.level,
                    isGold: isGold,
                    factorId: factorId,
                    category: getFactorCategory(factorId),
                    sourceSlot
                });
            }
        });
    };

    processIDs(getFactorIds(veteran), true, 'self');

    (veteran.succession_chara_array ?? []).forEach((p) => {
        if (p.position_id === 10) {
            processIDs(getFactorIds(p, veteran.factor_extend_array, p.position_id), false, 'gp1');
        } else if (p.position_id === 20) {
            processIDs(getFactorIds(p, veteran.factor_extend_array, p.position_id), false, 'gp2');
        }
    });

    return allFactors.sort((a, b) => {
        if (a.category !== b.category) return a.category - b.category;

        const hasGoldA = a.isGold ? 0 : 1;
        const hasGoldB = b.isGold ? 0 : 1;
        if (hasGoldA !== hasGoldB) return hasGoldA - hasGoldB;

        if (a.category === 4) {
            const idStrA = String(a.factorId);
            const idStrB = String(b.factorId);
            const startsWithA = idStrA.startsWith('1') ? 0 : 1;
            const startsWithB = idStrB.startsWith('1') ? 0 : 1;
            if (startsWithA !== startsWithB) return startsWithA - startsWithB;
        }

        if (b.level !== a.level) return b.level - a.level;
        return a.name.localeCompare(b.name);
    });
};

type RaceBonusEntry = { saddleId: number; name: string; bonus: number };
type RaceBonusResult = { entries: RaceBonusEntry[]; total: number };
const G1_RACE_AFFINITY_VALUE = 3;
let g1WinSaddleSource: typeof UMDatabaseWrapper.umdb | null = null;
let g1WinSaddleIds: Set<number> | null = null;

function isG1RaceInstanceId(raceInstanceId: number): boolean {
    // Bundled UMDB omits race grade/type fields; race instance IDs in the 100xxx range are G1, including 110xxx dirt G1s.
    return raceInstanceId >= 100000 && raceInstanceId < 200000;
}

function getG1WinSaddleIds(): Set<number> {
    if (g1WinSaddleIds && g1WinSaddleSource === UMDatabaseWrapper.umdb) {
        return g1WinSaddleIds;
    }

    const ids = new Set<number>();
    UMDatabaseWrapper.umdb.singleModeWinsSaddle.forEach(saddle => {
        const raceInstanceIds = saddle.raceInstanceIds.length > 0
            ? saddle.raceInstanceIds
            : saddle.raceInstanceId
                ? [saddle.raceInstanceId]
                : [];
        if (raceInstanceIds.length === 1 && isG1RaceInstanceId(raceInstanceIds[0])) {
            ids.add(saddle.id!);
        }
    });
    g1WinSaddleSource = UMDatabaseWrapper.umdb;
    g1WinSaddleIds = ids;
    return ids;
}

function countSharedG1RaceWins(a: { win_saddle_id_array?: number[] }, b: { win_saddle_id_array?: number[] }): number {
    const g1Saddles = getG1WinSaddleIds();
    const bWins = new Set(b.win_saddle_id_array ?? []);
    let shared = 0;
    for (const saddleId of new Set(a.win_saddle_id_array ?? [])) {
        if (g1Saddles.has(saddleId) && bWins.has(saddleId)) shared++;
    }
    return shared;
}

function calculateSharedG1RaceAffinity(a: { win_saddle_id_array?: number[] }, b: { win_saddle_id_array?: number[] }): number {
    return countSharedG1RaceWins(a, b) * G1_RACE_AFFINITY_VALUE;
}

export const calculateRaceBonus = (veteran: Veteran): RaceBonusResult => {
    const gp1 = veteran.succession_chara_array.find(p => p.position_id === 10);
    const gp2 = veteran.succession_chara_array.find(p => p.position_id === 20);
    const gp1Races = new Set(gp1?.win_saddle_id_array ?? []);
    const gp2Races = new Set(gp2?.win_saddle_id_array ?? []);
    const g1Saddles = getG1WinSaddleIds();

    const entries: RaceBonusEntry[] = (veteran.win_saddle_id_array ?? []).map(saddleId => {
        const bonus = g1Saddles.has(saddleId)
            ? ((gp1Races.has(saddleId) ? 1 : 0) + (gp2Races.has(saddleId) ? 1 : 0)) * G1_RACE_AFFINITY_VALUE
            : 0;
        const name = UMDatabaseWrapper.getTextData(111, saddleId)?.text ?? `Race ${saddleId}`;
        return { saddleId, name, bonus };
    });
    const total = entries.reduce((s, e) => s + e.bonus, 0);
    return { entries, total };
};

const sumSharedRelationPoints = (setA: Set<number>, setB: Set<number>, setC?: Set<number>): number => {
    let total = 0;
    for (const rt of setA) {
        if (setB.has(rt) && (setC === undefined || setC.has(rt))) {
            total += UMDatabaseWrapper.relationPoints[rt] ?? 0;
        }
    }
    return total;
};

export const calculatePairAffinity = (veteran1: Veteran, veteran2: Veteran): number => {
    const id1 = Math.floor(veteran1.card_id / 100);
    const id2 = Math.floor(veteran2.card_id / 100);
    const rel1 = UMDatabaseWrapper.charaRelationTypes[id1] ?? new Set<number>();
    const rel2 = UMDatabaseWrapper.charaRelationTypes[id2] ?? new Set<number>();
    return sumSharedRelationPoints(rel1, rel2) + calculateSharedG1RaceAffinity(veteran1, veteran2);
};

export const calculateGrandparentAffinity = (
    gp: { card_id: number; win_saddle_id_array: number[] } | undefined,
    parent: Veteran,
    targetCharaId: number
): number => {
    if (!gp) return 0;

    const gpCharaId = Math.floor(gp.card_id / 100);
    const parentCharaId = Math.floor(parent.card_id / 100);

    const targetRelations = UMDatabaseWrapper.charaRelationTypes[targetCharaId] ?? new Set<number>();
    const parentRelations = UMDatabaseWrapper.charaRelationTypes[parentCharaId] ?? new Set<number>();
    const gpRelations = (gpCharaId && gpCharaId !== targetCharaId) ? (UMDatabaseWrapper.charaRelationTypes[gpCharaId] ?? new Set<number>()) : new Set<number>();

    const treeBase = sumSharedRelationPoints(targetRelations, parentRelations, gpRelations);

    const raceBonus = calculateSharedG1RaceAffinity(parent, gp);

    return treeBase + raceBonus;
};

export const calculateIndividualParentAffinity = (
    parent: Veteran,
    otherParent: Veteran,
    targetCharaId: number
): number => {
    return calculateAffinity(parent, targetCharaId) + calculatePairAffinity(parent, otherParent);
};

export const calculateSparkChance = (category: number, factorId: number, level: number, individualAffinity: number): number | null => {
    let baseChance = 0;

    if (category === 1) { // Blue
        baseChance = level === 1 ? 70 : level === 2 ? 80 : 90;
    } else if (category === 2) { // Red / Aptitude
        baseChance = level === 1 ? 1 : level === 2 ? 3 : 5;
    } else if (category === 3) { // Green / Unique
        baseChance = level === 1 ? 5 : level === 2 ? 10 : 15;
    } else if (category === 4) { // Races and Scenarios
        const isScenario = String(factorId).startsWith('3');
        if (isScenario) {
            baseChance = level === 1 ? 3 : level === 2 ? 6 : 9;
        } else {
            baseChance = level === 1 ? 1 : level === 2 ? 2 : 3;
        }
    } else if (category === 5) { // Category 5 / Skills
        baseChance = level === 1 ? 3 : level === 2 ? 6 : 9;
    } else {
        return null;
    }

    return Math.min(100, baseChance * (1 + individualAffinity / 100));
};

export const calculateAffinity = (veteran: Veteran, targetCharaId: number): number => {
    const veteranCharaId = Math.floor(veteran.card_id / 100);
    const veteranRelations = UMDatabaseWrapper.charaRelationTypes[veteranCharaId] ?? new Set<number>();
    const targetRelations = UMDatabaseWrapper.charaRelationTypes[targetCharaId] ?? new Set<number>();

    const gp1 = veteran.succession_chara_array.find(p => p.position_id === 10);
    const gp2 = veteran.succession_chara_array.find(p => p.position_id === 20);
    const gp1CharaId = gp1 ? Math.floor(gp1.card_id / 100) : null;
    const gp2CharaId = gp2 ? Math.floor(gp2.card_id / 100) : null;
    const gp1Relations = (gp1CharaId && gp1CharaId !== targetCharaId) ? (UMDatabaseWrapper.charaRelationTypes[gp1CharaId] ?? new Set<number>()) : new Set<number>();
    const gp2Relations = (gp2CharaId && gp2CharaId !== targetCharaId) ? (UMDatabaseWrapper.charaRelationTypes[gp2CharaId] ?? new Set<number>()) : new Set<number>();

    const sum1 = sumSharedRelationPoints(targetRelations, veteranRelations);
    const sum2 = sumSharedRelationPoints(targetRelations, veteranRelations, gp1Relations);
    const sum3 = sumSharedRelationPoints(targetRelations, veteranRelations, gp2Relations);
    const raceBonus = calculateRaceBonus(veteran).total;

    return sum1 + sum2 + sum3 + raceBonus;
};

const getSparkPresetKey = (factorId: number): number => Math.floor(factorId / 100);

export const calculateOptimizerScore = (veteran: Veteran, config: OptimizerConfig): number => {
    const factors = aggregateFactors(veteran);

    const bluesStars = factors.filter(f => f.category === 1 && f.isGold).reduce((s, f) => s + f.level, 0);
    const aptStars = factors.filter(f => f.category === 2 && f.isGold).reduce((s, f) => s + f.level, 0);
    const uniqueStars = factors.filter(f => f.category === 3 && f.isGold).reduce((s, f) => s + f.level, 0);
    const skillStars = factors.filter(f => f.category === 5 && f.isGold).reduce((s, f) => s + f.level, 0);

    const skillIds = new Set(veteran.skill_array.map(s => s.skill_id));
    const highValueSkillCount = config.highValueSkills.filter(id => skillIds.has(id)).length;
    const highValueSkillSparkKeys = new Set(config.highValueSkillSparks);
    const highValueSkillSparkStars = factors
        .filter(f => f.category === 5 && f.isGold && highValueSkillSparkKeys.has(getSparkPresetKey(f.factorId)))
        .reduce((s, f) => s + f.level, 0);

    // Scenario sparks: category 4 factors whose ID starts with '3' (e.g. 3000101, 3000202)
    const scenarioStars = factors
        .filter(f => f.isGold && f.category === 4 && String(f.factorId).startsWith('3'))
        .reduce((s, f) => s + f.level, 0);

    return (
        bluesStars * config.bluesWeight +
        aptStars * config.aptWeight +
        uniqueStars * config.uniqueWeight +
        skillStars * config.skillWeight +
        scenarioStars * config.scenarioWeight +
        highValueSkillCount * config.highValueSkillBonus +
        highValueSkillSparkStars * config.highValueSkillSparkWeight
    );
};
