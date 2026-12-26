import assert from 'node:assert/strict';
import test from 'node:test';
import {
    computeEffectiveWisdom,
    computeSkillActivationChance,
    computeSkillActivationPercent,
    isBaseUniqueSkillId,
    isInheritedUniqueSkillId,
    lowerRarityOwnedUniqueSkillId,
    ownedUniqueSkillId,
    toBaseUniqueSkillId,
} from './skillUtils';
import { getDistanceCategory } from './RaceConditions';
import { adjustStat, computeGroundPowerBonus } from './racePhysics';
import { bayesianWinRate, meanAndMedian, median } from '../utils/stats';

test('computeEffectiveWisdom halves Wit above 1200 before applying mood multiplier', () => {
    assert.equal(computeEffectiveWisdom(1200, 3), 1200);
    // 1600 raw Wit -> 1200 + 200 = 1400 before mood; Great (+4%) -> 1456
    assert.equal(computeEffectiveWisdom(1600, 3), 1400);
    assert.ok(Math.abs(computeEffectiveWisdom(1600, 5) - 1456) < 1e-9);
    // Awful (-4%) on 1000 Wit -> 960
    assert.ok(Math.abs(computeEffectiveWisdom(1000, 1) - 960) < 1e-9);
});

test('computeSkillActivationChance respects 20% floor and 1200 Wit overcap', () => {
    assert.equal(computeSkillActivationPercent(100, 3), 20);
    assert.equal(computeSkillActivationChance(100, 3), 0.2);
    // 1600 raw Wit at Normal -> 1400 effective -> 100 - 9000/1400 = 93.5714...%
    const expected = (100 - 9000 / 1400) / 100;
    assert.ok(Math.abs(computeSkillActivationChance(1600, 3) - expected) < 1e-9);
});

test('unique skill ID helpers handle 1-2 star, 3+ star, and inherited uniques', () => {
    assert.equal(isBaseUniqueSkillId(10011), true);
    assert.equal(isBaseUniqueSkillId(100101), true);
    assert.equal(isBaseUniqueSkillId(900101), false);
    assert.equal(isBaseUniqueSkillId(200331), false);

    assert.equal(isInheritedUniqueSkillId(900101), true);
    assert.equal(isInheritedUniqueSkillId(100101), false);
    assert.equal(toBaseUniqueSkillId(900101), 100101);
    assert.equal(toBaseUniqueSkillId(200331), 200331);

    assert.equal(ownedUniqueSkillId(100101), 100011);
    assert.equal(lowerRarityOwnedUniqueSkillId(100101), 10011);
    assert.equal(lowerRarityOwnedUniqueSkillId(100102), -1);
});

test('getDistanceCategory maps race distances accurately', () => {
    assert.equal(getDistanceCategory(1200), 1);
    assert.equal(getDistanceCategory(1400), 1);
    assert.equal(getDistanceCategory(1600), 2);
    assert.equal(getDistanceCategory(1800), 2);
    assert.equal(getDistanceCategory(2000), 3);
    assert.equal(getDistanceCategory(2400), 3);
    assert.equal(getDistanceCategory(2500), 4);
    assert.equal(getDistanceCategory(3200), 4);
});

test('racePhysics adjustStat and computeGroundPowerBonus match game formulas', () => {
    assert.equal(adjustStat(1400, 3), 1300);
    assert.ok(Math.abs(adjustStat(1400, 5, 40) - (1300 * 1.04 + 40)) < 1e-9);
    assert.equal(computeGroundPowerBonus(1, 1), 0);
    assert.equal(computeGroundPowerBonus(1, 3), -50);
    assert.equal(computeGroundPowerBonus(2, 2), -50);
    assert.equal(computeGroundPowerBonus(2, 1), -100);
});

test('stats helpers compute median, meanAndMedian, and bayesianWinRate', () => {
    assert.equal(median([3, 1, 2]), 2);
    assert.equal(median([4, 1, 3, 2]), 2.5);
    assert.ok(Number.isNaN(median([])));
    assert.deepEqual(meanAndMedian([10, 20, 30]), { mean: 20, median: 20 });
    assert.ok(Math.abs(bayesianWinRate(0, 0, 1 / 9, 54) - 1 / 9) < 1e-9);
});
