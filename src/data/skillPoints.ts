import UMDatabaseWrapper from "./UMDatabaseWrapper";

function getPurchaseSkillIds(learnedSkillId: number): number[] {
    const skillId = UMDatabaseWrapper.skills[learnedSkillId]?.evolutionBaseSkillId || learnedSkillId;
    const skill = UMDatabaseWrapper.skills[skillId];
    if (!skill || (skill.rarity !== 1 && skill.rarity !== 2)) return [skillId];

    const family = Math.floor(skillId / 10) * 10;
    const prerequisites: number[] = [];
    // Purchase families share an ID prefix. Positive white tiers increase in
    // rating from ○ to ◎; negative-rated × skills are never prerequisites.
    // Use tier ratings rather than the final digit: some families put gold first.
    for (let id = family + 1; id < family + 10; id++) {
        const candidate = UMDatabaseWrapper.skills[id];
        if (candidate?.rarity === 1 && (candidate.gradeValue ?? 0) > 0
            && (skill.rarity === 2 || (candidate.gradeValue ?? 0) < (skill.gradeValue ?? 0))) {
            prerequisites.push(id);
        }
    }
    prerequisites.sort((a, b) => (UMDatabaseWrapper.skills[b].gradeValue ?? 0) - (UMDatabaseWrapper.skills[a].gradeValue ?? 0));
    return [skillId, ...prerequisites];
}

export function getSkillPointCost(learnedSkillId: number) {
    const [skillId, ...prerequisites] = getPurchaseSkillIds(learnedSkillId);
    const cost = (id: number) => UMDatabaseWrapper.skillNeedPoints[id] ?? 0;
    const base = cost(skillId);
    const upgrade = prerequisites.reduce((sum, id) => sum + cost(id), 0);
    const parts = [base, ...prerequisites.map(cost)].filter(points => points > 0);
    return { base, upgrade, total: base + upgrade, parts };
}

export function computeSkillPoints(learnedSkillIds: ReadonlySet<number>): number {
    const purchaseSkillIds = new Set<number>();
    for (const learnedSkillId of learnedSkillIds) {
        for (const id of getPurchaseSkillIds(learnedSkillId)) purchaseSkillIds.add(id);
    }
    return Array.from(purchaseSkillIds).reduce((total, id) => total + (UMDatabaseWrapper.skillNeedPoints[id] ?? 0), 0);
}
