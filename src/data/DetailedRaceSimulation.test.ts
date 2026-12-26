import assert from "node:assert/strict";
import test from "node:test";
import {
    buildAuthoritativeModeEvents,
    getDetailedRaceReplacementError,
    getDetailedRaceWhatIfError,
    getUpstreamReplayValidationError,
    readDetailedRaceSimulationResponse,
    type DetailedRaceSimulationProgress,
    type DetailedRaceSimulationResponse,
} from "./DetailedRaceSimulation";
import type { RaceSimulateData } from "./race_data_pb";

function result(): DetailedRaceSimulationResponse {
    return {
        engineBuild: "test-build",
        seed: 42,
        replay: { data: "replay" },
        annotations: { schemaVersion: 1, flags: {}, horses: [] },
    };
}

test('continuous race modes merge independently of overlapping flags and flag order', () => {
    for (const flags of [
        { spotStruggle: 1, positionKeepPaceUp: 2, dueling: 4 },
        { dueling: 4, positionKeepPaceUp: 2, spotStruggle: 1 },
    ]) {
        const response = result();
        response.annotations.flags = flags;
        response.annotations.horses = [{ horseIndex: 0, worldTransformDistanceLoss: 0, spans: [
            { startTime: 0, endTime: 1, mask: 1, phase: 0 },
            { startTime: 1, endTime: 2, mask: 3, phase: 0 },
            { startTime: 2, endTime: 3, mask: 7, phase: 0 },
            { startTime: 3, endTime: 4, mask: 5, phase: 0 },
            { startTime: 4, endTime: 5, mask: 1, phase: 0 },
        ] }];
        const original = structuredClone(response);
        assert.deepEqual(buildAuthoritativeModeEvents(response)[0], [
            { name: 'Spot Struggle', time: 0, duration: 5, phase: 0 },
            { name: 'Pace Up', time: 1, duration: 2, phase: 0 },
            { name: 'Dueling', time: 2, duration: 2, phase: 0 },
        ]);
        assert.deepEqual(response, original);
    }
});

test('race-mode merging preserves real interruptions but only subdivides downhill at phase boundaries', () => {
    const response = result();
    response.annotations.flags = { spotStruggle: 1, downhill: 2 };
    response.annotations.horses = [{ horseIndex: 0, worldTransformDistanceLoss: 0, spans: [
        { startTime: 0, endTime: 1, mask: 3, phase: 1 },
        { startTime: 1, endTime: 2, mask: 2, phase: 1 },
        { startTime: 2, endTime: 3, mask: 3, phase: 1 },
        { startTime: 3, endTime: 4, mask: 3, phase: 2 },
    ] }];
    const events = buildAuthoritativeModeEvents(response)[0];
    assert.deepEqual(events.filter(event => event.name === 'Spot Struggle'), [
        { name: 'Spot Struggle', time: 0, duration: 1, phase: 1 },
        { name: 'Spot Struggle', time: 2, duration: 2, phase: 1 },
    ]);
    // Downhill phase subdivisions are used by the pre-late/late HP breakdown.
    assert.deepEqual(events.filter(event => event.name === 'Downhill Mode'), [
        { name: 'Downhill Mode', time: 0, duration: 3, phase: 1 },
        { name: 'Downhill Mode', time: 3, duration: 1, phase: 2 },
    ]);
});

test('race-mode merging tolerates timestamp rounding but never crosses horses', () => {
    const response = result();
    response.annotations.flags = { spotStruggle: 1 };
    response.annotations.horses = [
        { horseIndex: 0, worldTransformDistanceLoss: 0, spans: [
            { startTime: 0, endTime: 1, mask: 1 },
            { startTime: 1.000001, endTime: 2, mask: 1 },
            { startTime: 2.1, endTime: 3, mask: 1 },
        ] },
        { horseIndex: 1, worldTransformDistanceLoss: 0, spans: [{ startTime: 3, endTime: 4, mask: 1 }] },
    ];
    const events = buildAuthoritativeModeEvents(response);
    assert.equal(events[0].length, 2);
    assert.equal(events[0][0].duration, 2);
    assert.equal(events[1].length, 1);
    assert.equal(events[1][0].time, 3);
});

test('unified validation distinguishes mismatch, unsupported and deliberate what-if runs', () => {
    const response = detailedResponse();
    assert.equal(getDetailedRaceReplacementError(replay(), replay(), { ...response, validation: { status: 'matched' } }, 42), null);
    for (const status of ['mismatch', 'unsupported', 'input_conflict', 'not_checked']) {
        const changed = { ...response, validation: { status, reasons: [{ code: 'test', message: 'Specific reason.' }] } };
        assert.match(getDetailedRaceReplacementError(replay(), replay(), changed, 42) ?? '', /Specific reason/);
    }
    assert.equal(getDetailedRaceWhatIfError(replay(), replay(), {
        ...response, validation: { status: 'not_checked', reasons: [{ code: 'settings_override', message: 'Changed seed.' }] },
    }, 42), null);
    assert.equal(getUpstreamReplayValidationError(response), null);
});

test('accepts annotation mismatches only with explicit matching frames and results', () => {
    const response = detailedResponse();
    const validation = {
        status: 'mismatch', framesMatch: true, resultsMatch: true,
        reasons: [{ code: 'skill_span_mismatch', message: 'Observed active skill spans differ from recorded skill events.' }],
    };
    const accepted = { ...response, validation };
    assert.equal(getUpstreamReplayValidationError(accepted), null);
    assert.equal(getDetailedRaceReplacementError(replay(), replay(), accepted, 42), null);
    // A broad upstream match must not bypass the local deterministic checks.
    assert.match(getDetailedRaceReplacementError(replay(), replay([0, 1, 2], 0.5), accepted, 42) ?? '', /finish time/);
    assert.match(getDetailedRaceReplacementError(replay(), replay(), accepted, 43) ?? '', /seed/);
    for (const flags of [
        { framesMatch: false, resultsMatch: true },
        { framesMatch: true, resultsMatch: false },
        { framesMatch: undefined, resultsMatch: true },
        { framesMatch: true, resultsMatch: undefined },
    ]) {
        assert.match(getUpstreamReplayValidationError({ ...response, validation: { ...validation, ...flags } }) ?? '', /Replay does not match/);
    }
    assert.match(getUpstreamReplayValidationError({
        ...response, validation: { ...validation, status: 'input_conflict' },
    }) ?? '', /conflicting/);
});

test("reads incremental detailed-simulation status and result events", async () => {
    const encoder = new TextEncoder();
    const expected = result();
    const chunks = [
        'event: queued\ndata: {"position":3}\n\n',
        'event: running\ndata: {"status":"running"}\r\n\r\n',
        'event: timing\ndata: {"server_timing":{}}\n\n',
        `event: result\ndata: ${JSON.stringify(expected)}\n\n`,
    ];
    const response = new Response(new ReadableStream({
        start(controller) {
            chunks.forEach(chunk => controller.enqueue(encoder.encode(chunk)));
            controller.close();
        },
    }), { headers: { "Content-Type": "text/event-stream" } });
    const progress: DetailedRaceSimulationProgress[] = [];

    assert.deepEqual(await readDetailedRaceSimulationResponse(response, event => progress.push(event)), expected);
    assert.deepEqual(progress.map(event => [event.stage, event.percent]), [
        ["queued", 20],
        ["running", 50],
        ["receiving", 80],
        ["receiving", 90],
    ]);
    assert.equal(progress[0].queuePosition, 3);
});

test("continues to accept the database proxy's JSON response", async () => {
    const expected = result();
    const progress: DetailedRaceSimulationProgress[] = [];
    const response = Response.json(expected);
    assert.deepEqual(await readDetailedRaceSimulationResponse(response, event => progress.push(event)), expected);
    assert.equal(progress.at(-1)?.stage, "receiving");
});

test("surfaces an SSE simulation error", async () => {
    const response = new Response('event: error\ndata: {"error":"No runners"}\n\n', {
        headers: { "Content-Type": "text/event-stream" },
    });
    await assert.rejects(() => readDetailedRaceSimulationResponse(response), /No runners/);
});

function replay(
    finishOrders = [0, 1, 2],
    finishTimeOffset = 0,
    startDelayOffset = 0,
): RaceSimulateData {
    const runnerCount = finishOrders.length;
    const horseFrame = Array.from({ length: runnerCount }, (_, index) => ({
        distance: 0,
        lanePosition: index * 500,
        speed: 300,
        hp: 3000,
        temptationMode: 0,
        blockFrontHorseIndex: -1,
    }));
    return {
        header: { maxLength: 4, version: 100000002 },
        horseNum: runnerCount,
        horseFrameSize: 12,
        horseResultSize: 31,
        frameCount: 2,
        frameSize: 4 + runnerCount * 12,
        frame: [
            { time: 0, horseFrame },
            { time: 123, horseFrame },
        ],
        eventCount: 0,
        event: [],
        horseResult: finishOrders.map((finishOrder, index) => ({
            finishOrder,
            finishTime: 120 + finishOrder + finishTimeOffset,
            finishTimeRaw: 120 + finishOrder + finishTimeOffset,
            finishDiffTime: finishOrder === 0 ? 0 : 1,
            startDelayTime: 0.01 + index * 0.01 + startDelayOffset,
            gutsOrder: index,
            wizOrder: runnerCount - index - 1,
            lastSpurtStartDistance: 800 + index,
            runningStyle: index % 4 + 1,
            defeat: finishOrder === 0 ? 1 : 2,
        })),
    } as unknown as RaceSimulateData;
}

function detailedResponse(seed = 42, runnerCount = 3): DetailedRaceSimulationResponse {
    return {
        ...result(),
        seed,
        diagnostics: { simulationMilliseconds: 1 },
        annotations: {
            schemaVersion: 7,
            flags: {
                positionKeepSpeedUp: 1,
                positionKeepOvertake: 2,
                positionKeepPaceUp: 4,
                positionKeepPaceDown: 8,
                positionKeepPaceUpEx: 16,
                downhill: 32,
                spotStruggle: 64,
                dueling: 128,
                conservePower: 256,
            },
            sampleTimes: [0, 123],
            paceMakerSpans: [],
            horses: Array.from({ length: runnerCount }, (_, horseIndex) => ({
                horseIndex,
                spans: [],
                frontBlockSpans: [],
                temptationSpans: [],
                positionKeepReferenceSpans: [],
                positionKeepDecisions: [],
                baseTargetSpeedSections: [],
                worldTransformDistanceLoss: 0,
                lastSpurtDecision: null,
                lastSpurtDecisions: [],
                rushedFrames: 0,
                startHp: 3000,
                finalHp: 100,
                hpDeficit: 0,
                maxHp: 3000,
                hpExhaustedTime: null,
                hpExhaustedDistance: null,
                lostStartAccelerationFrame: false,
                finishDistanceToPrevious: horseIndex === 0 ? null : 1,
                targetSpeeds: [3, 20],
                accelerationRates: [null, 1],
                activeSkillSpans: [],
                skillActivationDecisions: [],
                hpSkillApplications: [],
                temptationDecision: null,
            })),
        },
    };
}

test("accepts a detailed replay with the recorded deterministic fingerprint", () => {
    assert.equal(getDetailedRaceReplacementError(
        replay(),
        replay(),
        detailedResponse(),
        42,
    ), null);

    const oneUlpFinishGap = replay();
    oneUlpFinishGap.horseResult[1].finishDiffTime += 0.00001;
    assert.equal(getDetailedRaceReplacementError(
        replay(),
        oneUlpFinishGap,
        detailedResponse(),
        42,
    ), null);
});

test("accepts an active skill that starts on the final simulator tick", () => {
    const response = detailedResponse();
    response.annotations.horses[0].activeSkillSpans = [{
        skillId: 100171,
        detailIndex: 0,
        startTime: 123,
        endTime: 123,
    }];

    assert.equal(getDetailedRaceReplacementError(replay(), replay(), response, 42), null);
});

test("rejects a detailed replay produced from a different race", () => {
    const recorded = replay();
    assert.match(getDetailedRaceReplacementError(recorded, replay(), detailedResponse(43), 42) ?? "", /seed 43/);
    assert.match(getDetailedRaceReplacementError(recorded, replay([1, 0, 2]), detailedResponse(), 42) ?? "", /finish order/);
    assert.match(getDetailedRaceReplacementError(recorded, replay([0, 1, 2], 0, 0.000001), detailedResponse(), 42) ?? "", /starting RNG/);
    assert.match(getDetailedRaceReplacementError(recorded, replay([0, 1, 2], 0.5), detailedResponse(), 42) ?? "", /finish time/);
    const wrongFinishGap = replay();
    wrongFinishGap.horseResult[1].finishDiffTime += 0.001;
    assert.match(getDetailedRaceReplacementError(recorded, wrongFinishGap, detailedResponse(), 42) ?? "", /finish gap/);
    assert.match(getDetailedRaceReplacementError(recorded, replay([0, 1]), detailedResponse(42, 2), 42) ?? "", /uma field/);
});

test("accepts a structurally valid different-seed what-if replay", () => {
    const alternateResponse = detailedResponse(43);
    alternateResponse.annotations.horses[0].finishDistanceToPrevious = 1;
    alternateResponse.annotations.horses[1].finishDistanceToPrevious = null;
    assert.equal(getDetailedRaceWhatIfError(
        replay(),
        replay([1, 0, 2], 0.5),
        alternateResponse,
        43,
    ), null);
    assert.match(getDetailedRaceWhatIfError(
        replay(),
        replay([1, 0, 2], 0.5),
        detailedResponse(44),
        43,
    ) ?? "", /requested seed 43/);
});

test("rejects malformed game and simulator result structures", () => {
    const recorded = replay();
    recorded.horseResult[2].gutsOrder = 1;
    assert.match(getDetailedRaceReplacementError(recorded, replay(), detailedResponse(), 42) ?? "", /recorded race.*rankings/);

    const malformedReplay = replay();
    malformedReplay.frame[1].horseFrame.pop();
    assert.match(getDetailedRaceReplacementError(replay(), malformedReplay, detailedResponse(), 42) ?? "", /simulator replay.*frame/);
});

test("rejects incomplete or internally inconsistent schema 7 annotations", () => {
    const missingTelemetry = detailedResponse();
    missingTelemetry.annotations.horses[0].targetSpeeds = [];
    assert.match(getDetailedRaceReplacementError(replay(), replay(), missingTelemetry, 42) ?? "", /continuous telemetry/);

    const badExhaustionPair = detailedResponse();
    badExhaustionPair.annotations.horses[0].hpExhaustedTime = 12;
    assert.match(getDetailedRaceReplacementError(replay(), replay(), badExhaustionPair, 42) ?? "", /HP exhaustion/);

    const reversedSkillSpan = detailedResponse();
    reversedSkillSpan.annotations.horses[0].activeSkillSpans = [{
        skillId: 100171,
        detailIndex: 0,
        startTime: 12,
        endTime: 11,
    }];
    assert.match(getDetailedRaceReplacementError(replay(), replay(), reversedSkillSpan, 42) ?? "", /active-skill spans/);

    const badLastSpurtSummary = detailedResponse();
    badLastSpurtSummary.annotations.horses[0].lastSpurtDecision = {
        result: "True",
        checkDistance: 80,
        checkHp: 100,
        fullSpurtNeedHp: 90,
        fullSpurtTargetSpeed: 24,
        selectedStartDistance: 80,
        selectedTargetSpeed: 24,
        delayPenalty: false,
        speedPenalty: false,
        calculationCount: 1,
        time: 100,
    };
    assert.match(getDetailedRaceReplacementError(replay(), replay(), badLastSpurtSummary, 42) ?? "", /last-spurt summary/);
});
