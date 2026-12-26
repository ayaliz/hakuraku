import assert from "node:assert/strict";
import test from "node:test";
import { fetchAccountJson } from "./accountRequest";

test("account reads preserve session credentials and disable browser caching", async t => {
    t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
        assert.equal(init.credentials, "same-origin");
        assert.equal(init.cache, "no-store");
        return Response.json({ ok: true });
    });
    assert.deepEqual(await fetchAccountJson("/api/account/teams"), { ok: true });
});

test("a stalled request times out instead of leaving account loading indefinitely", async t => {
    t.mock.method(globalThis, "fetch", (_url: unknown, init: RequestInit) => new Promise((_resolve, reject) => {
        init.signal!.addEventListener("abort", () => reject(init.signal!.reason), { once: true });
    }));
    await assert.rejects(fetchAccountJson("/api/account/horseact-verification/status", undefined, 5), /request timed out/);
});

test("timeout also covers a response whose JSON body never completes", async t => {
    t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => ({
        ok: true,
        json: () => new Promise((_resolve, reject) => {
            init.signal!.addEventListener("abort", () => reject(init.signal!.reason), { once: true });
        }),
    }));
    await assert.rejects(fetchAccountJson("/api/account/teams", undefined, 5), /request timed out/);
});

test("leaving the page cancels its request without turning cancellation into a timeout", async t => {
    t.mock.method(globalThis, "fetch", (_url: unknown, init: RequestInit) => new Promise((_resolve, reject) => {
        init.signal!.addEventListener("abort", () => reject(init.signal!.reason), { once: true });
    }));
    const controller = new AbortController();
    const request = fetchAccountJson("/api/account/teams", controller.signal);
    controller.abort();
    await assert.rejects(request, { name: "AbortError" });
});

test("account API errors remain visible to the caller", async t => {
    t.mock.method(globalThis, "fetch", async () => Response.json({ error: "Link a verified game account." }, { status: 409 }));
    await assert.rejects(fetchAccountJson("/api/account/teams"), /Link a verified game account/);
});
