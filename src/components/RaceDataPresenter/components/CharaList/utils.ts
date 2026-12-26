import AssetLoader from "../../../../data/AssetLoader";
import { formatFactor, getFactorCategory, getFactorColor } from "../../../../data/VeteransHelper";
export { formatFactor, getFactorColor };
import { AggregatedFactor, ParentEntry } from "./types";

const LOW_HP_NEGATIVE_SPURT_THRESHOLD = 10;
const POSITIVE_SPURT_DIFF_SUSPICION_THRESHOLD = 0.05;



export const getCharaImageUrl = (cardId: number): string => {
    return AssetLoader.getCharaThumb(cardId) ?? "";
};

export const hasLowHpNegativeSpurtSuspicion = (
    hpAtPhase3Start?: number,
    requiredSpurtHp?: number,
    speedDiff?: number
): boolean =>
    hpAtPhase3Start !== undefined &&
    requiredSpurtHp !== undefined &&
    (hpAtPhase3Start - requiredSpurtHp) < LOW_HP_NEGATIVE_SPURT_THRESHOLD &&
    speedDiff !== undefined &&
    speedDiff >= POSITIVE_SPURT_DIFF_SUSPICION_THRESHOLD;

export const aggregateFactors = (parents: ParentEntry[]): AggregatedFactor[] => {
    const map = new Map<string, { totalLevel: number, representativeId: number }>();

    parents.forEach(p => {
        p.factors.forEach(f => {
            const formatted = formatFactor(f.id);
            const name = formatted ? formatted.name : `Factor ${f.id}`;

            let itemLevel = f.level;
            if (!itemLevel || itemLevel === 0) {
                const cat = getFactorCategory(f.id);
                if (formatted && (cat === 1 || cat === 2 || cat === 3)) {
                    itemLevel = formatted.level;
                }
            }
            const valToAdd = itemLevel || 0;

            const current = map.get(name);
            if (current) {
                current.totalLevel += valToAdd;
            } else {
                map.set(name, { totalLevel: valToAdd, representativeId: f.id });
            }
        });
    });

    const result: AggregatedFactor[] = [];
    map.forEach((val, name) => {
        result.push({
            id: val.representativeId,
            level: val.totalLevel,
            nameOverride: name
        });
    });

    return result.sort((a, b) => {
        const catA = getFactorCategory(a.id);
        const catB = getFactorCategory(b.id);
        if (catA !== catB) return catA - catB;
        return a.id - b.id;
    });
};
