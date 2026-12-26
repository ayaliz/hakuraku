import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import GameDataLoader from '../../data/GameDataLoader';
import {
    buildDetailedRaceSimulationRequest,
    isDetailedRacePayloadEligible,
    normalizeDetailedRaceCaptureForSimulation,
    normalizeDetailedRacePayloadForSimulation,
} from '../../data/DetailedRaceEligibility';
import { withSimulationGates } from '../../data/SimulationGates';
import { buildLobbyRaceView, type SimDataLobbyRace } from './lobby';

function lobbyRace(courseId: number): SimDataLobbyRace {
    return {
        snapshotId: 'cm23-2026-12-13', engineBuild: 'fixture', seed: 42,
        teamIds: ['a', 'b', 'c'], runnerOrder: Array.from({ length: 9 }, (_, i) => i),
        raceInput: {
            schemaVersion: 2, randomSeed: 42, courseId,
            groundCondition: 0, weather: 1, season: 1,
            horses: Array.from({ length: 9 }, (_, i) => ({
                horseIndex: i, frameOrder: i, gateNumber: i + 1, popularity: i + 1,
                teamId: Math.floor(i / 3) + 1, teamMemberId: i % 3 + 1,
                singleModeWinCount: 12, singleModeTeamRank: 4, fanCount: 12345,
                identity: { charaId: 1006, cardId: 100602 }, runningStyle: 3,
                rawStats: { speed: 1500, stamina: 700, power: 1100, guts: 600, wisdom: 1200 },
                motivation: 4, distanceAptitude: 0, surfaceAptitude: 1, strategyAptitude: 2,
                skills: [{ skillId: 10061, level: 5 }],
            })),
        },
        replay: { data: 'recorded-replay' },
        annotations: { schemaVersion: 1, flags: {}, horses: [] },
    };
}

test('a CM23 lobby race can be rerun and batched without losing its distance or surface aptitude', () => {
    const payload = lobbyRace(10504);
    const original = structuredClone(payload);
    // This is the incomplete handoff that caused the reported error.
    assert.throws(() => buildDetailedRaceSimulationRequest({
        ...payload.raceInput, race_scenario: payload.replay.data,
    }, 10504, 99), /course distance type/);

    const view = buildLobbyRaceView(payload, { ground: 1, distance: 3 });
    assert.deepEqual(view.capture.race_course_set, { id: 10504, distance_type: 3, surface: 1 });
    const gates = [9, 8, 7, 6, 5, 4, 3, 2, 1];
    const request = buildDetailedRaceSimulationRequest(withSimulationGates(view.capture, gates), 10504, 99);
    assert.equal(request.recordedSeed, 42);
    assert.equal(request.seed, 99);
    assert.equal(isDetailedRacePayloadEligible(request), true);
    const capture = request.capture as any;
    assert.equal(capture.random_seed, 42);
    assert.equal(capture.race_scenario, payload.replay.data);
    assert.deepEqual(capture.race_horse_data_array.map((horse: any) => horse.frame_order), gates);
    assert.equal(capture.race_horse_data_array[0].proper_distance_middle, 8);
    assert.equal(capture.race_horse_data_array[0].proper_ground_turf, 7);
    assert.equal(capture.race_horse_data_array[0].proper_running_style_oikomi, 6);
    assert.equal(capture.race_horse_data_array[0].fan_count, 12345);
    assert.equal(capture.race_horse_data_array[0].single_mode_win_count, 12);
    assert.deepEqual(capture.race_horse_data_array[0].skill_array, [{ skill_id: 10061, level: 5 }]);

    const batch = normalizeDetailedRacePayloadForSimulation({
        capture: view.capture, courseId: 10504, seed: 99, raceCount: 100, randomizedGates: true,
    }) as any;
    assert.equal(batch.raceCount, 100);
    assert.equal(batch.randomizedGates, true);
    assert.equal(isDetailedRacePayloadEligible(batch), true);
    assert.deepEqual(batch.capture, normalizeDetailedRaceCaptureForSimulation(view.capture));
    assert.deepEqual(normalizeDetailedRacePayloadForSimulation(batch), batch);
    assert.deepEqual(payload, original);
});

test('lobby handoffs use the loaded course data for every bundled turf and dirt course', () => {
    const gameData = JSON.parse(gunzipSync(readFileSync(new URL('../../../public/data/gamedata.bin.gz', import.meta.url))).toString());
    const loader = GameDataLoader as unknown as { data: unknown };
    const previous = loader.data;
    loader.data = gameData;
    try {
        const distanceFields = ['proper_distance_short', 'proper_distance_mile', 'proper_distance_middle', 'proper_distance_long'];
        for (const [id, course] of Object.entries(gameData['tracks/course_data']) as [string, { distanceType: number; surface: number }][]) {
            const courseId = Number(id);
            const view = buildLobbyRaceView(lobbyRace(courseId));
            assert.deepEqual(view.capture.race_course_set, {
                id: courseId, distance_type: course.distanceType, surface: course.surface,
            }, `Course ${id}`);
            const request = buildDetailedRaceSimulationRequest(view.capture, courseId, 99);
            const horse = (request.capture as any).race_horse_data_array[0];
            distanceFields.forEach((field, i) => assert.equal(horse[field], i + 1 === course.distanceType ? 8 : 1, `Course ${id}: ${field}`));
            assert.equal(horse.proper_ground_turf, course.surface === 1 ? 7 : 1, `Course ${id}: turf`);
            assert.equal(horse.proper_ground_dirt, course.surface === 2 ? 7 : 1, `Course ${id}: dirt`);
        }
    } finally {
        loader.data = previous;
    }
});
