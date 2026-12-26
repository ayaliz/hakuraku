import { applyPlayerUsage, supportsPlayerUsage, type UmaUsage } from './umaUsage';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Nav, Tab } from 'react-bootstrap';
import { DATA_ROOT, prefetchSimData, simDataApiUrl, useSimData } from './data';
import { Loading, number, StrategyPaletteProvider } from './components';
import { queryText } from './query';
import Strategy from './Strategy';
import { createLobbyRunnerEdit, customLobbyRunnerKey, rearrangeLobbyRunners, type LobbyDraft, type LobbyRunnerPosition } from './lobby';
import type { Performer, Requirement, Runner, Snapshot, Summary } from './types';
import { COLORBLIND_STRATEGY_COLORS, STRATEGY_COLORS, STRATEGY_DISPLAY_ORDER, STRATEGY_NAMES } from '../MultiRacePage/components/WinDistributionCharts/constants';
import StrategyPaletteControls, { useStrategyPalette } from '../../components/StrategyPaletteControls';
import { normalizeRaceConditionMetadata } from '../../data/RaceConditions';
import { decodeTeamLinkTarget } from './teamLinks';
import { newestSimDataSnapshots } from './snapshotOrder';
import { readSimDataResponse, replacementSnapshot, SNAPSHOT_CHECK_EVENT } from './snapshotRefresh';
import '../MultiRacePage/components/WinDistributionCharts/StrategyAnalysis.css';
import './SimDataPage.css';

const loadCharacter = () => import('./Character');
const loadPerformers = () => import('./Performers');
const loadLobbyBuilder = () => import('./LobbyBuilder');
const loadCapturedSkillPreview = () => import('./CapturedSkillPreview');

const Character = lazy(loadCharacter);
const Performers = lazy(loadPerformers);
const LobbyBuilder = lazy(loadLobbyBuilder);
const CapturedSkillPreview = lazy(loadCapturedSkillPreview);
const standardTabs = { introduction: 'Introduction', strategy: 'Strategy Analysis', character: 'Uma Analysis', archetypes: 'Archetype Analysis', lobby: 'Lobby Builder' };

function Results({ snapshot }: { snapshot: Snapshot }) {
    const tabs = snapshot.skillAnalysis
        ? { introduction: 'Introduction', strategy: 'Strategy Analysis', character: 'Uma Analysis', skills: 'Skill Analysis', archetypes: 'Archetype Analysis', lobby: 'Lobby Builder' }
        : standardTabs;
    const usesBestTeamUsage = supportsPlayerUsage(snapshot);
    const [params, setParams] = useSearchParams();
    const [lobbyTeams, setLobbyTeams] = useState<(Performer | null)[]>([null, null, null]);
    const [lobbyDraft, setLobbyDraft] = useState<LobbyDraft>({ mood: '5', seed: '', gates: {}, runnerEdits: {}, customRunners: {}, customRunnerSourceIds: {}, customRunnerStyles: {}, customRunnerScores: {}, customTeamOrigins: {} });
    const [view, setView] = useState({
        pair: null as string | null,
        query: '',
        distinct: usesBestTeamUsage,
        sort: 'lower' as 'rate' | 'lower',
    });
    const result = useSimData<Summary>(
        simDataApiUrl(`/api/simdata/snapshots/${encodeURIComponent(snapshot.snapshotId)}/summary`),
        snapshot.snapshotId,
        `${DATA_ROOT}/${snapshot.snapshotId}/summary.json`,
    );
    const usage = useSimData<UmaUsage>(usesBestTeamUsage ? simDataApiUrl(`/api/simdata/snapshots/${encodeURIComponent(snapshot.snapshotId)}/uma-usage?counts=all-teams-v1`) : null, snapshot.snapshotId);
    const requestedTab = params.get('tab') ?? 'strategy';
    const tab = requestedTab === 'performers' ? 'archetypes' : requestedTab;
    const sharedTeam = decodeTeamLinkTarget(params.get('team'), params.get('member'));
    const active = Object.prototype.hasOwnProperty.call(tabs, tab) ? tab : 'strategy';

    useEffect(() => {
        if (requestedTab !== 'performers') return;
        setParams(previous => {
            const next = new URLSearchParams(previous);
            next.set('tab', 'archetypes');
            return next;
        }, { replace: true });
    }, [requestedTab, setParams]);

    const selectTab = (key: string | null) => {
        const next = key && Object.prototype.hasOwnProperty.call(tabs, key) ? key : 'strategy';
        if (next === active) return;
        setParams(previous => {
            const updated = new URLSearchParams(previous);
            if (next === 'strategy') updated.delete('tab');
            else updated.set('tab', next);
            if (next !== 'archetypes') {
                updated.delete('team');
                updated.delete('member');
            }
            return updated;
        });
    };

    const change = (values: Record<string, string | null>) => {
        setView(previous => ({
            ...previous,
            ...(Object.prototype.hasOwnProperty.call(values, 'q') ? { query: values.q ?? '' } : {}),
            ...(Object.prototype.hasOwnProperty.call(values, 'players') ? { distinct: values.players === 'unique' } : {}),
            ...(Object.prototype.hasOwnProperty.call(values, 'rank') ? { sort: values.rank === 'lower' ? 'lower' as const : 'rate' as const } : {}),
        }));
        if (Object.prototype.hasOwnProperty.call(values, 'team') || Object.prototype.hasOwnProperty.call(values, 'member')) {
            setParams(previous => {
                const next = new URLSearchParams(previous);
                if (Object.prototype.hasOwnProperty.call(values, 'team')) {
                    if (values.team) {
                        next.set('team', values.team);
                        next.set('tab', 'archetypes');
                    } else {
                        next.delete('team');
                        next.delete('member');
                    }
                }
                if (Object.prototype.hasOwnProperty.call(values, 'member')) {
                    if (values.member) next.set('member', values.member);
                    else next.delete('member');
                }
                return next;
            });
        }
    };

    const summary = useMemo(
        () => (result.data ? normalizeRaceConditionMetadata(result.data) : undefined),
        [result.data],
    );
    const data = useMemo(
        () => (summary ? (usage.data ? applyPlayerUsage(summary, usage.data) : summary) : undefined),
        [summary, usage.data],
    );
    const dataReady = Boolean(data && (!usesBestTeamUsage || usage.data));
    const dataError = result.error ?? (usesBestTeamUsage ? usage.error : undefined);
    const retryData = () => {
        if (result.error) result.retry();
        if (usesBestTeamUsage && usage.error) usage.retry();
    };

    const prefetchTab = useCallback((key: string) => {
        const sid = encodeURIComponent(snapshot.snapshotId);
        if (key === 'skills' && snapshot.skillAnalysis) {
            void loadCapturedSkillPreview();
            prefetchSimData(
                simDataApiUrl(`/api/simdata/snapshots/${sid}/skills/overview?counts=builds-v2`),
                snapshot.snapshotId,
                `${DATA_ROOT}/${snapshot.snapshotId}/skills/overview.json.gz`,
            );
        } else if (key === 'character') {
            void loadCharacter();
            if (data?.pairs.length) {
                const top = data.pairs.find(p => p.key === view.pair) ?? [...data.pairs].sort((a, b) => b.pop - a.pop)[0];
                if (top) {
                    const contextFile = top.key.replace(':', '-');
                    prefetchSimData(
                        simDataApiUrl(`/api/simdata/snapshots/${sid}/characters/${contextFile}`),
                        snapshot.snapshotId,
                        `${DATA_ROOT}/${snapshot.snapshotId}/characters/${contextFile}.json`,
                    );
                }
            }
        } else if (key === 'archetypes') {
            void loadPerformers();
            if (!view.query) {
                const players = view.distinct ? 'unique' : 'all';
                const defaultSlots = encodeURIComponent(JSON.stringify([{}, {}, {}]));
                prefetchSimData(
                    simDataApiUrl(`/api/simdata/snapshots/${sid}/teams?slots=${defaultSlots}&players=${players}&sort=${view.sort}&limit=15&offset=0`),
                    snapshot.snapshotId,
                );
                prefetchSimData(
                    simDataApiUrl(`/api/simdata/snapshots/${sid}/team-distribution?slots=${defaultSlots}&players=${players}&sort=${view.sort}`),
                    snapshot.snapshotId,
                );
            }
        } else if (key === 'lobby') {
            void loadLobbyBuilder();
            prefetchSimData(
                simDataApiUrl(`/api/simdata/snapshots/${sid}/editor-catalog?source=master-v1`),
                snapshot.snapshotId,
                `${DATA_ROOT}/${snapshot.snapshotId}/editor-catalog.json`,
            );
        }
    }, [snapshot.snapshotId, snapshot.skillAnalysis, data, view.pair, view.query, view.distinct, view.sort]);

    const onPair = (key: string) => {
        setView(previous => ({ ...previous, pair: key }));
        selectTab('character');
    };
    const onTeams = (slots: Requirement[]) => {
        if (!data) return;
        setView(previous => ({ ...previous, query: queryText(slots, data.cards), distinct: false }));
        selectTab('archetypes');
    };
    const removeLobbyTeam = (slot: number) => {
        setLobbyTeams(previous => previous.map((team, index) => index === slot ? null : team));
        setLobbyDraft(previous => ({
            ...previous,
            gates: Object.fromEntries(Object.entries(previous.gates).filter(([key]) => !key.startsWith(`captured:${slot}:`) && !key.startsWith(`custom:${slot}:`))),
            runnerEdits: Object.fromEntries(Object.entries(previous.runnerEdits).filter(([key]) => !key.startsWith(`captured:${slot}:`))),
            customRunners: Object.fromEntries(Object.entries(previous.customRunners).filter(([key]) => !key.startsWith(`custom:${slot}:`))),
            customRunnerSourceIds: Object.fromEntries(Object.entries(previous.customRunnerSourceIds).filter(([key]) => !key.startsWith(`custom:${slot}:`))),
            customRunnerOrigins: Object.fromEntries(Object.entries(previous.customRunnerOrigins ?? {}).filter(([key]) => !key.startsWith(`custom:${slot}:`))),
            customRunnerTeamOrigins: Object.fromEntries(Object.entries(previous.customRunnerTeamOrigins ?? {}).filter(([key]) => !key.startsWith(`custom:${slot}:`))),
            customRunnerSourceKinds: Object.fromEntries(Object.entries(previous.customRunnerSourceKinds ?? {}).filter(([key]) => !key.startsWith(`custom:${slot}:`))),
            customRunnerStyles: Object.fromEntries(Object.entries(previous.customRunnerStyles).filter(([key]) => !key.startsWith(`custom:${slot}:`))),
            customRunnerScores: Object.fromEntries(Object.entries(previous.customRunnerScores ?? {}).filter(([key]) => !key.startsWith(`custom:${slot}:`))),
            customTeamOrigins: Object.fromEntries(Object.entries(previous.customTeamOrigins).filter(([key]) => key !== String(slot))),
        }));
    };
    const clearLobby = () => {
        setLobbyTeams([null, null, null]);
        setLobbyDraft(previous => ({ ...previous, gates: {}, runnerEdits: {}, customRunners: {}, customRunnerOrigins: {}, customRunnerTeamOrigins: {}, customRunnerSourceKinds: {}, customRunnerSourceIds: {}, customRunnerStyles: {}, customRunnerScores: {}, customTeamOrigins: {} }));
    };
    const toggleLobbyTeam = (team: Performer) => {
        const existing = lobbyTeams.findIndex(selected => selected?.id === team.id);
        if (existing >= 0) removeLobbyTeam(existing);
        else {
            const openSlot = lobbyTeams.findIndex((selected, slot) => !selected
                && !Object.keys(lobbyDraft.customRunners).some(key => key.startsWith(`custom:${slot}:`)));
            if (openSlot >= 0) {
                setLobbyTeams(previous => previous.map((selected, slot) => slot === openSlot ? team : selected));
                setLobbyDraft(previous => {
                    const customTeamOrigins = { ...previous.customTeamOrigins };
                    delete customTeamOrigins[openSlot];
                    return { ...previous, customTeamOrigins };
                });
            }
        }
    };
    const selectedLobbyTeams = lobbyTeams.filter((team): team is Performer => team !== null);
    const addLobbyRunner = (runner: Runner, sourceTeam?: Performer) => {
        const edit = createLobbyRunnerEdit(runner);
        if (!edit) return;
        for (let slot = 0; slot < 3; slot++) {
            if (lobbyTeams[slot]) continue;
            for (let member = 0; member < 3; member++) {
                const key = customLobbyRunnerKey(slot, member);
                if (lobbyDraft.customRunners[key]) continue;
                setLobbyDraft(previous => ({
                    ...previous,
                    customRunners: { ...previous.customRunners, [key]: edit },
                    customRunnerSourceIds: { ...previous.customRunnerSourceIds, [key]: runner.id },
                    customRunnerOrigins: { ...previous.customRunnerOrigins, [key]: structuredClone(runner) },
                    customRunnerTeamOrigins: { ...previous.customRunnerTeamOrigins, ...(sourceTeam ? { [key]: sourceTeam } : {}) },
                    customRunnerSourceKinds: { ...previous.customRunnerSourceKinds, [key]: 'archetype' },
                    customRunnerStyles: { ...previous.customRunnerStyles, [key]: runner.style },
                    customRunnerScores: { ...(previous.customRunnerScores ?? {}), [key]: runner.score },
                }));
                return;
            }
        }
    };
    const rearrangeLobby = (from: LobbyRunnerPosition, to: LobbyRunnerPosition | null) => {
        const next = rearrangeLobbyRunners(lobbyTeams, lobbyDraft, from, to);
        if (!next) return;
        setLobbyTeams(next.teams);
        setLobbyDraft(next.draft);
    };
    const lobbyRunnerCount = selectedLobbyTeams.length * 3 + Object.keys(lobbyDraft.customRunners).length;
    const lobbyFull = lobbyTeams.every((team, slot) => Boolean(team)
        || [0, 1, 2].some(member => lobbyDraft.customRunners[`custom:${slot}:${member}`]));
    const lobbyRunnerFull = lobbyTeams.every((team, slot) => Boolean(team)
        || [0, 1, 2].every(member => lobbyDraft.customRunners[customLobbyRunnerKey(slot, member)]));
    const lobbyRunnerIds = useMemo(() => new Set([
        ...selectedLobbyTeams.flatMap(team => team.members.map(runner => runner.id)),
        ...Object.values(lobbyDraft.customRunnerSourceIds),
    ]), [selectedLobbyTeams, lobbyDraft.customRunnerSourceIds]);
    const lobbyTeamIds = useMemo(() => new Set(selectedLobbyTeams.map(team => team.id)), [selectedLobbyTeams]);

    return <>
        <Tab.Container id="simdata-tabs" activeKey={active} onSelect={selectTab} mountOnEnter>
            <Nav variant="tabs" className="sim-section-nav" aria-label="Simulation analysis">
                {Object.entries(tabs).map(([key, label]) => (
                    <Nav.Item key={key}>
                        <Nav.Link
                            className="sim-section-link"
                            eventKey={key}
                            onMouseEnter={() => prefetchTab(key)}
                            onFocus={() => prefetchTab(key)}
                        >
                            {key === 'lobby' && lobbyRunnerCount ? `${label} (${lobbyRunnerCount}/9)` : label}
                        </Nav.Link>
                    </Nav.Item>
                ))}
            </Nav>
            <Tab.Content>
                <Tab.Pane eventKey="introduction"><div className="sim-intro-tab">
                    <p><strong>UmaLogs</strong> uses captured CM teams to build a simulated CM race dataset with equally weighted player appearances. Every day at 8 am UTC, a job automatically starts building today's dataset of 10 million races featuring teams captured so far (the job may take 1–3 hours to run). The new dataset replaces the previous day's once the run finishes and its results have been verified.</p>
                    <p>Since the per-player simulation budget is equal, we use a team dropout policy to focus that budget on the strongest ideas from players trying lots of teams.</p>
                    <p>Read <Link to="/notes/new-age-umamusume-data">“A new age for Umamusume data”</Link> for further information. The simulator used to build the data has reproduced the server's results without floating-point discrepancies in all approximately 500,000 validation races we've collected since the 1.5 anniversary balance patch.</p>
                </div></Tab.Pane>
                <Tab.Pane eventKey="strategy">{dataReady && data ? <Strategy data={data} onTeams={onTeams} /> : <Loading error={dataError} retry={retryData} />}</Tab.Pane>
                <Tab.Pane eventKey="character">{dataReady && data ? <Suspense fallback={<Loading retry={() => window.location.reload()} />}><Character usage={usage.data} data={data} selectedKey={view.pair} onPair={onPair} onTeams={onTeams} /></Suspense> : <Loading error={dataError} retry={retryData} />}</Tab.Pane>
                {snapshot.skillAnalysis && <Tab.Pane eventKey="skills"><Suspense fallback={<Loading retry={() => window.location.reload()} />}><CapturedSkillPreview snapshot={snapshot} /></Suspense></Tab.Pane>}
                <Tab.Pane eventKey="archetypes">{dataReady && data ? <Suspense fallback={<Loading retry={() => window.location.reload()} />}><Performers data={data} query={view.query} distinct={view.distinct} sort={view.sort} teamId={sharedTeam?.teamId ?? null} lobbyTeamIds={lobbyTeamIds} lobbyFull={lobbyFull} lobbyRunnerIds={lobbyRunnerIds} lobbyRunnerFull={lobbyRunnerFull} onToggleLobby={toggleLobbyTeam} onAddLobbyRunner={addLobbyRunner} onOpenLobby={() => selectTab('lobby')} onChange={change} /></Suspense> : <Loading error={dataError} retry={retryData} />}</Tab.Pane>
                <Tab.Pane eventKey="lobby">{dataReady && data ? <Suspense fallback={<Loading retry={() => window.location.reload()} />}><LobbyBuilder data={data} teams={lobbyTeams} draft={lobbyDraft} onDraftChange={setLobbyDraft} onBrowse={() => selectTab('archetypes')} onRemove={removeLobbyTeam} onRemoveRunner={position => rearrangeLobby(position, null)} onMoveRunner={rearrangeLobby} onClear={clearLobby} /></Suspense> : <Loading error={dataError} retry={retryData} />}</Tab.Pane>
            </Tab.Content>
        </Tab.Container>
    </>;
}

export default function SimDataPage() {
    const [params, setParams] = useSearchParams();
    const [selectedSnapshot, setSelectedSnapshot] = useState<Snapshot>();
    const [latestSnapshots, setLatestSnapshots] = useState<Snapshot[]>();
    const { colorblindMode, setColorblindMode, strategyColors, setStrategyColor, resetStrategyColors, hasCustomColors } = useStrategyPalette(STRATEGY_COLORS, COLORBLIND_STRATEGY_COLORS);
    const manifest = useSimData<{ schemaVersion: number; snapshots: Snapshot[] }>(
        simDataApiUrl('/api/simdata/manifest'), undefined, `${DATA_ROOT}/manifest.json`,
    );
    const snapshots = useMemo(() => latestSnapshots ?? (manifest.data?.schemaVersion === 1
        ? newestSimDataSnapshots(manifest.data.snapshots.map(normalizeRaceConditionMetadata))
        : []), [latestSnapshots, manifest.data]);

    const requestedSnapshotId = params.get('snapshot') ?? params.get('cm');
    const urlMatchedSnapshot = useMemo(() => {
        if (!requestedSnapshotId || !snapshots.length) return undefined;
        return snapshots.find(s => s.snapshotId === requestedSnapshotId || s.cmId.toLowerCase() === requestedSnapshotId.toLowerCase());
    }, [requestedSnapshotId, snapshots]);

    const snapshot = selectedSnapshot ?? urlMatchedSnapshot ?? snapshots[0];
    useEffect(() => {
        if (!selectedSnapshot && snapshot) setSelectedSnapshot(snapshot);
    }, [selectedSnapshot, snapshot]);

    const chooseSnapshot = (next: Snapshot | undefined) => {
        if (!next) return;
        setSelectedSnapshot(next);
        setParams(previous => {
            const updated = new URLSearchParams(previous);
            if (snapshots[0] && next.snapshotId === snapshots[0].snapshotId) {
                updated.delete('snapshot');
                updated.delete('cm');
            } else {
                updated.set('snapshot', next.snapshotId);
                updated.delete('cm');
            }
            return updated;
        }, { replace: true });
    };

    useEffect(() => {
        const controller = new AbortController();
        let checking = false;
        const check = async () => {
            if (checking || controller.signal.aborted) return;
            checking = true;
            try {
                // Bypass both the in-memory result cache and the manifest's CDN TTL.
                const response = await fetch(simDataApiUrl(`/api/simdata/manifest?check=${Date.now()}`), { cache: 'no-store', signal: controller.signal });
                const fresh = await readSimDataResponse(response) as { schemaVersion: number; snapshots: Snapshot[] };
                if (!controller.signal.aborted && fresh.schemaVersion === 1 && Array.isArray(fresh.snapshots)) {
                    setLatestSnapshots(newestSimDataSnapshots(fresh.snapshots.map(normalizeRaceConditionMetadata)));
                }
            } catch { /* A failed background check must not disrupt the loaded page. */ }
            finally { checking = false; }
        };
        const onReturn = () => { if (document.visibilityState === 'visible') void check(); };
        const onFailure = () => { void check(); };
        const timer = window.setInterval(onReturn, 3 * 60_000);
        window.addEventListener('focus', onReturn);
        document.addEventListener('visibilitychange', onReturn);
        window.addEventListener(SNAPSHOT_CHECK_EVENT, onFailure);
        return () => {
            controller.abort(); window.clearInterval(timer);
            window.removeEventListener('focus', onReturn);
            document.removeEventListener('visibilitychange', onReturn);
            window.removeEventListener(SNAPSHOT_CHECK_EVENT, onFailure);
        };
    }, []);
    const replacement = replacementSnapshot(snapshot, snapshots);
    const selectorSnapshots = snapshot && !snapshots.some(item => item.snapshotId === snapshot.snapshotId) ? [snapshot, ...snapshots] : snapshots;
    const collectionLabel = snapshot?.meta.capturedThrough
        ? `Teams seen by ${new Date(`${snapshot.meta.capturedThrough}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })}`
        : `Teams seen ${snapshot?.meta.window ?? ''}`;
    return <main className="sim-page"><header className="sim-page-header-row">
        <div className="sim-page-summary">{snapshot ? <><strong>{snapshot.cmId === 'cm16-post' ? 'CM16' : snapshot.cmId.toUpperCase()}</strong>{' | '}{collectionLabel}{' | '}{number(snapshot.meta.evaluatedTeams)} teams</> : <strong>UmaLogs</strong>}</div>
        {snapshot && <div className="sim-dataset-selector"><label className="sim-dataset-label">Dataset:
            <select className="sim-dataset-select" value={snapshot.snapshotId} onChange={e => chooseSnapshot(selectorSnapshots.find(item => item.snapshotId === e.target.value))}>{selectorSnapshots.map(s => <option key={s.snapshotId} value={s.snapshotId}>{s.cmId.replace(/-post$/i, '').toUpperCase()} - {s.meta.course.replace(/^CM\d+(?:-[^\s]+)?\s*[\u00b7-]\s*/i, '')}</option>)}</select>
        </label></div>}
        <StrategyPaletteControls onColorChange={setStrategyColor} onResetColors={resetStrategyColors} hasCustomColors={hasCustomColors} colorblindMode={colorblindMode} onToggle={() => setColorblindMode(value => !value)} strategyColors={strategyColors} strategyOrder={STRATEGY_DISPLAY_ORDER} strategyNames={STRATEGY_NAMES} />
    </header>
        {replacement && <div className="sim-snapshot-update" role="status">
            <span>New {snapshot!.cmId === 'cm16-post' ? 'CM16' : snapshot!.cmId.toUpperCase()} results are available. You are still viewing the previous snapshot.</span>
            <button type="button" className="sim-other-teams-button" onClick={() => chooseSnapshot(replacement)}>Update to latest snapshot</button>
            <small>Your current tab, team filters, and Lobby Builder draft will be kept.</small>
        </div>}
        <StrategyPaletteProvider colors={strategyColors}>
            {!manifest.data ? <Loading error={manifest.error} retry={manifest.retry} /> : !snapshot ? <div className="sim-empty" role="alert">No simulation results have been published yet.</div> : <Results key={snapshot.cmId} snapshot={snapshot} />}
        </StrategyPaletteProvider>
    </main>;
}
