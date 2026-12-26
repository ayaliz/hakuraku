import { useEffect, useRef, useState } from "react";
import "./VeteransPage/VeteransPage.css";
import { Alert, Button, Container, Form, InputGroup, Spinner } from "react-bootstrap";
import ShareLinkBox from "../components/ShareLinkBox";
import { useAuth } from "../auth/AuthContext";
import type { AccountHorseActVerificationStatusResponse, AccountVeteranSnapshotSummary } from "../auth/authShared";
import { Veteran, BaseFilter, BluesFilter, AptitudeFilter, UniquesFilter, RacesFilter, SkillsFilter, SortOption, SortDirection, getFilterStats, getFilterStarOptions } from "./VeteransPage/types";
import { SelectorType } from "./VeteransPage/InlineFilterSelector";
import VeteransSorter from "./VeteransPage/VeteransSorter";

import VeteranCard from "./VeteransPage/VeteranCard";
import FilterToolbar from "./VeteransPage/FilterToolbar";
import ActiveFiltersList from "./VeteransPage/ActiveFiltersList";
import OptimizerPanel from "./VeteransPage/OptimizerPanel";
import AffinityCalculatorPanel from "./VeteransPage/AffinityCalculatorPanel";
import RacePlannerModal from "./VeteransPage/RacePlannerModal";
import SparkProcModal from "./VeteransPage/SparkProcModal";
import { applyFiltersAndSort, getAvailableStats } from "./VeteransPage/VeteransLogic";
import {
    getKvKeyFromUrl,
    buildShareBody,
    uploadVeteransToWorker,
    fetchVeteransFromWorker,
    fetchLoanedChara,
    fetchAccountVeterans,
    shouldLoadAccountVeterans,
} from "./VeteransPage/UrlSharing";

const FILTER_CONFIG = {
    blues: { categoryId: 1, stateKey: "bluesFilters" as const, label: "Blues", color: "rgb(55, 183, 244)", selectorType: "blues" as SelectorType },
    aptitude: { categoryId: 2, stateKey: "aptitudeFilters" as const, label: "Aptitude", color: "rgb(255, 118, 178)", selectorType: "aptitude" as SelectorType },
    uniques: { categoryId: 3, stateKey: "uniquesFilters" as const, label: "Uniques", color: "rgb(120, 208, 96)", selectorType: "uniques" as SelectorType },
    races: { categoryId: 4, stateKey: "racesFilters" as const, label: "Races/Scenarios", color: "rgb(200, 162, 200)", selectorType: "races" as SelectorType },
    skills: { categoryId: 5, stateKey: "skillsFilters" as const, label: "Skills", color: "rgb(211, 84, 0)", selectorType: "skills" as SelectorType },
};

export default function VeteransPage() {
    const { authenticated, user } = useAuth();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const vetListRef = useRef<HTMLDivElement>(null);

    const [veterans, setVeterans] = useState<Veteran[]>([]);
    const [error, setError] = useState("");
    const [successMessage, setSuccessMessage] = useState("");
    const [sharing, setSharing] = useState(false);
    const [shareCache, setShareCache] = useState<Record<string, string>>({});
    const [accountVeteranMeta, setAccountVeteranMeta] = useState<{
        viewerId: number;
        veteranCount: number;
        updatedAt: string;
    } | null>(null);
    const [accountVeteranSnapshot, setAccountVeteranSnapshot] = useState<AccountVeteranSnapshotSummary | null>(null);

    const [affinityParent1, setAffinityParent1] = useState<Veteran | null>(null);
    const [affinityParent2, setAffinityParent2] = useState<Veteran | null>(null);
    const [parent2IsBorrowed, setParent2IsBorrowed] = useState(false);
    const [borrowLoading, setBorrowLoading] = useState(false);
    const [showPlanner, setShowPlanner] = useState(false);
    const [showSparkProc, setShowSparkProc] = useState(false);
    const [activeAffinitySlot, setActiveAffinitySlot] = useState<"p1" | "p2" | null>(null);

    useEffect(() => {
        if (activeAffinitySlot && vetListRef.current) {
            const y = vetListRef.current.getBoundingClientRect().top + window.scrollY - 16;
            window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
        }
    }, [activeAffinitySlot]);

    const handleLegacySlotClick = (slot: "p1" | "p2") => {
        setActiveAffinitySlot(prev => (prev === slot ? null : slot));
    };

    const handleSelectForSlot = (veteran: Veteran, slot: "p1" | "p2") => {
        if (slot === "p1") {
            setAffinityParent1(veteran);
        } else {
            setAffinityParent2(veteran);
            setParent2IsBorrowed(false);
        }
        setActiveAffinitySlot(null);
        setActiveSort("affinity");
    };

    const handleAffinityReset = () => {
        setAffinityParent1(null);
        setAffinityParent2(null);
        setParent2IsBorrowed(false);
        setActiveAffinitySlot(null);
        setAffinityCharaId(null);
    };

    const handleBorrowLookup = async (viewerId: string) => {
        setBorrowLoading(true);
        try {
            const vet = await fetchLoanedChara(viewerId);
            setAffinityParent2(vet);
            setParent2IsBorrowed(true);
            setActiveSort("affinity");
        } finally {
            setBorrowLoading(false);
        }
    };

    const [bluesFilters, setBluesFilters] = useState<BluesFilter[]>([]);
    const [aptitudeFilters, setAptitudeFilters] = useState<AptitudeFilter[]>([]);
    const [uniquesFilters, setUniquesFilters] = useState<UniquesFilter[]>([]);
    const [racesFilters, setRacesFilters] = useState<RacesFilter[]>([]);
    const [skillsFilters, setSkillsFilters] = useState<SkillsFilter[]>([]);

    const [showBluesSelector, setShowBluesSelector] = useState(false);
    const [showAptitudeSelector, setShowAptitudeSelector] = useState(false);
    const [showUniquesSelector, setShowUniquesSelector] = useState(false);
    const [showRacesSelector, setShowRacesSelector] = useState(false);
    const [showSkillsSelector, setShowSkillsSelector] = useState(false);

    const [activeSort, setActiveSort] = useState<SortOption>("date");
    const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
    const [nameSearch, setNameSearch] = useState("");
    const [affinityCharaId, setAffinityCharaId] = useState<number | null>(null);
    const [initialLoading, setInitialLoading] = useState(() => Boolean(getKvKeyFromUrl() || shouldLoadAccountVeterans()));
    const [shareFallbackUrl, setShareFallbackUrl] = useState<string | null>(null);

    useEffect(() => {
        const kvKey = getKvKeyFromUrl();
        if (kvKey) {
            setInitialLoading(true);
            fetchVeteransFromWorker(kvKey)
                .then(v => {
                    setVeterans(v);
                    setAccountVeteranMeta(null);
                })
                .catch(err => setError(`Failed to load shared roster: ${err.message}`))
                .finally(() => setInitialLoading(false));
            return;
        }

        if (shouldLoadAccountVeterans()) {
            setInitialLoading(true);
            fetchAccountVeterans()
                .then(({ viewerId, veteranCount, updatedAt, veterans: loadedVeterans }) => {
                    setVeterans(loadedVeterans);
                    setAccountVeteranMeta({ viewerId, veteranCount, updatedAt });
                    setError("");
                })
                .catch(err => setError(`Failed to load your veteran roster: ${err.message}`))
                .finally(() => setInitialLoading(false));
        }
    }, []);

    useEffect(() => {
        if (!authenticated || !user) {
            setAccountVeteranSnapshot(null);
            return;
        }

        let cancelled = false;
        fetch("/api/account/horseact-verification/status", {
            credentials: "same-origin",
        })
            .then((response) => response.ok ? response.json() as Promise<AccountHorseActVerificationStatusResponse> : null)
            .then((payload) => {
                if (!cancelled) {
                    setAccountVeteranSnapshot(payload?.linkedGameAccount ? payload.veteranSnapshot : null);
                }
            })
            .catch(() => {
                if (!cancelled) setAccountVeteranSnapshot(null);
            });

        return () => {
            cancelled = true;
        };
    }, [authenticated, user]);

    const loadVeteranFile = (file: File) => {
        if (!/\.json$/i.test(file.name)) {
            setError("Please choose a .json file.");
            return;
        }

        const reader = new FileReader();
        reader.onload = () => {
            try {
                const parsed = JSON.parse(String(reader.result ?? ""));
                if (!Array.isArray(parsed)) throw new Error("Not an array");
                setVeterans(parsed);
                setAccountVeteranMeta(null);
                setShareFallbackUrl(null);
                setError("");
            } catch (err) {
                setError(`Failed to parse JSON: ${err}`);
            }
        };
        reader.readAsText(file);
    };

    const handleFileChange: React.ChangeEventHandler<HTMLInputElement> = e => {
        const file = e.target.files?.[0];
        if (!file) return;
        loadVeteranFile(file);
        e.target.value = "";
    };

    const handleExportUrl = async () => {
        if (!veterans.length) return;
        const body = buildShareBody(veterans);
        const hash = body.length + ":" + [...body].reduce((h, c) => (Math.imul(31, h) + c.charCodeAt(0)) | 0, 0).toString(36);
        const copyOrShow = async (url: string) => {
            try {
                await navigator.clipboard.writeText(url);
                setShareFallbackUrl(null);
                setSuccessMessage("Share link copied to clipboard!");
                setTimeout(() => setSuccessMessage(""), 3000);
            } catch {
                setShareFallbackUrl(url);
            }
        };
        const cachedUrl = shareCache[hash];
        if (cachedUrl) {
            await copyOrShow(cachedUrl);
            return;
        }
        setSharing(true);
        try {
            const url = await uploadVeteransToWorker(body);
            setSharing(false);
            setShareCache(prev => ({ ...prev, [hash]: url }));
            await copyOrShow(url);
        } catch (err: any) {
            setSharing(false);
            setError(`Export failed: ${err.message}`);
        }
    };

    const handleAddFilter = (stateKey: string, filter: BaseFilter) => {
        const setters: Record<string, React.Dispatch<React.SetStateAction<BaseFilter[]>>> = {
            bluesFilters: setBluesFilters as React.Dispatch<React.SetStateAction<BaseFilter[]>>,
            aptitudeFilters: setAptitudeFilters as React.Dispatch<React.SetStateAction<BaseFilter[]>>,
            uniquesFilters: setUniquesFilters as React.Dispatch<React.SetStateAction<BaseFilter[]>>,
            racesFilters: setRacesFilters as React.Dispatch<React.SetStateAction<BaseFilter[]>>,
            skillsFilters: setSkillsFilters as React.Dispatch<React.SetStateAction<BaseFilter[]>>,
        };
        setters[stateKey]?.(prev => {
            const filterStatsKey = getFilterStats(filter).join("|");
            const filterStarsKey = getFilterStarOptions(filter).join("|");

            if (prev.some(f =>
                f.type === filter.type &&
                getFilterStats(f).join("|") === filterStatsKey &&
                getFilterStarOptions(f).join("|") === filterStarsKey
            )) {
                return prev;
            }
            return [...prev, filter];
        });
    };

    const handleRemoveFilter = (stateKey: string, filterId: string) => {
        const setters: Record<string, React.Dispatch<React.SetStateAction<BaseFilter[]>>> = {
            bluesFilters: setBluesFilters as React.Dispatch<React.SetStateAction<BaseFilter[]>>,
            aptitudeFilters: setAptitudeFilters as React.Dispatch<React.SetStateAction<BaseFilter[]>>,
            uniquesFilters: setUniquesFilters as React.Dispatch<React.SetStateAction<BaseFilter[]>>,
            racesFilters: setRacesFilters as React.Dispatch<React.SetStateAction<BaseFilter[]>>,
            skillsFilters: setSkillsFilters as React.Dispatch<React.SetStateAction<BaseFilter[]>>,
        };
        setters[stateKey]?.(prev => prev.filter(f => f.id !== filterId));
    };

    const handleClearAllFilters = () => {
        setBluesFilters([]);
        setAptitudeFilters([]);
        setUniquesFilters([]);
        setRacesFilters([]);
        setSkillsFilters([]);
        setNameSearch("");
        setActiveSort("date");
        setSortDirection("desc");
    };

    const toggleSelector = (key: string | null) => {
        setShowBluesSelector(key === "blues");
        setShowAptitudeSelector(key === "aptitude");
        setShowUniquesSelector(key === "uniques");
        setShowRacesSelector(key === "races");
        setShowSkillsSelector(key === "skills");
    };

    let displayVeterans: Veteran[] = [];
    let renderError: string | null = null;

    if (veterans.length > 0) {
        try {
            const filters = {
                blues: bluesFilters,
                aptitude: aptitudeFilters,
                uniques: uniquesFilters,
                races: racesFilters,
                skills: skillsFilters,
            };
            displayVeterans = applyFiltersAndSort(
                veterans,
                filters,
                FILTER_CONFIG,
                activeSort,
                sortDirection,
                nameSearch,
                affinityCharaId,
            );

            const excludedCharaIds = new Set<number>();
            if (affinityParent1) excludedCharaIds.add(Math.floor(affinityParent1.card_id / 100));
            if (affinityParent2) excludedCharaIds.add(Math.floor(affinityParent2.card_id / 100));
            if (excludedCharaIds.size > 0) {
                displayVeterans = displayVeterans.filter(v => !excludedCharaIds.has(Math.floor(v.card_id / 100)));
            }
        } catch (e: any) {
            console.error("Filter/Sort Logic Crashed", e);
            renderError = "Error processing veteran data. Please clear filters or reload.";
        }
    }

    const visibilityState = {
        blues: showBluesSelector,
        aptitude: showAptitudeSelector,
        uniques: showUniquesSelector,
        races: showRacesSelector,
        skills: showSkillsSelector,
    };
    const showOpenMyVeterans = !!accountVeteranSnapshot?.available && !accountVeteranMeta;

    return (
        <Container className="vet-page-container">
            <input ref={fileInputRef} type="file" accept=".json" onChange={handleFileChange} className="vet-file-input" />

            {successMessage && (
                <Alert variant="success" dismissible onClose={() => setSuccessMessage("")}>
                    {successMessage}
                </Alert>
            )}

            {(error || renderError) && (
                <Alert variant="danger" dismissible onClose={() => setError("")}>
                    {error || renderError}
                </Alert>
            )}

            {shareFallbackUrl && (
                <div className="mb-3">
                    <ShareLinkBox shareUrl={shareFallbackUrl} />
                </div>
            )}

            {initialLoading && !veterans.length && !error && !renderError && (
                <div className="d-flex justify-content-center align-items-center gap-2 py-5 text-secondary">
                    <Spinner animation="border" size="sm" />
                    <span>Loading veterans...</span>
                </div>
            )}

            {!initialLoading && !veterans.length && !error && !renderError && (
                <>
                    <div
                        className="upload-zone"
                        onClick={() => fileInputRef.current?.click()}
                        onDragOver={e => { e.preventDefault(); e.stopPropagation(); }}
                        onDrop={e => {
                            e.preventDefault();
                            e.stopPropagation();
                            const file = e.dataTransfer.files?.[0];
                            if (file) loadVeteranFile(file);
                        }}
                    >
                        <div className="upload-icon" aria-hidden="true">
                            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                <polyline points="17 8 12 3 7 8" />
                                <line x1="12" y1="3" x2="12" y2="15" />
                            </svg>
                        </div>
                        <div className="upload-label">Drop a veteran JSON file here, or click to browse</div>
                    </div>
                    {showOpenMyVeterans ? (
                        <div className="d-flex justify-content-center mb-3">
                            <Button variant="outline-info" href="/veterans?mine=1">
                                Open my veterans
                            </Button>
                        </div>
                    ) : null}
                    <Alert variant="info" className="vet-upload-alert">
                        Supports veteran JSON from the hachimi plugin (see the <a href="https://github.com/ayaliz/horseACT#installation" target="_blank" rel="noreferrer">horseACT setup guide</a>) or <a href="https://github.com/xancia/UmaExtractor/releases/latest" target="_blank" rel="noreferrer">UmaExtractor</a>.
                    </Alert>
                </>
            )}

            {veterans.length > 0 && !renderError && (
                <>
                    {accountVeteranMeta ? (
                        <Alert variant="info">
                            Loaded {accountVeteranMeta.veteranCount} veterans for viewer ID {accountVeteranMeta.viewerId} (updated {new Date(accountVeteranMeta.updatedAt).toLocaleString()}).
                        </Alert>
                    ) : null}
                    <div className="d-flex justify-content-end gap-2 mb-3">
                        <Button variant="outline-secondary" size="sm" onClick={() => fileInputRef.current?.click()}>
                            Upload new file
                        </Button>
                        {showOpenMyVeterans ? (
                            <Button variant="outline-info" size="sm" href="/veterans?mine=1">
                                Open my veterans
                            </Button>
                        ) : null}
                    </div>
                    <div className="vet-top-layout">
                        <div className="vet-top-left">
                            <section className="vet-panel-card vet-panel-card--filters">
                                <div className="vet-panel-header">
                                    <div>
                                        <h2 className="vet-panel-title">Filters</h2>
                                    </div>
                                </div>
                                <div className="vet-filter-buttons">
                                    <FilterToolbar
                                        config={FILTER_CONFIG}
                                        visibilityState={visibilityState}
                                        onToggle={toggleSelector}
                                        onAddFilter={handleAddFilter}
                                        getAvailableStats={(catId) => getAvailableStats(veterans, catId)}
                                    />
                                </div>
                                <ActiveFiltersList
                                    filters={{ bluesFilters, aptitudeFilters, uniquesFilters, racesFilters, skillsFilters }}
                                    config={FILTER_CONFIG}
                                    onRemove={handleRemoveFilter}
                                    onClearAll={handleClearAllFilters}
                                />
                            </section>

                            <section className="vet-panel-card vet-panel-card--results" ref={vetListRef}>
                                <div className="vet-panel-header vet-panel-header--results">
                                    <div>
                                        <h2 className="vet-panel-title">Results</h2>
                                    </div>
                                    <span className="vet-results-count">
                                        Showing {displayVeterans.length} of {veterans.length} veterans
                                    </span>
                                </div>
                                <InputGroup className="vet-search-input">
                                    <Form.Control
                                        placeholder="Search by name..."
                                        value={nameSearch}
                                        onChange={e => setNameSearch(e.target.value)}
                                    />
                                    {nameSearch && (
                                        <Button variant="outline-secondary" onClick={() => setNameSearch("")}>{"\u00D7"}</Button>
                                    )}
                                </InputGroup>
                                <div className="vet-sort-share-group">
                                    <Button variant="secondary" size="sm" onClick={handleExportUrl} disabled={sharing}>
                                        {sharing ? "Sharing..." : "Share"}
                                    </Button>
                                    <VeteransSorter
                                        activeSort={activeSort}
                                        sortDirection={sortDirection}
                                        onSortChange={setActiveSort}
                                        onDirectionToggle={() => setSortDirection(prev => (prev === "desc" ? "asc" : "desc"))}
                                        affinityCharaId={affinityCharaId}
                                    />
                                    <OptimizerPanel veterans={veterans} />
                                </div>
                            </section>
                        </div>

                        <div className="vet-top-right">
                            <AffinityCalculatorPanel
                                mainCharId={affinityCharaId}
                                onMainCharChange={id => {
                                    setAffinityCharaId(id);
                                    if (id && activeSort === "date") setActiveSort("affinity");
                                }}
                                parent1={affinityParent1}
                                parent2={affinityParent2}
                                parent2IsBorrowed={parent2IsBorrowed}
                                activeSlot={activeAffinitySlot}
                                onLegacySlotClick={handleLegacySlotClick}
                                onBorrowLookup={handleBorrowLookup}
                                borrowLoading={borrowLoading}
                                onReset={handleAffinityReset}
                                onPlannerOpen={() => setShowPlanner(true)}
                                onSparkProcOpen={() => setShowSparkProc(true)}
                            />
                            <RacePlannerModal
                                show={showPlanner}
                                onHide={() => setShowPlanner(false)}
                                mainCharId={affinityCharaId}
                                parent1={affinityParent1}
                                parent2={affinityParent2}
                            />
                            <SparkProcModal
                                show={showSparkProc}
                                onHide={() => setShowSparkProc(false)}
                                mainCharId={affinityCharaId}
                                parent1={affinityParent1}
                                parent2={affinityParent2}
                                config={FILTER_CONFIG}
                            />
                        </div>
                    </div>

                    {displayVeterans.length === 0 ? (
                        <Alert variant="secondary" className="text-center mt-3">
                            No veterans match your current filters.
                        </Alert>
                    ) : (
                        <div className="vet-grid">
                            {displayVeterans.map((veteran, index) => (
                                <VeteranCard
                                    key={`${veteran.card_id}-${index}`}
                                    veteran={veteran}
                                    config={FILTER_CONFIG}
                                    affinityCharaId={affinityCharaId}
                                    legacyParent1={affinityParent1}
                                    legacyParent2={affinityParent2}
                                    onSelectForSlot={handleSelectForSlot}
                                />
                            ))}
                        </div>
                    )}
                </>
            )}
        </Container>
    );
}
