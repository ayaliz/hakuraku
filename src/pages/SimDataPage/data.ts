import { useEffect, useState } from 'react';
import { readSimDataResponse, SNAPSHOT_CHECK_EVENT, SNAPSHOT_UPDATE_MESSAGE } from './snapshotRefresh';
import { expandPerformerIndex } from './serialization';

export const DATA_ROOT = `${import.meta.env.BASE_URL}data/simdata`;
const rawApiBase = (import.meta.env.VITE_SIMDATA_API_BASE ?? "").trim();
export const SIMDATA_API_BASE = rawApiBase === "same-origin" ? "" : rawApiBase.replace(/\/$/, "");
export const simDataApiUrl = (path: string) => `${SIMDATA_API_BASE}${path}`;
const cache = new Map<string, unknown>();
const inflight = new Map<string, Promise<unknown>>();

function fetchSimData<T>(url: string, snapshotId?: string, fallbackUrl?: string): Promise<T> {
    if (cache.has(url)) return Promise.resolve(cache.get(url) as T);
    const existing = inflight.get(url);
    if (existing) return existing as Promise<T>;
    const promise = (async () => {
        let lastError: unknown;
        let snapshotMissing = false;
        for (const candidate of [url, fallbackUrl].filter((value): value is string => Boolean(value))) {
            try {
                const response = await fetch(candidate);
                if (candidate === url && snapshotId && response.status === 404) snapshotMissing = true;
                let data = await readSimDataResponse(response) as any;
                if (snapshotId && data.snapshotId !== snapshotId) {
                    throw new Error('These results belong to a different snapshot. Reload the page.');
                }
                if ((data.format === 2 || data.format === 3) && Array.isArray(data.builds) && Array.isArray(data.teams)) {
                    data = expandPerformerIndex(data);
                }
                cache.set(url, data);
                return data as T;
            } catch (error) {
                lastError = error;
            }
        }
        if (snapshotMissing) {
            window.dispatchEvent(new Event(SNAPSHOT_CHECK_EVENT));
            throw new Error(SNAPSHOT_UPDATE_MESSAGE);
        }
        throw lastError;
    })().finally(() => {
        inflight.delete(url);
    });
    inflight.set(url, promise);
    return promise;
}

export function prefetchSimData(url: string | null, snapshotId?: string, fallbackUrl?: string) {
    if (!url || cache.has(url) || inflight.has(url)) return;
    fetchSimData(url, snapshotId, fallbackUrl).catch(() => { /* Prefetch errors are handled if/when mounted. */ });
}

export function useSimData<T>(url: string | null, snapshotId?: string, fallbackUrl?: string) {
    const cached = url && cache.has(url) ? cache.get(url) as T : undefined;
    const [result, setResult] = useState<{ url: string | null; data?: T; error?: string }>(() => (
        cached !== undefined ? { url, data: cached } : { url: null }
    ));
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        if (!url) return;
        if (cache.has(url)) {
            setResult({ url, data: cache.get(url) as T });
            return;
        }
        let cancelled = false;
        setResult({ url });
        fetchSimData<T>(url, snapshotId, fallbackUrl).then(data => {
            if (!cancelled) setResult({ url, data });
        }).catch(error => {
            if (!cancelled) {
                setResult({ url, error: error instanceof Error ? error.message : 'Could not load the results.' });
            }
        });
        return () => { cancelled = true; };
    }, [url, snapshotId, fallbackUrl, attempt]);
    return {
        data: cached !== undefined ? cached : (result.url === url ? result.data : undefined),
        error: cached !== undefined ? undefined : (result.url === url ? result.error : undefined),
        retry: () => setAttempt(value => value + 1),
    };
}
