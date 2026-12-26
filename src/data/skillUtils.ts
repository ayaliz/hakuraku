import UMDatabaseWrapper from "./UMDatabaseWrapper";

export const BYPASS_UNIQUE_SKILL_IDS = new Set([110071, 910071]);

export function isBaseUniqueSkillId(skillId: number): boolean {
    return (skillId >= 10_000 && skillId < 20_000) || (skillId >= 100_000 && skillId < 200_000);
}

export function isInheritedUniqueSkillId(skillId: number): boolean {
    return skillId >= 900_000 && skillId < 1_000_000;
}

export function toBaseUniqueSkillId(skillId: number): number {
    return isInheritedUniqueSkillId(skillId) ? skillId - 800_000 : skillId;
}

export function ownedUniqueSkillId(cardId: number): number {
    const text = String(cardId);
    if (text.length < 4 || text[0] !== '1') return -1;
    const characterId = Number(text.slice(1, -2));
    const variation = Number(text.slice(-2));
    if (!Number.isFinite(characterId) || !Number.isFinite(variation)) return -1;
    return 100_000 + 10_000 * (variation - 1) + characterId * 10 + 1;
}

export function lowerRarityOwnedUniqueSkillId(cardId: number): number {
    const text = String(cardId);
    if (text.length < 4 || text[0] !== '1' || Number(text.slice(-2)) !== 1) return -1;
    const characterId = Number(text.slice(1, -2));
    if (!Number.isFinite(characterId)) return -1;
    return 10_000 + characterId * 10 + 1;
}

/**
 * Effective Wit for skill activation lottery:
 * applies the 1200 stat overcap halving before the mood multiplier (0.96..1.04),
 * clamped to [1, 2000].
 */
export function computeEffectiveWisdom(rawWit: number, motivation: number = 3): number {
    const safeWit = Number.isFinite(rawWit) ? rawWit : 300;
    const overcapAdjusted = safeWit <= 1200 ? safeWit : 1200 + (safeWit - 1200) / 2;
    const mood = Number.isFinite(motivation) ? motivation - 3 : 0;
    return Math.min(2000, Math.max(1, overcapAdjusted * (1 + 0.02 * mood)));
}

/** Skill activation chance percentage (20..100). */
export function computeSkillActivationPercent(rawWit: number, motivation: number = 3): number {
    return Math.max(20, 100 - 9000 / computeEffectiveWisdom(rawWit, motivation));
}

/** Skill activation chance as a 0..1 probability. */
export function computeSkillActivationChance(rawWit: number, motivation: number = 3): number {
    return computeSkillActivationPercent(rawWit, motivation) / 100;
}

/**
 * Returns true if the skill does not roll a Wit check (guaranteed activation
 * once its conditions are met): base uniques (1-2* and 3*+), skills with
 * activate_lot === false in master data, or passive stat skills (effect types 1..5).
 */
export function isGuaranteedSkillActivation(skillId: number): boolean {
    if (isBaseUniqueSkillId(skillId)) return true;
    const activateLot = UMDatabaseWrapper.hasSkillActivateLot(skillId);
    if (activateLot === false) return true;
    const data = UMDatabaseWrapper.skills[skillId];
    return !!data?.conditionGroups?.some(group =>
        group.effects?.some(effect => [1, 2, 3, 4, 5].includes(effect.type))
    );
}
