import assert from 'node:assert/strict';
import test from 'node:test';
import { meetsSkillBuildShare, skillBuildShareLabel, filterSkillWinStyles } from '../MultiRacePage/components/SkillAnalysis/skillBuildShare';
import type { SerializedSkillWinBreakdownRow } from '../../features/umalogs/model/skillCache';

test('build share combines the style denominator with a ten-build floor, while All bypasses both', () => {
    assert.equal(meetsSkillBuildShare(1, 454, 1), false);
    assert.equal(meetsSkillBuildShare(5, 454, 1), false);
    assert.equal(meetsSkillBuildShare(10, 454, 1), true);
    assert.equal(meetsSkillBuildShare(27, 2777, 1), false);
    assert.equal(meetsSkillBuildShare(28, 2777, 1), true);
    assert.equal(meetsSkillBuildShare(60, 2012, 3), false);
    assert.equal(meetsSkillBuildShare(61, 2012, 3), true);
    assert.equal(meetsSkillBuildShare(1, 454, 0), true);
    assert.equal(meetsSkillBuildShare(0, 0, 0), true);
    assert.equal(meetsSkillBuildShare(10, 0, 1), false);
});

test('a nonzero tiny share is never displayed as zero', () => {
    assert.match(skillBuildShareLabel(1, 2012, 'Front Runner'), /<0.1% share/);
});

test('style filtering masks win cells and recalculates totals and entry counts without mutating source rows', () => {
    const row: SerializedSkillWinBreakdownRow = { label: 'Activated', apps: 200, total: { apps: 200, wins: 23 },
        isTotal: true, variantId: null, cellsByStrategy: { 5: { apps: 10, wins: 0 }, 1: { apps: 90, wins: 3 }, 3: { apps: 100, wins: 20 } } };
    for (const cohort of ['variant', 'activatedAny', 'activatedNeither', 'notLearned'] as const) {
        const result = filterSkillWinStyles([{ ...row, cohort }], 'all', ['2', '3', '4'])![0];
        assert.equal(result.cellsByStrategy['5'], null);
        assert.equal(result.cellsByStrategy['1'], null);
        assert.deepEqual(result.total, { apps: 100, wins: 20 });
        assert.equal(result.apps, 100);
    }
    assert.deepEqual(row.total, { apps: 200, wins: 23 });
    assert.equal(filterSkillWinStyles([row], 'all')![0], row);
    assert.deepEqual(filterSkillWinStyles([row], '1', ['3']), []);
    assert.deepEqual(filterSkillWinStyles([row], '1')![0].total, { apps: 90, wins: 3 });
});
