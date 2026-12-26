import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import AssetLoader from '../../data/AssetLoader';
import UMDatabaseWrapper from '../../data/UMDatabaseWrapper';
import { resolveCardMetadata } from './cardMetadata';
import type { Performer, Summary } from './types';

const hook = registerHooks({ load(url, context, nextLoad) {
    if (url.endsWith('/SimDataPage/data.ts')) {
        return { format: 'module', shortCircuit: true, source: stripTypeScriptTypes(readFileSync(new URL(url), 'utf8')
            .replaceAll('import.meta.env.BASE_URL', '"/"')
            .replaceAll('import.meta.env.VITE_SIMDATA_API_BASE', '"same-origin"')) };
    }
    return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : nextLoad(url, context);
} });
const { PerformerTeam } = await import('./Performers');
hook.deregister();

test('all-team results render a historical outfit missing from the current summary', () => {
    const master = JSON.parse(readFileSync('public/data/umdb.json', 'utf8'));
    const previousCharas = UMDatabaseWrapper.charas;
    const previousCards = UMDatabaseWrapper.cards;
    const previousRanks = UMDatabaseWrapper.singleModeRanks;
    const previousAssetUrl = AssetLoader.getAssetUrl;
    UMDatabaseWrapper.charas = Object.fromEntries(master.chara.map((c: { id: number }) => [c.id, c]));
    UMDatabaseWrapper.cards = Object.fromEntries(master.card.map((c: { id: number }) => [c.id, c]));
    UMDatabaseWrapper.singleModeRanks = master.singleModeRank;
    AssetLoader.getAssetUrl = key => `/assets/${key}`;
    try {
        const cards = { 103001: { chara: 1030, name: 'Rice Shower', outfit: 'Snapshot outfit' },
            107201: { chara: 1072, name: 'Yaeno Muteki', outfit: 'Snapshot outfit' } };
        const team: Performer = { id: 'historical-rice', owner: { id: 'owner', names: [] }, benched: true,
            historical: true, wins: 1, n: 100, ci: [0, .1], memberWins: [0, 1, 0],
            members: [103001, 103502, 107201].map((card, i) => ({ id: `runner-${i}`, card,
                chara: Math.floor(card / 100), style: 1, racingStyle: 1, score: 20000 })) };
        const html = renderToStaticMarkup(createElement(PerformerTeam, { team,
            data: { snapshotId: 'cm22-test', cards } as unknown as Summary,
            lobbyRunnerIds: new Set<string>(), lobbyRunnerFull: false,
            onOpen() {}, onAddLobbyRunner() {} }));
        assert.match(html, /Winning Ticket/);
        assert.match(html, /Rice Shower/);
        assert.strictEqual(resolveCardMetadata(cards, 103001), cards[103001]);
        assert.equal(resolveCardMetadata(cards, 103502).outfit,
            UMDatabaseWrapper.cards[103502].name!.replace(/^\[|\]$/g, ''));
    } finally {
        UMDatabaseWrapper.charas = previousCharas;
        UMDatabaseWrapper.cards = previousCards;
        UMDatabaseWrapper.singleModeRanks = previousRanks;
        AssetLoader.getAssetUrl = previousAssetUrl;
    }
});

test('an outfit absent from both snapshot and master data still has a display name', () => {
    assert.deepEqual(resolveCardMetadata({}, 999901), { chara: 9999, name: 'Uma 9999', outfit: '' });
});
