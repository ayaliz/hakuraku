import assert from "node:assert/strict";
import test from "node:test";
import { applyResearchFactors } from "./researchFactors";

test("research replaces exact base factors, supports chains and is idempotent", () => {
    const extensions = [{ position_id: 1, base_factor_id: 2102, factor_id: 2103 },
        { position_id: 1, base_factor_id: 2101, factor_id: 2102 }];
    const actual = applyResearchFactors([403, 2101], extensions);
    assert.deepEqual(actual, [403, 2103]);
    assert.deepEqual(applyResearchFactors(actual, extensions), actual);
    assert.deepEqual(applyResearchFactors([1102], extensions), [1102]);
});

test("malformed, cross-factor and downgraded research entries do not change factors", () => {
    assert.deepEqual(applyResearchFactors([403, 2102], [null, {},
        { position_id: 1, base_factor_id: 2102, factor_id: 1103 },
        { position_id: 1, base_factor_id: 2102, factor_id: 2101 },
        { position_id: 1, base_factor_id: 2102, factor_id: 2104 },
        { position_id: 20, base_factor_id: 2102, factor_id: 2103 }]), [403, 2102]);
});
