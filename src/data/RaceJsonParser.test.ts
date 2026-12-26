import assert from "node:assert/strict";
import test from "node:test";
import { parseRaceFileText } from "./RaceJsonParser";

test("parseRaceFileText parses standard JSON race payloads", () => {
    const payload = { race_horse_data_array: [{ frame_order: 1 }], race_scenario: "abc" };
    assert.deepEqual(parseRaceFileText(JSON.stringify(payload)), payload);
});

test("parseRaceFileText parses legacy 3-line .txt race exports with track metadata", () => {
    const legacy = [
        JSON.stringify([{ frame_order: 1, chara_id: 1006, card_id: 100602 }]),
        "H4sIAAAAAAAAA1234567890",
        JSON.stringify({ season: 4, weather: 1, ground_condition: 1 }),
    ].join("\r\n");

    const parsed = parseRaceFileText(legacy);
    assert.equal(parsed.race_scenario, "H4sIAAAAAAAAA1234567890");
    assert.equal(parsed.season, 4);
    assert.equal(parsed.weather, 1);
    assert.equal(parsed.ground_condition, 1);
    assert.equal(parsed.race_horse_data_array.length, 1);
    assert.equal(parsed.race_horse_data_array[0].card_id, 100602);
    assert.equal(parsed.random_seed, undefined);
});

test("parseRaceFileText parses legacy 2-line .txt race exports without track metadata", () => {
    const legacy = "\uFEFF" + [
        JSON.stringify([{ frame_order: 1, chara_id: 1006 }]),
        "H4sIAAAAAAAAA1234567890",
    ].join("\n");

    const parsed = parseRaceFileText(legacy);
    assert.equal(parsed.race_scenario, "H4sIAAAAAAAAA1234567890");
    assert.equal(parsed.race_horse_data_array.length, 1);
});

test("parseRaceFileText throws on malformed input", () => {
    assert.throws(() => parseRaceFileText("not a race file"));
});
