import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readSimDataResponse, SNAPSHOT_CHECK_EVENT, SNAPSHOT_UPDATE_MESSAGE } from './snapshotRefresh';
import UMDatabaseWrapper from '../../data/UMDatabaseWrapper';
import SkillAnalysis from '../MultiRacePage/components/SkillAnalysis';
import '../MultiRacePage/MultiRacePage.css';
import type { GroupSkillDetailPayload } from '../../features/umalogs/model/skillCache';
import { DATA_ROOT, simDataApiUrl, useSimData } from './data';
import { Loading } from './components';
import type { Snapshot } from './types';
import { adaptDetail, adaptOverview, applySkillDetailTiming, styles, type Overview, type Detail } from './capturedSkillAdapter';

const emptyActivations = new Map();
const emptyDetails = new Map<number, GroupSkillDetailPayload>();
const detailCache = new Map<string, GroupSkillDetailPayload>();
const strategyStats = styles.map(s => ({ strategy: s.id, strategyName: s.name, totalRaces: NaN, wins: NaN, top3Finishes: NaN, avgFinishPosition: NaN, winningCharacters: [], saturation: [] }));

export default function CapturedSkillPreview({ snapshot }: { snapshot: Snapshot }) {
    const base = `/api/simdata/snapshots/${encodeURIComponent(snapshot.snapshotId)}/skills`;
    const result = useSimData<Overview>(simDataApiUrl(`${base}/overview?counts=builds-v2`), snapshot.snapshotId, `${DATA_ROOT}/${snapshot.snapshotId}/skills/overview.json.gz`);
    return result.data ? <SkillData key={snapshot.snapshotId} data={result.data} base={base} snapshotId={snapshot.snapshotId} /> : <Loading error={result.error} retry={result.retry} />;
}

function SkillData({ data, base, snapshotId }: { data: Overview; base: string; snapshotId: string }) {
    const [details, setDetails] = useState<Map<number, GroupSkillDetailPayload>>(() => {
        const initial = new Map<number, GroupSkillDetailPayload>();
        const prefix = `${snapshotId}:`;
        for (const [key, value] of detailCache.entries()) {
            if (key.startsWith(prefix)) initial.set(Number(key.slice(prefix.length)), value);
        }
        return initial;
    });
    const [loading, setLoading] = useState(new Set<number>());
    const [errors, setErrors] = useState(new Map<number, string>());
    const requests = useRef(new Map<number, AbortController>());
    const attempted = useRef(new Set<number>(details.keys()));
    useEffect(() => () => { requests.current.forEach(c => c.abort()); }, []);

    const load = useCallback((id: number) => {
        const cacheKey = `${snapshotId}:${id}`;
        const cached = detailCache.get(cacheKey);
        if (cached) {
            setDetails(previous => previous.has(id) ? previous : new Map(previous).set(id, cached));
            return;
        }
        if (attempted.current.has(id)) return;
        attempted.current.add(id);
        const controller = new AbortController(); requests.current.set(id, controller);
        setLoading(previous => new Set(previous).add(id));
        (async () => {
            let response = await fetch(simDataApiUrl(`${base}/details/${id}`), { signal: controller.signal });
            const missing = response.status === 404;
            if (!response.ok) response = await fetch(`${DATA_ROOT}/${snapshotId}/skills/details/${id}.json.gz`, { signal: controller.signal });
            let payload: unknown;
            try { payload = await readSimDataResponse(response); }
            catch (error) {
                if (missing && !controller.signal.aborted) {
                    window.dispatchEvent(new Event(SNAPSHOT_CHECK_EVENT));
                    throw new Error(SNAPSHOT_UPDATE_MESSAGE);
                }
                throw error;
            }
            const detail = adaptDetail(payload as Detail, data, id, sid => UMDatabaseWrapper.skillNameWithEnglishFallback(sid));
            detailCache.set(cacheKey, detail);
            if (!controller.signal.aborted) setDetails(previous => new Map(previous).set(id, detail));
        })().catch(error => {
            if (!controller.signal.aborted) setErrors(previous => new Map(previous).set(id, String(error.message ?? error)));
        }).finally(() => {
            requests.current.delete(id);
            if (!controller.signal.aborted) setLoading(previous => { const next = new Set(previous); next.delete(id); return next; });
        });
    }, [base, data, snapshotId]);

    const baseAdapted = useMemo(
        () => adaptOverview(data, emptyDetails, id => UMDatabaseWrapper.skillNameWithEnglishFallback(id)),
        [data],
    );

    const skillStats = useMemo(
        () => applySkillDetailTiming(baseAdapted.stats, details, data.courseDistance),
        [baseAdapted.stats, details, data.courseDistance],
    );

    return <section className="skill-analysis-section">
        <h4 className="section-heading">Skill Analysis</h4>
        {[...errors].map(([id, message]) => <p key={id} className="text-warning">{message} <button className="btn btn-sm btn-secondary" onClick={() => { attempted.current.delete(id); setErrors(previous => { const next = new Map(previous); next.delete(id); return next; }); load(id); }}>Retry skill details</button></p>)}
        <SkillAnalysis simulationCountLabel="Umas" skillStats={skillStats} skillActivations={emptyActivations} avgRaceDistance={data.courseDistance} characterStats={[]} strategyStats={strategyStats} ownCharas={[]} lazySkillDetails={details} onLoadLazySkillDetail={load} lazySkillDetailLoadingIds={loading} simulationPlayerCounts={baseAdapted.builds} simulationBuildPopulation={baseAdapted.buildPopulation} showStrategyProcRates enableActivationSortCycle />
    </section>;
}
