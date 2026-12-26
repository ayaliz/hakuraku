import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { RaceWinRateBatch } from "./RaceWinRateSimulation";
import AssetLoader from "./AssetLoader";

const hook = registerHooks({ load(url, context, next) {
    return url.endsWith(".css") ? { format: "module", source: "", shortCircuit: true } : next(url, context);
} });
const { default: RaceWinRateResults } = await import("../components/RaceWinRateResults");
hook.deregister();

test("results and history render each entry once for individual, uneven and CM teams", () => {
    const assetUrl = AssetLoader.getAssetUrl;
    AssetLoader.getAssetUrl = key => `/assets/${key}`;
    try {
    for (const ids of [[2,9,8,3,1,4,6,5,7], [1,2,1,3,2,1,1,3,1], [1,1,1,2,2,2,3,3,3]]) {
        const unique = [...new Set(ids)];
        const runners = ids.map((id, slot) => ({ slot, teamIndex: unique.indexOf(id),
            memberIndex: ids.slice(0, slot).filter(other => other === id).length,
            teamId: String(id), frameOrder: slot, gateNumber: slot + 1,
            cardId: 100901, charaId: 1009, wins: slot === 4 ? 100 : 0, winRate: slot === 4 ? 1 : 0 }));
        const batch: RaceWinRateBatch = { jobId: "test", status: "completed", seedStart: 1,
            totalRaces: 100, completedRaces: 100, progress: 1, queue: null, error: null,
            links: { status: "", heartbeat: "", cancel: "" },
            results: { engineBuild: "test", runners, teams: unique.map(id => ({ teamId: String(id),
                wins: id === ids[4] ? 100 : 0, winRate: id === ids[4] ? 1 : 0 })),
                races: [{ index: 0, seed: 1, finishOrder: [4,8,0,1,2,3,5,6,7], finalHp: Array(9).fill(200) }] } };
        const html = renderToStaticMarkup(createElement(RaceWinRateResults, { batch, onViewRace() {},
            getTeamLabel: team => `Player ${team.teamId}`, getRunnerLabel: runner => `Entry ${runner.slot}` }));
        assert.equal((html.match(/class="race-win-rate-team"/g) ?? []).length, unique.length);
        assert.equal((html.match(/class="race-win-rate-runner(?:\s|")/g) ?? []).length, 9);
        assert.equal((html.match(/class="race-win-rate-history-team(?: is-winner)?"/g) ?? []).length, unique.length);
        assert.equal((html.match(/class="race-win-rate-history-team is-winner"/g) ?? []).length, 1);
        assert.equal((html.match(/class="race-win-rate-history-portrait(?: is-winner)?"/g) ?? []).length, 9);
        assert.match(html, /grid-template-columns:minmax\(/);
        for (let i = 0; i < 9; i++) assert.equal(html.split(`class="race-win-rate-runner-name">Entry ${i}</span>`).length - 1, 1);
    }
    } finally { AssetLoader.getAssetUrl = assetUrl; }
});
