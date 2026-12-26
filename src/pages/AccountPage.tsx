import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Card, Form, Modal, Spinner } from "react-bootstrap";
import { Link, Navigate, useLocation } from "react-router-dom";

import { useAuth } from "../auth/AuthContext";
import { fetchAccountJson } from "../auth/accountRequest";
import PaginationControls from "../components/PaginationControls";
import type {
    AccountSharedRaceSummary,
    AccountSharedRacesResponse,
    AccountHorseActVerificationStartResponse,
    AccountHorseActVerificationStatusResponse,
    AccountVeteranSnapshotSummary,
    AuthDeleteAccountRequest,
    AuthMessageResponse,
} from "../auth/authShared";
import { getCharaIcon } from "./MultiRacePage/components/WinDistributionCharts/utils";
import { STRATEGY_COLORS } from "./MultiRacePage/components/WinDistributionCharts/constants";
import { getRankIcon } from "../components/RaceDataPresenter/components/CharaList/rankUtils";
import { fromRaceHorseData } from "../data/TrainedCharaData";
import "./AuthPage.css";
import "./AccountPage.css";
import AccountTeams from "./AccountTeams";

const ACCOUNT_LIST_PAGE_SIZE = 20;

type LineupHorse = {
    charaId: number;
    cardId: number;
    strategy: number;
    teamId: number;
    rankScore: number;
};

function parseLineupFromPayload(data: unknown): LineupHorse[] {
    if (!data || typeof data !== "object") return [];
    const raw = (data as Record<string, unknown>).raceHorseInfo;
    if (!raw) return [];
    let horses: unknown[];
    try {
        horses = typeof raw === "string" ? (JSON.parse(raw) as unknown[]) : (raw as unknown[]);
        if (!Array.isArray(horses)) return [];
    } catch {
        return [];
    }
    return horses
        .map((h: unknown) => {
            if (!h || typeof h !== "object") return null;
            const horse = h as Record<string, unknown>;
            const charaId = Number(horse.chara_id ?? horse.charaId ?? 0);
            const cardId = Number(horse.card_id ?? horse.cardId ?? 0);
            const strategy = Number(horse.running_style ?? horse.strategy ?? horse.runningStyle ?? 0);
            const teamId = Number(horse.team_id ?? horse.teamId ?? 0);
            const { rankScore } = fromRaceHorseData(horse);
            return charaId > 0 ? { charaId, cardId, strategy, teamId, rankScore } : null;
        })
        .filter((h): h is LineupHorse => h !== null);
}

function SharedRaceLineup({ shareKey }: { shareKey: string }) {
    const [horses, setHorses] = useState<LineupHorse[] | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        fetch(`/api/share/${encodeURIComponent(shareKey)}`, { credentials: "same-origin" })
            .then((res) => (res.ok ? res.json() : null))
            .then((data: unknown) => {
                if (!cancelled) {
                    setHorses(parseLineupFromPayload(data));
                    setLoading(false);
                }
            })
            .catch(() => {
                if (!cancelled) setLoading(false);
            });
        return () => { cancelled = true; };
    }, [shareKey]);

    if (loading) {
        return (
            <div className="account-race-lineup account-race-lineup--loading">
                {Array.from({ length: 9 }).map((_, i) => (
                    <div key={i} className="account-race-lineup-skeleton" />
                ))}
            </div>
        );
    }

    if (!horses || horses.length === 0) return null;

    const teamMap = new Map<number, LineupHorse[]>();
    for (const horse of horses) {
        const bucket = teamMap.get(horse.teamId) ?? [];
        bucket.push(horse);
        teamMap.set(horse.teamId, bucket);
    }
    const teams = [...teamMap.entries()].sort(([a], [b]) => a - b);

    return (
        <div className="account-race-lineup" aria-label="Race teams">
            {teams.map(([teamId, members], teamIndex) => (
                <span key={teamId} className="account-race-lineup-team-wrap">
                    {teamIndex > 0 && <span className="account-race-lineup-sep">|</span>}
                    <span className="account-race-lineup-team">
                        {members.map((horse, i) => {
                            const icon = getCharaIcon(`${horse.charaId}_${horse.cardId}`);
                            const color = STRATEGY_COLORS[horse.strategy] ?? "#718096";
                            return (
                                <span
                                    key={i}
                                    className="account-race-lineup-member"
                                    style={{ "--lineup-style-color": color } as React.CSSProperties}
                                >
                                    <span className="account-race-lineup-frame">
                                        {icon ? (
                                            <img
                                                src={icon}
                                                alt=""
                                                className="account-race-lineup-img"
                                                onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                                            />
                                        ) : (
                                            <span className="account-race-lineup-fallback">{horse.cardId}</span>
                                        )}
                                    </span>
                                    <span
                                        className="account-race-lineup-rank"
                                        title={horse.rankScore ? horse.rankScore.toLocaleString("en-US") : undefined}
                                    >
                                        {(() => {
                                            const rankInfo = getRankIcon(horse.rankScore);
                                            return rankInfo.icon ? (
                                                <img
                                                    src={rankInfo.icon}
                                                    alt={rankInfo.name}
                                                    className="account-race-lineup-rank-icon"
                                                />
                                            ) : null;
                                        })()}
                                    </span>
                                </span>
                            );
                        })}
                    </span>
                </span>
            ))}
        </div>
    );
}

async function readError(response: Response): Promise<string> {
    try {
        const payload = await response.json() as { error?: string };
        return payload.error ?? `HTTP ${response.status}`;
    } catch {
        return `HTTP ${response.status}`;
    }
}

function sanitizeVerificationErrorMessage(message: string | null): string | null {
    if (!message) {
        return null;
    }
    return /uma\.moe/i.test(message)
        ? "Game account verification failed. Please try again."
        : message;
}

export default function AccountPage() {
    const { loading, authenticated, user, logout } = useAuth();
    const location = useLocation();
    const sharedRacesSectionRef = useRef<HTMLDivElement | null>(null);
    const [message, setMessage] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [deletePassword, setDeletePassword] = useState("");
    const [deleteConfirm, setDeleteConfirm] = useState("");
    const [verificationLoading, setVerificationLoading] = useState(true);
    const [verificationBusy, setVerificationBusy] = useState(false);
    const [verificationError, setVerificationError] = useState<string | null>(null);
    const [verificationStatus, setVerificationStatus] = useState<AccountHorseActVerificationStatusResponse | null>(null);
    const [verificationSecret, setVerificationSecret] = useState<AccountHorseActVerificationStartResponse | null>(null);
    const [sharedRaceLoading, setSharedRaceLoading] = useState(true);
    const [sharedRaceError, setSharedRaceError] = useState<string | null>(null);
    const [sharedRaces, setSharedRaces] = useState<AccountSharedRaceSummary[]>([]);
    const [sharedRaceBusyKey, setSharedRaceBusyKey] = useState<string | null>(null);
    const [confirmDeleteShareKey, setConfirmDeleteShareKey] = useState<string | null>(null);
    const [copiedKey, setCopiedKey] = useState<string | null>(null);
    const [sharedRacesPage, setSharedRacesPage] = useState(1);
    const [dangerOpen, setDangerOpen] = useState(false);
    const [showHorseActInstructions, setShowHorseActInstructions] = useState(false);
    const verificationRequestVersionRef = useRef(0);
    const verificationGraceUntilRef = useRef(0);
    const redirectTarget = encodeURIComponent(location.pathname || "/account");
    const linkedGameAccount = verificationStatus?.linkedGameAccount ?? null;
    const veteranSnapshot: AccountVeteranSnapshotSummary = verificationStatus?.veteranSnapshot ?? {
        available: false,
        veteranCount: null,
        updatedAt: null,
    };
    const verificationStatusLabel = verificationStatus?.status ?? "not_started";

    useEffect(() => {
        if (!authenticated || !user) {
            setVerificationLoading(false);
            setVerificationStatus(null);
            setVerificationSecret(null);
            return;
        }

        let cancelled = false;
        let inFlight = false;
        const controller = new AbortController();
        const loadStatus = async (showSpinner: boolean) => {
            if (inFlight) return;
            inFlight = true;
            const requestVersion = ++verificationRequestVersionRef.current;
            if (showSpinner) {
                setVerificationLoading(true);
            }
            try {
                const payload = await fetchAccountJson<AccountHorseActVerificationStatusResponse>("/api/account/horseact-verification/status", controller.signal);
                if (cancelled || requestVersion !== verificationRequestVersionRef.current) {
                    return;
                }
                if (!cancelled && requestVersion === verificationRequestVersionRef.current) {
                    setVerificationStatus(payload);
                    setVerificationError(sanitizeVerificationErrorMessage(payload.lastError));
                    if (["verified", "cancelled", "expired", "failed"].includes(payload.status)) {
                        setVerificationSecret(null);
                    }
                }
            } catch (fetchError) {
                if (!cancelled && requestVersion === verificationRequestVersionRef.current) {
                    setVerificationError(fetchError instanceof Error ? fetchError.message : String(fetchError));
                }
            } finally {
                inFlight = false;
                if (!cancelled && requestVersion === verificationRequestVersionRef.current) {
                    setVerificationLoading(false);
                }
            }
        };

        let intervalId: number | null = null;
        let initialTimeoutId: number | null = null;
        const isPending = verificationStatus?.status === "pending";
        const graceDelayMs = isPending
            ? Math.max(0, verificationGraceUntilRef.current - Date.now())
            : 0;

        if (graceDelayMs > 0) {
            setVerificationLoading(false);
            initialTimeoutId = window.setTimeout(() => {
                if (cancelled) return;
                void loadStatus(true);
                intervalId = window.setInterval(() => {
                    void loadStatus(false);
                }, 5000);
            }, graceDelayMs);
        } else {
            void loadStatus(true);
            if (isPending) {
                intervalId = window.setInterval(() => {
                    void loadStatus(false);
                }, 5000);
            }
        }

        return () => {
            cancelled = true;
            controller.abort();
            if (initialTimeoutId !== null) {
                window.clearTimeout(initialTimeoutId);
            }
            if (intervalId !== null) {
                window.clearInterval(intervalId);
            }
        };
    }, [authenticated, user?.id, verificationStatus?.status]);

    useEffect(() => {
        setSharedRacesPage(1);
    }, [sharedRaces]);

    useEffect(() => {
        if (!authenticated || !user) {
            setSharedRaceLoading(false);
            setSharedRaceError(null);
            setSharedRaces([]);
            return;
        }

        let cancelled = false;
        setSharedRaceLoading(true);
        setSharedRaceError(null);

        void (async () => {
            try {
                const response = await fetch("/api/account/shared-races", {
                    credentials: "same-origin",
                });
                if (cancelled) return;
                if (!response.ok) {
                    setSharedRaceError(await readError(response));
                    return;
                }
                const payload = await response.json() as AccountSharedRacesResponse;
                if (!cancelled) {
                    setSharedRaces(payload.races);
                }
            } catch (fetchError) {
                if (!cancelled) {
                    setSharedRaceError(fetchError instanceof Error ? fetchError.message : String(fetchError));
                }
            } finally {
                if (!cancelled) {
                    setSharedRaceLoading(false);
                }
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [authenticated, user?.id]);


    const pagedSharedRaces = useMemo(() => {
        const start = (sharedRacesPage - 1) * ACCOUNT_LIST_PAGE_SIZE;
        return sharedRaces.slice(start, start + ACCOUNT_LIST_PAGE_SIZE);
    }, [sharedRaces, sharedRacesPage]);

    if (!loading && !authenticated) {
        return <Navigate to={`/auth?mode=login&redirect=${redirectTarget}`} replace />;
    }

    if (loading || !user) {
        return (
            <div className="auth-shell">
                <div className="auth-panel d-flex align-items-center gap-3">
                    <Spinner animation="border" size="sm" />
                    <span>Loading account...</span>
                </div>
            </div>
        );
    }

    const setSharedRacesPageAndScroll = (page: number) => {
        setSharedRacesPage(page);
        requestAnimationFrame(() => {
            sharedRacesSectionRef.current?.scrollIntoView({ block: "start", behavior: "auto" });
        });
    };

    const resendVerification = async () => {
        setBusy(true);
        setMessage(null);
        setError(null);
        try {
            const response = await fetch("/api/auth/resend-verification", {
                method: "POST",
                credentials: "same-origin",
                headers: {
                    "Content-Type": "application/json",
                },
                body: "{}",
            });
            if (!response.ok) {
                setError(await readError(response));
                return;
            }
            const payload = await response.json() as AuthMessageResponse;
            setMessage(payload.message);
        } finally {
            setBusy(false);
        }
    };

    const handleLogout = async () => {
        setBusy(true);
        await logout();
        setBusy(false);
    };

    const deleteSharedRace = async (shareKey: string) => {
        setSharedRaceBusyKey(shareKey);
        setSharedRaceError(null);
        setMessage(null);
        try {
            const response = await fetch(`/api/account/shared-races/${encodeURIComponent(shareKey)}`, {
                method: "DELETE",
                credentials: "same-origin",
            });
            if (!response.ok) {
                setSharedRaceError(await readError(response));
                return;
            }
            setSharedRaces((previous) => previous.filter((entry) => entry.shareKey !== shareKey));
            setMessage("Shared race deleted.");
        } finally {
            setSharedRaceBusyKey(null);
        }
    };

    const deleteAccount = async (event: React.FormEvent) => {
        event.preventDefault();
        setBusy(true);
        setMessage(null);
        setError(null);
        try {
            if (deleteConfirm !== "DELETE") {
                setError("Type DELETE in all caps to confirm account deletion.");
                return;
            }
            const response = await fetch("/api/auth/delete-account", {
                method: "POST",
                credentials: "same-origin",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    password: deletePassword,
                } satisfies AuthDeleteAccountRequest),
            });
            if (!response.ok) {
                setError(await readError(response));
                return;
            }
            await logout();
            setMessage("Your account has been deleted.");
        } finally {
            setBusy(false);
        }
    };

    const refreshVerificationStatus = async () => {
        const requestVersion = ++verificationRequestVersionRef.current;
        setVerificationBusy(true);
        setVerificationError(null);
        try {
            const payload = await fetchAccountJson<AccountHorseActVerificationStatusResponse>("/api/account/horseact-verification/status");
            if (requestVersion !== verificationRequestVersionRef.current) {
                return;
            }
            setVerificationStatus(payload);
            setVerificationError(sanitizeVerificationErrorMessage(payload.lastError));
            if (["verified", "cancelled", "expired", "failed"].includes(payload.status)) {
                setVerificationSecret(null);
            }
        } catch (error) {
            if (requestVersion === verificationRequestVersionRef.current) {
                setVerificationError(error instanceof Error ? error.message : String(error));
            }
        } finally {
            setVerificationBusy(false);
            setVerificationLoading(false);
        }
    };

    const startVerification = async () => {
        setVerificationBusy(true);
        setVerificationError(null);
        verificationRequestVersionRef.current += 1;
        setVerificationSecret(null);
        try {
            const response = await fetch("/api/account/horseact-verification/start", {
                method: "POST",
                credentials: "same-origin",
            });
            if (!response.ok) {
                setVerificationError(await readError(response));
                return;
            }
            const payload = await response.json() as AccountHorseActVerificationStartResponse;
            setVerificationSecret(payload);
            verificationGraceUntilRef.current = Date.now() + 5000;
            setVerificationStatus((previous) => ({
                ok: true,
                status: "pending",
                expiresAt: payload.expiresAt,
                verificationId: payload.verificationId,
                lastError: null,
                linkedGameAccount: previous?.linkedGameAccount ?? null,
                veteranSnapshot: previous?.veteranSnapshot ?? {
                    available: false,
                    veteranCount: null,
                    updatedAt: null,
                },
            }));
        } finally {
            setVerificationBusy(false);
        }
    };

    const revealHorseActCredentials = async () => {
        if (verificationSecret && linkedGameAccount && verificationStatusLabel !== "pending") {
            setVerificationSecret(null);
            setVerificationError(null);
            setMessage(null);
            return;
        }
        setVerificationBusy(true);
        setVerificationError(null);
        setMessage(null);
        try {
            const response = await fetch("/api/account/horseact-verification/credentials", {
                method: "POST",
                credentials: "same-origin",
            });
            if (!response.ok) {
                setVerificationError(await readError(response));
                return;
            }
            const payload = await response.json() as AccountHorseActVerificationStartResponse;
            setVerificationSecret(payload);
        } finally {
            setVerificationBusy(false);
        }
    };

    const cancelVerification = async () => {
        setVerificationBusy(true);
        setVerificationError(null);
        verificationRequestVersionRef.current += 1;
        try {
            const response = await fetch("/api/account/horseact-verification/cancel", {
                method: "POST",
                credentials: "same-origin",
            });
            if (!response.ok) {
                setVerificationError(await readError(response));
                return;
            }
            setVerificationSecret(null);
            await refreshVerificationStatus();
        } finally {
            setVerificationBusy(false);
        }
    };

    return (
        <div className="auth-shell">
            {error ? <Alert variant="danger" className="mb-3">{error}</Alert> : null}
            {message ? <Alert variant="success" className="mb-3">{message}</Alert> : null}
            <div className="auth-grid">
                <Card className="auth-panel">
                    <Card.Body>
                        <h1>Your account</h1>
                        <div className="auth-summary-row">
                            <div className="auth-summary-label">Account name</div>
                            <div className="auth-summary-value">{user.accountName}</div>
                        </div>
                        <div className="auth-summary-row">
                            <div className="auth-summary-label">Email</div>
                            <div className="auth-summary-value">{user.email}</div>
                        </div>
                        <div className="auth-summary-row">
                            <div className="auth-summary-label">Email verified</div>
                            <div className="auth-summary-value">
                                {user.emailVerified
                                    ? <span className="account-badge account-badge--ok">Verified</span>
                                    : <span className="account-badge account-badge--warn">Unverified</span>}
                            </div>
                        </div>
                        <div className="auth-summary-row">
                            <div className="auth-summary-label">Member since</div>
                            <div className="auth-summary-value">{new Date(user.createdAt).toLocaleString("en-US")}</div>
                        </div>
                        <div className="d-flex gap-2 flex-wrap mt-4">
                            {!user.emailVerified ? (
                                <Button disabled={busy} onClick={() => void resendVerification()}>
                                    Resend verification email
                                </Button>
                            ) : null}
                            {veteranSnapshot.available ? (
                                <Link to="/veterans?mine=1" className="btn account-secondary-btn">
                                    Open my veterans
                                </Link>
                            ) : null}
                            <Button variant="outline-secondary" disabled={busy} onClick={() => void handleLogout()}>
                                Log out
                            </Button>
                        </div>

                        <div className="account-danger-section">
                            <button
                                type="button"
                                className="account-danger-toggle"
                                onClick={() => setDangerOpen((o) => !o)}
                                aria-expanded={dangerOpen}
                            >
                                <span>Delete account</span>
                                <svg
                                    className={`account-danger-caret${dangerOpen ? " is-open" : ""}`}
                                    width="12"
                                    height="12"
                                    viewBox="0 0 12 12"
                                    fill="none"
                                    aria-hidden="true"
                                >
                                    <path d="M2.5 4.25L6 7.75L9.5 4.25" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                                </svg>
                            </button>
                            {dangerOpen && (
                                <div className="account-danger-body">
                                    <p className="text-secondary mb-3 account-danger-note">
                                        This permanently deletes your account, active sessions, linked game account, veteran snapshots, and shared races. This cannot be undone.
                                    </p>
                                    <Form onSubmit={deleteAccount}>
                                        <Form.Group className="mb-3">
                                            <Form.Label>Current password</Form.Label>
                                            <Form.Control
                                                type="password"
                                                autoComplete="current-password"
                                                value={deletePassword}
                                                onChange={(event) => setDeletePassword(event.target.value)}
                                                required
                                            />
                                        </Form.Group>
                                        <Form.Group className="mb-4">
                                            <Form.Label>Type DELETE to confirm</Form.Label>
                                            <Form.Control
                                                type="text"
                                                value={deleteConfirm}
                                                onChange={(event) => setDeleteConfirm(event.target.value)}
                                                required
                                            />
                                        </Form.Group>
                                        <Button type="submit" variant="outline-danger" disabled={busy}>
                                            Permanently delete account
                                        </Button>
                                    </Form>
                                </div>
                            )}
                        </div>
                    </Card.Body>
                </Card>

                <Card className="auth-panel">
                    <Card.Body>
                        <div className="d-flex align-items-center justify-content-between gap-3 flex-wrap mb-3">
                            <h2 className="mb-0">Game account verification</h2>
                            <Button className="account-secondary-btn" onClick={() => setShowHorseActInstructions(true)}>
                                Instructions
                            </Button>
                        </div>
                        {verificationError ? <Alert variant="danger">{verificationError} <Button size="sm" variant="outline-secondary" disabled={verificationBusy} onClick={() => void refreshVerificationStatus()}>Retry</Button></Alert> : null}
                        {verificationStatusLabel === "pending" && verificationStatus?.expiresAt ? (
                            <Alert variant="info">
                                Verification is pending until {new Date(verificationStatus.expiresAt).toLocaleString("en-US")}.
                            </Alert>
                        ) : null}
                        {verificationStatusLabel === "expired" ? (
                            <Alert variant="warning">
                                Your previous verification key expired. Start a fresh verification to continue.
                            </Alert>
                        ) : null}
                        {verificationStatusLabel === "cancelled" ? (
                            <Alert variant="secondary">
                                The previous verification was cancelled.
                            </Alert>
                        ) : null}
                        {verificationLoading ? (
                            <div className="d-flex align-items-center gap-2 text-secondary mb-3">
                                <Spinner animation="border" size="sm" />
                                <span>Loading verification status...</span>
                            </div>
                        ) : null}
                        {linkedGameAccount ? (
                            <div className="auth-result-panel mb-4">
                                <div className="auth-summary-row">
                                    <div className="auth-summary-label">Linked player name</div>
                                    <div className="auth-summary-value">{linkedGameAccount.playerName ?? "Unknown"}</div>
                                </div>
                                <div className="auth-summary-row">
                                    <div className="auth-summary-label">Viewer ID</div>
                                    <div className="auth-summary-value">{linkedGameAccount.viewerId}</div>
                                </div>
                                <div className="auth-summary-row">
                                    <div className="auth-summary-label">Verified</div>
                                    <div className="auth-summary-value">{new Date(linkedGameAccount.verifiedAt).toLocaleString("en-US")}</div>
                                </div>
                                <div className="auth-summary-row">
                                    <div className="auth-summary-label">Veteran snapshot</div>
                                    <div className="auth-summary-value">
                                        {veteranSnapshot.available && veteranSnapshot.veteranCount !== null
                                            ? `${veteranSnapshot.veteranCount.toLocaleString("en-US")} veterans`
                                            : "Not synced yet"}
                                    </div>
                                </div>
                                {veteranSnapshot.available && veteranSnapshot.updatedAt ? (
                                    <div className="auth-summary-row">
                                        <div className="auth-summary-label">Snapshot updated</div>
                                        <div className="auth-summary-value">{new Date(veteranSnapshot.updatedAt).toLocaleString("en-US")}</div>
                                    </div>
                                ) : null}
                            </div>
                        ) : null}
                        <div className="d-flex gap-2 flex-wrap mb-3">
                            <Button disabled={verificationBusy || verificationLoading || !verificationStatus} onClick={() => void startVerification()}>
                                {verificationBusy ? "Working..." : linkedGameAccount ? "Link different account" : "Start horseACT verification"}
                            </Button>
                            {linkedGameAccount && verificationStatusLabel !== "pending" ? (
                                <Button className="account-secondary-btn" disabled={verificationBusy} onClick={() => void revealHorseActCredentials()}>
                                    {verificationSecret ? "Hide API key" : "View API key"}
                                </Button>
                            ) : null}
                            {verificationStatusLabel === "pending" ? (
                                <Button variant="outline-secondary" disabled={verificationBusy} onClick={() => void cancelVerification()}>
                                    Cancel pending verification
                                </Button>
                            ) : null}
                        </div>
                        {verificationSecret ? (
                            <div className="auth-code-panel">
                                <div className="auth-inline-note mb-3">
                                    {linkedGameAccount && verificationStatusLabel !== "pending"
                                        ? "These are the current horseACT credentials for your linked account."
                                        : "These credentials are shown once. If you lose them, just start a fresh verification."}
                                </div>
                                <Form.Group className="mb-3">
                                    <Form.Label>horseACT server URL</Form.Label>
                                    <div className="d-flex gap-2">
                                        <Form.Control readOnly value={verificationSecret.serverUrl} className="auth-mono-value" />
                                        <Button
                                            variant="outline-secondary"
                                            size="sm"
                                            onClick={() => {
                                                void navigator.clipboard.writeText(verificationSecret.serverUrl);
                                                setCopiedKey("serverUrl");
                                                setTimeout(() => setCopiedKey(prev => prev === "serverUrl" ? null : prev), 2000);
                                            }}
                                        >
                                            {copiedKey === "serverUrl" ? "Copied!" : "Copy"}
                                        </Button>
                                    </div>
                                </Form.Group>
                                <Form.Group className="mb-3">
                                    <Form.Label>horseACT API key</Form.Label>
                                    <div className="d-flex gap-2">
                                        <Form.Control readOnly value={verificationSecret.apiKey} className="auth-mono-value" />
                                        <Button
                                            variant="outline-secondary"
                                            size="sm"
                                            onClick={() => {
                                                void navigator.clipboard.writeText(verificationSecret.apiKey);
                                                setCopiedKey("apiKey");
                                                setTimeout(() => setCopiedKey(prev => prev === "apiKey" ? null : prev), 2000);
                                            }}
                                        >
                                            {copiedKey === "apiKey" ? "Copied!" : "Copy"}
                                        </Button>
                                    </div>
                                </Form.Group>
                                {verificationStatusLabel === "pending" ? (
                                    <div className="auth-inline-note mb-3">
                                        Expires at {new Date(verificationSecret.expiresAt).toLocaleString("en-US")}.
                                    </div>
                                ) : null}
                                {verificationStatusLabel === "pending" ? (
                                    <ol className="auth-help-list auth-instruction-list">
                                        <li>Open your <code>horseACTConfig.json</code> file.</li>
                                        <li>Set <code>serverUrl</code> to the URL above.</li>
                                        <li>Set <code>apiKey</code> to the key above.</li>
                                        <li>If you changed either value, restart the game or plugin so horseACT fetches the new config.</li>
                                        <li>Open your veteran list in-game to trigger a sync.</li>
                                        <li>Once horseACT sends that roster, this page will update automatically.</li>
                                    </ol>
                                ) : null}
                            </div>
                        ) : null}
                    </Card.Body>
                </Card>
            </div>

            {verificationStatus && <AccountTeams key={`${user.id}:${linkedGameAccount?.viewerId ?? "unlinked"}`} linked={Boolean(linkedGameAccount)} />}

            <Card className="auth-panel mt-4">
                <Card.Body>
                    <div ref={sharedRacesSectionRef} className="account-section-header">
                        <div>
                            <h2>Saved shared races</h2>
                            <p className="text-secondary mb-3">
                                Races you share while logged in stay here until you delete them.
                            </p>
                        </div>
                        {sharedRaces.length > ACCOUNT_LIST_PAGE_SIZE && (
                            <PaginationControls
                                currentPage={sharedRacesPage}
                                totalItems={sharedRaces.length}
                                pageSize={ACCOUNT_LIST_PAGE_SIZE}
                                showSummary={false}
                                className="pagination-controls--header pagination-controls--compact"
                                onPageChange={setSharedRacesPageAndScroll}
                            />
                        )}
                    </div>
                    {sharedRaceError ? <Alert variant="danger">{sharedRaceError}</Alert> : null}
                    {sharedRaceLoading ? (
                        <div className="d-flex align-items-center gap-2 text-secondary">
                            <Spinner animation="border" size="sm" />
                            <span>Loading shared races...</span>
                        </div>
                    ) : sharedRaces.length === 0 ? (
                        <div className="text-secondary">
                            No saved shared races yet.
                        </div>
                    ) : (
                        <div className="d-flex flex-column gap-3">
                            {pagedSharedRaces.map((entry) => (
                                <div key={entry.shareKey} className="account-race-card">
                                    <div className="account-race-card-head">
                                        <span className="account-race-card-label">Shared race</span>
                                        <span className="account-race-card-date">
                                            {new Date(entry.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                                        </span>
                                    </div>
                                    <SharedRaceLineup shareKey={entry.shareKey} />
                                    <div className="account-race-card-footer">
                                        <span className="account-race-card-meta">
                                            {entry.lastAccessedAt
                                                ? <>Last opened {new Date(entry.lastAccessedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</>
                                                : "Not opened yet"}
                                        </span>
                                        <span className="account-race-card-actions">
                                            <button
                                                className="account-race-action-btn"
                                                onClick={() => window.open(entry.shareUrl, "_blank", "noopener,noreferrer")}
                                                title="Open in new tab"
                                            >
                                                Open ↗
                                            </button>
                                            <button
                                                className="account-race-action-btn"
                                                onClick={() => {
                                                    void navigator.clipboard.writeText(entry.shareUrl);
                                                    setCopiedKey(entry.shareKey);
                                                    setTimeout(() => setCopiedKey(prev => prev === entry.shareKey ? null : prev), 2000);
                                                }}
                                                title="Copy share link"
                                            >
                                                {copiedKey === entry.shareKey ? "Copied!" : "Copy link"}
                                            </button>
                                            {confirmDeleteShareKey === entry.shareKey ? (
                                                <>
                                                    <button
                                                        className="account-race-action-btn account-race-action-btn--danger"
                                                        disabled={sharedRaceBusyKey === entry.shareKey}
                                                        onClick={() => {
                                                            setConfirmDeleteShareKey(null);
                                                            void deleteSharedRace(entry.shareKey);
                                                        }}
                                                    >
                                                        {sharedRaceBusyKey === entry.shareKey ? "Deleting…" : "Confirm delete"}
                                                    </button>
                                                    <button
                                                        className="account-race-action-btn"
                                                        onClick={() => setConfirmDeleteShareKey(null)}
                                                    >
                                                        Cancel
                                                    </button>
                                                </>
                                            ) : (
                                                <button
                                                    className="account-race-action-btn account-race-action-btn--danger"
                                                    disabled={sharedRaceBusyKey === entry.shareKey}
                                                    onClick={() => setConfirmDeleteShareKey(entry.shareKey)}
                                                >
                                                    Delete
                                                </button>
                                            )}
                                        </span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </Card.Body>
            </Card>

            <Modal show={showHorseActInstructions} onHide={() => setShowHorseActInstructions(false)} centered>
                <Modal.Header closeButton closeVariant="white">
                    <Modal.Title>horseACT instructions</Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    <ol className="auth-help-list auth-instruction-list mb-0">
                        <li>
                            Head to <a href="https://github.com/ayaliz/horseACT" target="_blank" rel="noreferrer">https://github.com/ayaliz/horseACT</a>.
                        </li>
                        <li>Follow the instructions there to install the plugin.</li>
                        <li>Open your <code>horseACTConfig.json</code> file.</li>
                        <li>Change the <code>serverUrl</code> and <code>apiKey</code> fields to the values provided on this page.</li>
                        <li>Restart the game.</li>
                        <li>Head to your veteran list to verify.</li>
                    </ol>
                </Modal.Body>
            </Modal>
        </div>
    );
}
