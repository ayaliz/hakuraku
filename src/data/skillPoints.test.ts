import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { fromBinary } from "@bufbuild/protobuf";
import initSqlJs from "sql.js";
import { UMDatabaseSchema } from "./data_pb";
import UMDatabaseWrapper from "./UMDatabaseWrapper";
import { computeSkillPoints, getSkillPointCost } from "./skillPoints";

const database = fromBinary(UMDatabaseSchema,
    gunzipSync(readFileSync(new URL("../../public/data/umdb.binarypb.gz", import.meta.url))));
UMDatabaseWrapper.skills = Object.fromEntries(database.skill.map(skill => [skill.id, skill]));
UMDatabaseWrapper.skillNeedPoints = Object.fromEntries(database.singleModeSkillNeedPoint
    .map(entry => [entry.id, entry.needSkillPoint]));

// Independent oracle: the MDB gives explicit family and tier metadata, unlike
// the compact frontend export. This catches assumptions about skill ID order.
const SQL = await initSqlJs({ wasmBinary: new Uint8Array(readFileSync(new URL("../../public/sql-wasm.wasm", import.meta.url))).buffer });
const master = new SQL.Database(gunzipSync(readFileSync(new URL("../../public/data/masterdata/master.mdb.gz", import.meta.url))));
const rows = master.exec(`SELECT s.id, s.rarity, s.group_id, s.group_rate, p.need_skill_point
    FROM skill_data s JOIN single_mode_skill_need_point p ON p.id=s.id
    WHERE s.rarity IN (1,2)`)[0].values.map(row => ({
    id: Number(row[0]), rarity: Number(row[1]), group: Number(row[2]), tier: Number(row[3]), cost: Number(row[4]),
}));
master.close();
const expectedCosts = new Map(rows.map(skill => [skill.id, skill.cost + rows
    .filter(lower => lower.group === skill.group && lower.rarity === 1 && lower.tier > 0 && lower.tier < skill.tier)
    .reduce((sum, lower) => sum + lower.cost, 0)]));

test("every exported white and gold purchase cost matches the master-defined prerequisite chain", () => {
    let checked = 0;
    for (const skill of database.skill) {
        const expected = expectedCosts.get(skill.id);
        if (expected === undefined) continue;
        assert.equal(getSkillPointCost(skill.id).total, expected, `${skill.id}: ${skill.name}`);
        assert.equal(computeSkillPoints(new Set([skill.id])), expected, `${skill.id}: ${skill.name}`);
        checked++;
    }
    assert.ok(checked >= 600);
});

test("every exported evolved skill costs its original gold skill plus its full prerequisite chain", () => {
    const evolved = database.skill.filter(skill => skill.rarity === 6);
    assert.ok(evolved.length > 0);
    for (const skill of evolved) {
        const gold = UMDatabaseWrapper.skills[skill.evolutionBaseSkillId];
        assert.equal(gold?.rarity, 2, `Missing gold origin for ${skill.id}`);
        const expected = expectedCosts.get(gold.id);
        assert.ok(expected !== undefined && expected > 0, `Missing purchase costs for ${gold.id}`);
        assert.equal(getSkillPointCost(skill.id).total, expected);
        assert.equal(computeSkillPoints(new Set([skill.id])), expected);
    }
});

test("gold and evolved skills above both circle tiers include all three purchase steps", () => {
    assert.deepEqual(getSkillPointCost(200154), { base: 130, upgrade: 200, total: 330, parts: [130, 110, 90] });
    assert.deepEqual(getSkillPointCost(103102211), { base: 150, upgrade: 270, total: 420, parts: [150, 140, 130] });
    assert.equal(getSkillPointCost(201253).total, 420);
    assert.deepEqual(getSkillPointCost(202341).parts, [130, 110, 90]); // Maestro of the Mud: gold has the first ID.
    assert.equal(getSkillPointCost(202342).total, 200); // Muddy ◎ has the second ID.
    assert.equal(getSkillPointCost(202343).total, 90);
    assert.deepEqual(getSkillPointCost(200153).parts, [50]); // Firm Conditions × stays a separate skill.
});

test("explicit prerequisites and gold/evolved aliases are charged only once", () => {
    assert.equal(computeSkillPoints(new Set([200154, 200151, 200152])), 330);
    assert.equal(computeSkillPoints(new Set([103102211, 201253, 201251, 201252])), 420);
});

test("the linked race's Air Groove evolutions retain their gold purchase costs", () => {
    assert.equal(UMDatabaseWrapper.skills[101802111].evolutionBaseSkillId, 201071);
    assert.equal(UMDatabaseWrapper.skills[101802211].evolutionBaseSkillId, 200341);
    const evolved = computeSkillPoints(new Set([101802111, 101802211]));
    assert.equal(evolved, computeSkillPoints(new Set([201071, 200341])));
    assert.ok(evolved > 0);
    assert.deepEqual(getSkillPointCost(101802111), getSkillPointCost(201071));
});

test("gold/evolved aliases count once, and ordinary or unknown skills keep existing costs", () => {
    assert.equal(computeSkillPoints(new Set([101802111, 201071])), getSkillPointCost(201071).total);
    assert.equal(getSkillPointCost(201352).total, UMDatabaseWrapper.skillNeedPoints[201352]);
    assert.equal(getSkillPointCost(202061).total, UMDatabaseWrapper.skillNeedPoints[202061]);
    assert.deepEqual(getSkillPointCost(999999999), { base: 0, upgrade: 0, total: 0, parts: [] });
    assert.equal(computeSkillPoints(new Set()), 0);
});
