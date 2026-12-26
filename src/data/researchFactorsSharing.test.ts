import assert from "node:assert/strict";
import test from "node:test";
import { buildShareBody } from "../pages/VeteransPage/UrlSharing";
import type { Veteran } from "../pages/VeteransPage/types";

test("sharing raw veterans preserves self and ancestor research upgrades", () => {
    const raw = { card_id: 102602, rank_score: 13468, create_time: "known",
        factor_info_array: [{ factor_id: 403 }, { factor_id: 2102 }],
        factor_extend_array: [{ position_id: 1, base_factor_id: 2102, factor_id: 2103 },
            { position_id: 10, base_factor_id: 402, factor_id: 403 }],
        succession_chara_array: [{ position_id: 10, card_id: 100101, factor_id_array: [402, 2102] },
            { position_id: 20, card_id: 100101, factor_id_array: [402, 2102] }],
    } as unknown as Veteran;
    const [shared] = JSON.parse(buildShareBody([raw]));
    assert.deepEqual(shared.factor_id_array, [403, 2103]);
    assert.deepEqual(shared.succession_chara_array.map((p: { factor_id_array: number[] }) => p.factor_id_array), [[403, 2102], [402, 2102]]);
});
