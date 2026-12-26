import React, { useMemo, useState, useEffect, useRef, useCallback } from "react";
import EChartsReactCore from "echarts-for-react/lib/core";
import {
    ScatterChart,
    CustomChart,
} from "echarts/charts";
import {
    GridComponent,
    LegendComponent,
    TooltipComponent,
    MarkLineComponent,
    MarkAreaComponent,
    GraphicComponent,
} from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { Button, Form, OverlayTrigger, Tooltip } from "react-bootstrap";
type MarkLine1DDataItemOption = { xAxis?: number | string; name?: string; label?: object; lineStyle?: object };

import { RaceReplayProps } from "./RaceReplay.types";
import "./RaceReplay.css";
import InfoHover from "./components/InfoHover";
import {
    STRAIGHT_FILL,
    CORNER_FILL,
    STRAIGHT_FINAL_FILL,
    CORNER_FINAL_FILL,
    TOOLBAR_GAP,
} from "./RaceReplay.constants";
import { clamp, getTrackDetailIcon } from "./RaceReplay.utils";
import { useRafPlayer } from "./hooks/useRafPlayer";
import { useInterpolatedFrame } from "./hooks/useInterpolatedFrame";
import { useCanvasOverlay } from "./hooks/useCanvasOverlay";
import { useAvailableTracks } from "./hooks/useAvailableTracks";
import { useGuessTrack } from "./hooks/useGuessTrack";
import { useCourseLayers, slopeRenderItemFactory } from "./hooks/useCourseLayers";
import { useToggles } from "./hooks/useToggles";
import { useRaceDerivedData } from "./hooks/useRaceDerivedData";
import { useRaceExport } from "./hooks/useRaceExport";
import LegendItem from "./components/LegendItem";
import ClipMaker from "./components/ClipMaker";
import HorseTooltip from "./components/HorseTooltip";
import CourseMinimap from "./components/CourseMinimap";
import { toggleDefs } from "./components/ToggleDefs";
import {
    createOptions,
    buildLegendShadowSeries,
    buildCourseLabelItems,
    buildMarkLines,
    noTooltipScatter,
    teamColorFor,
    ECOption,
} from "./utils/chartBuilders";
import GameDataLoader from "../../data/GameDataLoader";
import { parseGroundCondition } from "../RaceDataPresenter/utils/RacePresenterUtils";
import { computeRaceSkillLottery } from "../RaceDataPresenter/utils/witLottery";

echarts.use([
    ScatterChart,
    TooltipComponent,
    GridComponent,
    LegendComponent,
    MarkLineComponent,
    MarkAreaComponent,
    CanvasRenderer,
    CustomChart,
    GraphicComponent,
]);

const CAMERA_WINDOW_STORAGE_KEY = "hakuraku:race-replay-camera-window";
const DEFAULT_CAMERA_WINDOW = 80;
const MIN_CAMERA_WINDOW = 20;
const MAX_CAMERA_WINDOW = 400;

function readStoredCameraWindow(): number {
    try {
        const storedValue = window.localStorage.getItem(CAMERA_WINDOW_STORAGE_KEY);
        if (storedValue === null) return DEFAULT_CAMERA_WINDOW;

        const cameraWindow = Number(storedValue);
        return Number.isInteger(cameraWindow)
            && cameraWindow >= MIN_CAMERA_WINDOW
            && cameraWindow <= MAX_CAMERA_WINDOW
            ? cameraWindow
            : DEFAULT_CAMERA_WINDOW;
    } catch {
        return DEFAULT_CAMERA_WINDOW;
    }
}

function writeStoredCameraWindow(cameraWindow: number) {
    try {
        window.localStorage.setItem(CAMERA_WINDOW_STORAGE_KEY, String(cameraWindow));
    } catch {
        // The preference remains available for this page view.
    }
}

const RaceReplay: React.FC<RaceReplayProps> = ({
    raceData,
    raceHorseInfo,
    displayNames,
    skillActivations,
    otherEvents,
    authoritativeModeEvents,
    authoritativeHorseMetrics,
    trainerColors,
    detectedCourseId,
    raceType,
    randomSeed,
    trackDetails,
    onTrackChange,
}) => {
    const rootRef = useRef<HTMLDivElement>(null);
    const fullscreenTargetRef = useRef<HTMLDivElement>(null);
    const frames = useMemo(() => raceData.frame ?? [], [raceData]);
    const startTime = frames[0]?.time ?? 0, endTime = frames[frames.length - 1]?.time ?? 0;
    // Stable forwarding callback so useRafPlayer can be declared before useRafChartUpdate
    const tickRef = useRef<((t: number) => void) | undefined>(undefined);
    const onFrame = useCallback((t: number) => tickRef.current?.(t), []);
    const { time: renderTime, setTime: setRenderTime, isPlaying, setIsPlaying, playPause, setPlaybackRate } = useRafPlayer(startTime, endTime, onFrame);



    const goalInX = useMemo(() => {
        let winnerIndex = -1, winnerFinish = Number.POSITIVE_INFINITY;
        (raceData.horseResult ?? []).forEach((hr, idx) => { const t = hr?.finishTimeRaw; if (typeof t === "number" && t > 0 && t < winnerFinish) { winnerFinish = t; winnerIndex = idx; } });
        if (winnerIndex >= 0 && frames.length && isFinite(winnerFinish)) { const i = (frames as any).findIndex((f: any) => f.time >= winnerFinish); const d0 = frames[i]?.horseFrame?.[winnerIndex]?.distance ?? 0; return Math.round(d0 / 100) * 100; }
        return 0;
    }, [frames, raceData.horseResult]);

    const phaseTimeline = useMemo(() => {
        if (!goalInX || frames.length < 2 || endTime <= startTime) return null;

        const leaderDistanceAtFrame = (frame: typeof frames[number]) => Math.max(
            0,
            ...(frame.horseFrame ?? []).map((horse) => horse?.distance ?? 0),
        );
        const timeAtDistance = (targetDistance: number) => {
            let previousFrame = frames[0];
            let previousDistance = leaderDistanceAtFrame(previousFrame);
            if (previousDistance >= targetDistance) return previousFrame.time ?? startTime;

            for (let index = 1; index < frames.length; index++) {
                const currentFrame = frames[index];
                const currentDistance = leaderDistanceAtFrame(currentFrame);
                if (currentDistance >= targetDistance) {
                    const previousTime = previousFrame.time ?? startTime;
                    const currentTime = currentFrame.time ?? previousTime;
                    const distanceDelta = currentDistance - previousDistance;
                    if (distanceDelta <= 1e-6) return currentTime;
                    const alpha = clamp((targetDistance - previousDistance) / distanceDelta, 0, 1);
                    return previousTime + (currentTime - previousTime) * alpha;
                }
                previousFrame = currentFrame;
                previousDistance = currentDistance;
            }
            return endTime;
        };

        const midStart = timeAtDistance(goalInX / 6);
        const lateStart = timeAtDistance(goalInX * 2 / 3);
        const toPct = (time: number) => `${clamp((time - startTime) / (endTime - startTime), 0, 1) * 100}%`;
        return {
            midMarkerLeft: toPct(midStart),
            lateMarkerLeft: toPct(lateStart),
            midTime: midStart,
            lateTime: lateStart,
        };
    }, [endTime, frames, goalInX, startTime]);

    const availableTracks = useAvailableTracks(goalInX);
    const { selectedTrackId, setSelectedTrackId, guessStatus } = useGuessTrack(detectedCourseId, goalInX, availableTracks);

    // Notify parent when track selection changes
    useEffect(() => {
        if (onTrackChange) {
            onTrackChange(selectedTrackId ? parseInt(selectedTrackId, 10) : undefined);
        }
    }, [selectedTrackId, onTrackChange]);

    const maxLanePosition = useMemo(() => frames.reduce((m, f) => Math.max(m, (f.horseFrame ?? []).reduce((mm: number, h: any) => Math.max(mm, h?.lanePosition ?? 0), 0)), 0), [frames]);
    // Used only for frame counter display and keyboard handler — throttled to ~15fps via React state
    const interpolatedFrame = useInterpolatedFrame(frames, renderTime);

    const [cameraWindow, setCameraWindow] = useState(readStoredCameraWindow);

    const updateCameraWindow = useCallback((cameraWindow: number) => {
        setCameraWindow(cameraWindow);
        writeStoredCameraWindow(cameraWindow);
    }, []);

    const horseInfoByIdx = useMemo(() => { const map: Record<number, any> = {}; (raceHorseInfo ?? []).forEach((h: any) => { const idx = (h.frame_order ?? h.frameOrder) - 1; if (idx >= 0) map[idx] = h; }); return map; }, [raceHorseInfo]);

    const { t: toggles, bind, setAll: setAllToggles } = useToggles();
    const allTogglesEnabled = toggleDefs.every(({ id }) => toggles[id]);

    const groundCondition = parseGroundCondition(trackDetails?.condition);

    const {
        maxHpByIdx,
        trainedCharaByIdx,
        oonigeByIdx,
        lastSpurtStartDistances,
        trackSlopes,
        passiveStatModifiers,
        combinedOtherEvents
    } = useRaceDerivedData(
        raceData,
        frames,
        raceHorseInfo,
        skillActivations,
        otherEvents,
        goalInX,
        selectedTrackId,
        toggles,
        raceType,
        groundCondition,
        authoritativeModeEvents,
        authoritativeHorseMetrics,
    );

    const legendNames = useMemo(() => Object.values(displayNames), [displayNames]);
    type VisibilityState = 0 | 1 | 2; // 0=visible, 1=dim, 2=hidden
    const [characterVisibility, setCharacterVisibility] = useState<Record<string, VisibilityState>>({});
    useEffect(() => { setCharacterVisibility(prev => { const next: Record<string, VisibilityState> = {}; legendNames.forEach(n => { next[n] = prev[n] ?? 0; }); return next; }); }, [legendNames]);
    const cycleVisibility = useCallback((name: string) => {
        setCharacterVisibility(prev => ({ ...prev, [name]: ((prev[name] ?? 0) + 1) % 3 as VisibilityState }));
    }, []);
    const focusRacer = useCallback((name: string) => {
        if (!legendNames.includes(name)) return;
        setCharacterVisibility(prev => {
            const otherNames = legendNames.filter(otherName => otherName !== name);
            const allOthersDimmed = otherNames.every(otherName => (prev[otherName] ?? 0) === 1);
            const allOthersHidden = otherNames.every(otherName => (prev[otherName] ?? 0) === 2);
            const nextOtherState: VisibilityState = allOthersDimmed ? 2 : allOthersHidden ? 0 : 1;

            return Object.fromEntries(
                legendNames.map(otherName => [otherName, otherName === name ? 0 : nextOtherState]),
            ) as Record<string, VisibilityState>;
        });
    }, [legendNames]);
    const cycleAllRacerVisibility = useCallback(() => {
        setCharacterVisibility(prev => Object.fromEntries(
            legendNames.map(name => [name, ((prev[name] ?? 0) + 1) % 3 as VisibilityState]),
        ) as Record<string, VisibilityState>);
    }, [legendNames]);
    const resetRacerVisibility = useCallback(() => {
        setCharacterVisibility(Object.fromEntries(
            legendNames.map(name => [name, 0]),
        ) as Record<string, VisibilityState>);
    }, [legendNames]);
    const [hoveredLegendName, setHoveredLegendName] = useState<string | null>(null);

    const startDelayByIdx = useMemo(() => {
        const map: Record<number, number> = {};
        (raceData.horseResult ?? []).forEach((hr, idx) => { if (hr) map[idx] = hr.startDelayTime ?? 0; });
        return map;
    }, [raceData.horseResult]);

    const sectionWitRollsByFrameOrder = useMemo(() => (
        computeRaceSkillLottery(raceHorseInfo, raceData, randomSeed, raceType)?.sectionWitRollsByFrameOrder
    ), [raceData, raceHorseInfo, raceType, randomSeed]);

    const echartsRef = React.useRef<any>(null);
    const canvasRef = React.useRef<HTMLCanvasElement>(null);
    const { isExporting, handleExport } = useRaceExport(echartsRef, canvasRef, renderTime, isPlaying, playPause, setRenderTime);
    const legendShadowSeries = useMemo(() => buildLegendShadowSeries(displayNames, horseInfoByIdx, trainerColors), [displayNames, horseInfoByIdx, trainerColors]);
    const seasonIcon = useMemo(() => getTrackDetailIcon("season", trackDetails?.season), [trackDetails?.season]);
    const weatherIcon = useMemo(() => getTrackDetailIcon("weather", trackDetails?.weather), [trackDetails?.weather]);

    const yMaxWithHeadroom = Math.max(6000, maxLanePosition);

    const { tick, interpolatedFrameRef, xAxisRef, horseHoverDataRef } = useCanvasOverlay(echartsRef, canvasRef, {
        raceData,
        raceHorseInfo,
        frames,
        displayNames,
        horseInfoByIdx,
        trainerColors,
        characterVisibility,
        hoveredLegendName,
        toggles,
        maxHpByIdx,
        goalInX,
        trainedCharaByIdx,
        oonigeByIdx,
        lastSpurtStartDistances,
        trackSlopes,
        skillActivations,
        passiveStatModifiers,
        combinedOtherEvents,
        selectedTrackId,
        startDelayByIdx,
        cameraWindow,
        yMaxWithHeadroom,
        groundCondition,
        sectionWitRollsByFrameOrder,
        authoritativeHorseMetrics,
    });
    tickRef.current = tick;
    const replayInstanceKey = useMemo(() => {
        const header = raceData.header as { randomSeed?: number | bigint | string } | undefined;
        const seed = header?.randomSeed?.toString?.() ?? "";
        return `${seed}-${frames.length}-${startTime}-${endTime}-${raceData.horseResult?.length ?? 0}`;
    }, [endTime, frames.length, raceData.header, raceData.horseResult?.length, startTime]);
    const handleChartReady = useCallback(() => {
        window.setTimeout(() => tick(renderTime), 0);
    }, [renderTime, tick]);

    useEffect(() => {
        if (frames.length > 0) tick(frames[0].time ?? 0);
    }, [frames, tick]);

    useEffect(() => {
        if (!isPlaying) tick(renderTime);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [toggles, characterVisibility, hoveredLegendName]);

    const { straights, corners, straightsFinal, cornersFinal, segMarkers, slopeTriangles } = useCourseLayers(selectedTrackId, goalInX, yMaxWithHeadroom);

    const raceMarkers = useMemo(() => { const td = selectedTrackId ? (GameDataLoader.courseData as Record<string, any>)[selectedTrackId] : undefined; return buildMarkLines(goalInX, raceData, displayNames, segMarkers, td); }, [goalInX, raceData, displayNames, segMarkers, selectedTrackId]);
    const courseLabelData = useMemo(() => buildCourseLabelItems(raceMarkers as MarkLine1DDataItemOption[], yMaxWithHeadroom), [raceMarkers, yMaxWithHeadroom]);

    const sectionTickSeries = useMemo(() => {
        if (!goalInX) return null;
        return {
            id: "section-ticks",
            type: "scatter" as const,
            silent: true,
            z: 3,
            clip: false,
            tooltip: { show: false },
            symbol: "rect",
            symbolSize: [2, 10],
            symbolOffset: [0, 5],
            itemStyle: { color: "#888" },
            label: {
                show: true,
                position: "bottom" as const,
                distance: 8,
                fontSize: 9,
                color: "#888",
                formatter: (params: any) => String(params.dataIndex + 1),
            },
            data: Array.from({ length: 24 }, (_, i) => [i * goalInX / 24, 0]),
        };
    }, [goalInX]);

    const visibleRange = useMemo(() => {
        if (!goalInX || interpolatedFrame.horseFrame.length === 0) return null;
        const frontRunnerDistance = interpolatedFrame.horseFrame.reduce((maxDistance, horse) => Math.max(maxDistance, horse?.distance ?? 0), 0);
        const lead = cameraWindow * 0.1;
        const front = Math.min(frontRunnerDistance, goalInX) + lead;
        const min = Math.max(0, Math.max(cameraWindow, front) - cameraWindow);
        const max = Math.max(cameraWindow, front);
        return { min, max };
    }, [cameraWindow, goalInX, interpolatedFrame.horseFrame]);

    // Placeholder series for React options — imperative path updates markArea data every frame
    const positionKeepSeries = useMemo(() => {
        if (!toggles.positionKeep || !goalInX) return null;
        return { id: "position-keep-areas", type: "scatter" as const, silent: true, data: [], markArea: { silent: true, data: [] } };
    }, [toggles.positionKeep, goalInX]);

    const bgSeries = useMemo(() => [
        { id: "bg-straights", fill: STRAIGHT_FILL, data: straights },
        { id: "bg-corners", fill: CORNER_FILL, data: corners },
        { id: "bg-straights-final", fill: STRAIGHT_FINAL_FILL, data: straightsFinal },
        { id: "bg-corners-final", fill: CORNER_FINAL_FILL, data: cornersFinal },
    ].map(({ id, fill, data }) => noTooltipScatter(id, { silent: true, itemStyle: { color: fill }, label: { show: false }, data })), [straights, corners, straightsFinal, cornersFinal]);

    const slopeRenderItem = useMemo(() => slopeRenderItemFactory(yMaxWithHeadroom), [yMaxWithHeadroom]);

    const markerSeries = useMemo(() => ({
        id: "race-markers",
        type: "scatter" as const,
        data: [],
        silent: true,
        z: 1,
        tooltip: { show: false },
        markLine: { animation: false, symbol: "none", label: { show: false }, lineStyle: { type: "solid" }, data: raceMarkers }
    }), [raceMarkers]);

    const seriesList = useMemo(() => {
        const list: any[] = [
            ...bgSeries,
            toggles.slopes ? {
                id: "slope-diagonals",
                type: "custom",
                renderItem: slopeRenderItem as any,
                data: slopeTriangles,
                coordinateSystem: "cartesian2d",
                silent: true,
                clip: true,
                z: 2,
                zlevel: 0,
                tooltip: { show: false }
            } : null,
            toggles.course ? markerSeries : null,
            sectionTickSeries,
            positionKeepSeries,
            ...legendShadowSeries,
            toggles.course ? {
                id: "course-labels",
                type: "scatter",
                data: courseLabelData,
                symbolSize: 0,
                z: 9,
                zlevel: 1,
                animation: false,
                silent: true,
                tooltip: { show: false },
                clip: false,
                labelLayout: { moveOverlap: "shiftY" as const }
            } : null,
        ];
        return list.filter(Boolean);
    }, [bgSeries, toggles.slopes, slopeRenderItem, slopeTriangles, toggles.course, markerSeries, sectionTickSeries, positionKeepSeries, legendShadowSeries, courseLabelData]);

    const options: ECOption = useMemo(() => createOptions({
        xMin: xAxisRef.current.min,
        xMax: xAxisRef.current.max,
        yMax: yMaxWithHeadroom,
        series: seriesList as ECOption["series"],
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [cameraWindow, yMaxWithHeadroom, seriesList]);

    const clampedRenderTime = clamp(renderTime, startTime, endTime);

    const [hoveredHorse, setHoveredHorse] = useState<{ idx: number; x: number; y: number; containerW: number } | null>(null);

    const [isEditingFrame, setIsEditingFrame] = useState(false);
    const [tempFrameInput, setTempFrameInput] = useState("");
    const [isFullscreen, setIsFullscreen] = useState(false);

    const resizeChart = useCallback(() => {
        const instance = echartsRef.current?.getEchartsInstance?.();
        if (instance) {
            instance.resize();
        }
    }, []);

    useEffect(() => {
        const onFullscreenChange = () => {
            const activeFullscreen = document.fullscreenElement === fullscreenTargetRef.current;
            setIsFullscreen(activeFullscreen);
            window.setTimeout(() => resizeChart(), 60);
        };
        document.addEventListener("fullscreenchange", onFullscreenChange);
        return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
    }, [resizeChart]);

    const lockLandscape = useCallback(async () => {
        const orientationApi = (screen as Screen & {
            orientation?: { lock?: (orientation: string) => Promise<void> };
        }).orientation;
        if (!orientationApi?.lock) return;
        try {
            await orientationApi.lock("landscape");
        } catch {
            // Some devices/browsers reject lock requests outside strict gesture constraints.
        }
    }, []);

    const unlockLandscape = useCallback(async () => {
        const orientationApi = (screen as Screen & {
            orientation?: { unlock?: () => void };
        }).orientation;
        if (!orientationApi?.unlock) return;
        try {
            orientationApi.unlock();
        } catch {
            // Ignore unsupported unlock failures.
        }
    }, []);

    const toggleFullscreen = useCallback(async () => {
        if (!fullscreenTargetRef.current) return;
        if (document.fullscreenElement === fullscreenTargetRef.current) {
            await document.exitFullscreen();
            await unlockLandscape();
            return;
        }
        try {
            await fullscreenTargetRef.current.requestFullscreen({ navigationUI: "hide" } as FullscreenOptions);
            await lockLandscape();
        } catch {
            // Ignore failures when fullscreen is blocked by browser policy.
        }
    }, [lockLandscape, unlockLandscape]);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (isEditingFrame) return;
            const target = e.target;
            if (target instanceof HTMLElement && (
                target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable || Boolean(target.closest('.modal.show'))
            )) return;
            if (e.key === " ") {
                e.preventDefault();
                playPause();
            } else if (e.key === "ArrowUp") {
                e.preventDefault();
                const currentIdx = interpolatedFrameRef.current.frameIndex;
                if (currentIdx < frames.length - 1) {
                    setRenderTime(frames[currentIdx + 1].time ?? 0);
                }
            } else if (e.key === "ArrowDown") {
                e.preventDefault();
                const currentIdx = interpolatedFrameRef.current.frameIndex;
                if (currentIdx > 0) {
                    setRenderTime(frames[currentIdx - 1].time ?? 0);
                }
            } else if (e.key === "ArrowRight") {
                e.preventDefault();
                setPlaybackRate(0.5);
                setIsPlaying(true);
            } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                setPlaybackRate(-0.5);
                setIsPlaying(true);
            }
        };

        const handleKeyUp = (e: KeyboardEvent) => {
            if (isEditingFrame) return;
            const target = e.target;
            if (target instanceof HTMLElement && (
                target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable || Boolean(target.closest('.modal.show'))
            )) return;
            if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                e.preventDefault();
                setIsPlaying(false);
                setPlaybackRate(1);
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        window.addEventListener("keyup", handleKeyUp);
        return () => {
            window.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener("keyup", handleKeyUp);
        };
    }, [frames, interpolatedFrameRef, isEditingFrame, playPause, setIsPlaying, setPlaybackRate, setRenderTime]);

    // Frame jumping and edit logic
    const handleFrameJump = () => {
        const frameIdx = parseInt(tempFrameInput, 10);
        if (!isNaN(frameIdx) && frameIdx >= 0 && frameIdx < frames.length) {
            const t = frames[frameIdx].time ?? 0;
            setRenderTime(t);
            if (isPlaying) playPause();
        }
        setIsEditingFrame(false);
    };

    return (
        <div ref={rootRef} className="rr-root">
            {goalInX > 0 && availableTracks.length > 0 && (
                <div className="d-flex align-items-start" style={{ flexWrap: "wrap", marginBottom: TOOLBAR_GAP, gap: 24, rowGap: 16 }}>

                    {/* LEFT SECTION: Track Info & View Window */}
                    <div className="d-flex flex-column rr-toolbar-left">
                        <div className="d-flex align-items-center">
                            <Form.Label className="mb-0 me-2 rr-track-label">Track:</Form.Label>
                            <Form.Select
                                size="sm"
                                value={selectedTrackId ?? ""}
                                onChange={(e) => setSelectedTrackId(e.target.value)}
                                className="rr-track-select"
                            >
                                {availableTracks.map((t) => (<option key={t.id} value={t.id}>{t.name}</option>))}
                                {guessStatus === "detected" && selectedTrackId && !availableTracks.some(t => t.id === selectedTrackId) && (
                                    <option key={selectedTrackId} value={selectedTrackId}>
                                        {`Detected Track (${selectedTrackId})`}
                                    </option>
                                )}
                            </Form.Select>
                        </div>

                        <div className="rr-track-status">
                            {guessStatus === "detected" && <span className="rr-status-good">Detected track from race data</span>}
                            {guessStatus === "guessed" && <span className="rr-status-good">Guessed track based on CM schedule</span>}
                            {guessStatus === "fallback" && <span className="rr-status-warn">Select track manually</span>}
                        </div>

                        <div className="d-flex align-items-center mt-2">
                            <Form.Label className="mb-0 rr-window-label">
                                View window:
                                <OverlayTrigger
                                    placement="top"
                                    overlay={
                                        <Tooltip id="camera-window-tooltip">
                                            Controls how many metres of the track are visible at once.
                                        </Tooltip>
                                    }
                                >
                                    <span className="toggle-info-icon ms-1">i</span>
                                </OverlayTrigger>
                            </Form.Label>
                            <Form.Control
                                type="number"
                                size="sm"
                                min={20}
                                max={400}
                                step={10}
                                defaultValue={cameraWindow}
                                key={cameraWindow}
                                onBlur={(e: React.FocusEvent<HTMLInputElement>) => {
                                    const v = parseInt(e.target.value, 10);
                                    if (!isNaN(v)) {
                                        updateCameraWindow(Math.max(MIN_CAMERA_WINDOW, Math.min(MAX_CAMERA_WINDOW, v)));
                                    } else {
                                        e.target.value = String(cameraWindow);
                                    }
                                }}
                                onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                                    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                                }}
                                className="rr-window-input"
                            />
                            <span className="rr-unit-label">m</span>
                            {trackDetails && (
                                <div className="d-flex align-items-center ms-3 rr-track-icons">
                                    {seasonIcon && <img src={seasonIcon.url} alt={seasonIcon.label} height={22} title={seasonIcon.label} />}
                                    {weatherIcon && <img src={weatherIcon.url} alt={weatherIcon.label} height={22} title={weatherIcon.label} />}
                                    {/* {trackDetails.condition && <img src={`${import.meta.env.BASE_URL}assets/track_details/${trackDetails.condition}.webp`} alt={trackDetails.condition} height={22} title={trackDetails.condition} />} */}
                                </div>
                            )}
                        </div>

                    </div>

                    {/* MIDDLE SECTION: Toggles */}
                    <div className="d-flex flex-column justify-content-center rr-toolbar-mid">
                        <div className="rr-toggles-grid">
                            {toggleDefs.map(({ id, label }) => (
                                <Form.Check
                                    key={id}
                                    type="checkbox"
                                    id={`toggle-${id}`}
                                    label={<span className="rr-toggle-label">{label}</span>}
                                    {...bind(id)}
                                    className="mb-0"
                                />
                            ))}
                        </div>
                    </div>

                    {/* RIGHT SECTION: Legends, Frame, ClipMaker */}
                    <div className="d-flex flex-column align-items-end ms-auto rr-toolbar-right">
                        <div className="d-flex align-items-center mb-2 rr-legend-row">
                            <Button
                                size="sm"
                                variant="secondary"
                                className="rr-toggle-all-btn"
                                onClick={() => setAllToggles(!allTogglesEnabled)}
                                title={allTogglesEnabled ? "Disable all replay options" : "Enable all replay options"}
                            >
                                Toggle overlays
                            </Button>
                            <div className="d-flex align-items-center rr-legend-items">
                                <LegendItem color={STRAIGHT_FILL} label="Straight" />
                                <LegendItem color={STRAIGHT_FINAL_FILL} label="Final straight" />
                                <LegendItem color={CORNER_FILL} label="Corner" />
                                <LegendItem color={CORNER_FINAL_FILL} label="Final corner" />
                            </div>
                        </div>

                        <div className="mb-2 rr-frame-display">
                            Frame: {isEditingFrame ? (
                                <input
                                    autoFocus
                                    type="number"
                                    value={tempFrameInput}
                                    onChange={(e) => setTempFrameInput(e.target.value)}
                                    onBlur={() => setIsEditingFrame(false)}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter") handleFrameJump();
                                        if (e.key === "Escape") setIsEditingFrame(false);
                                    }}
                                    className="frame-input-inline"
                                />
                            ) : (
                                <span
                                    onClick={() => {
                                        setTempFrameInput(interpolatedFrame.frameIndex.toString());
                                        setIsEditingFrame(true);
                                    }}
                                    className="frame-number-clickable"
                                    title="Click to jump to frame"
                                >
                                    {interpolatedFrame.frameIndex}
                                </span>
                            )} / {frames.length}
                            <OverlayTrigger
                                placement="top"
                                overlay={
                                    <Tooltip id="frame-interpolation-tooltip">
                                        For most of the race, the server only sends a new race frame once per second. Both this replay and the game client interpolate between frames.
                                    </Tooltip>
                                }
                            >
                                <span className="toggle-info-icon ms-1">i</span>
                            </OverlayTrigger>
                        </div>

                        {/* Clip Maker */}
                        <ClipMaker
                            minTime={startTime}
                            maxTime={endTime}
                            currentTime={clampedRenderTime}
                            onExport={handleExport}
                            isExporting={isExporting}
                        />
                    </div>
                </div>
            )}

            <div className="rr-mobile-fullscreen-row">
                <Button size="sm" variant="secondary" onClick={toggleFullscreen}>
                    {isFullscreen ? "Exit fullscreen" : "Fullscreen"}
                </Button>
            </div>

            {legendNames.length > 0 && (
                <div className="char-vis-list">
                    <Button
                        size="sm"
                        variant="secondary"
                        className="char-vis-toggle-all"
                        onClick={(event) => event.shiftKey ? resetRacerVisibility() : cycleAllRacerVisibility()}
                        title="Cycle all umas to the next visibility state; Shift-click to reset."
                    >
                        Toggle all
                    </Button>
                    {Object.entries(displayNames).map(([iStr, name]) => {
                        const idx = +iStr;
                        const state = characterVisibility[name] ?? 0;
                        const color = teamColorFor(idx, horseInfoByIdx[idx] ?? {}, trainerColors);
                        const stateClass = state === 1 ? " char-vis-dim" : state === 2 ? " char-vis-hidden" : "";
                        const stateTitle = state === 0 ? "Click to dim" : state === 1 ? "Click to hide" : "Click to show";
                        return (
                            <button
                                key={name}
                                className={`char-vis-btn${stateClass}`}
                                onClick={(event) => event.shiftKey ? focusRacer(name) : cycleVisibility(name)}
                                title={`${stateTitle}; Shift-click to focus`}
                                onMouseEnter={() => setHoveredLegendName(name)}
                                onMouseLeave={() => setHoveredLegendName(null)}
                            >
                                <span className="char-vis-dot" style={{ background: color }} />
                                {name}
                            </button>
                        );
                    })}
                </div>
            )}

            <div
                ref={fullscreenTargetRef}
                className={`rr-fullscreen-target${isFullscreen ? " rr-fullscreen-target--fullscreen" : ""}`}
            >
                {isFullscreen && (
                    <div className="rr-fullscreen-exit">
                        <Button size="sm" variant="secondary" onClick={toggleFullscreen}>
                            Exit fullscreen
                        </Button>
                    </div>
                )}

                <div
                    className="rr-chart-container"
                    onMouseMove={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const mx = e.clientX - rect.left;
                        const my = e.clientY - rect.top;
                        const containerW = e.currentTarget.offsetWidth;
                        const HIT_R2 = 32 * 32;
                        let nearest: { idx: number; x: number; y: number; containerW: number } | null = null;
                        let nearestD2 = HIT_R2;
                        for (const entry of horseHoverDataRef.current) {
                            const dx = mx - entry.cx, dy = my - entry.cy;
                            const d2 = dx * dx + dy * dy;
                            if (d2 < nearestD2) { nearestD2 = d2; nearest = { idx: entry.idx, x: mx, y: my, containerW }; }
                        }
                        setHoveredHorse(nearest);
                    }}
                    onClick={() => {
                        if (hoveredHorse) {
                            focusRacer(displayNames[hoveredHorse.idx] ?? "");
                        }
                    }}
                    onMouseLeave={() => setHoveredHorse(null)}
                >
                    {toggles.minimap && selectedTrackId && visibleRange && (
                        <div className="course-minimap-overlay">
                            <CourseMinimap
                                trackId={selectedTrackId}
                                visibleRange={visibleRange}
                            />
                        </div>
                    )}
                    <EChartsReactCore
                        key={replayInstanceKey}
                        ref={echartsRef}
                        echarts={echarts}
                        option={options}
                        className="rr-chart"
                        style={{ height: "500px", width: "100%" }}
                        notMerge={true}
                        theme="dark"
                        onChartReady={handleChartReady}
                    />
                    <canvas
                        ref={canvasRef}
                        className="rr-chart-canvas"
                    />
                    {hoveredHorse !== null && (
                        <HorseTooltip
                            hoveredHorse={hoveredHorse}
                            entry={horseHoverDataRef.current.find(e => e.idx === hoveredHorse.idx)}
                            name={displayNames[hoveredHorse.idx] ?? ""}
                        />
                    )}
                </div>

                <div className="d-flex align-items-center justify-content-between mt-2 rr-playback-row">
                    <div className="d-flex align-items-center flex-grow-1 rr-playback-main">
                        <Button onClick={playPause} className="me-3 rr-playback-btn">{isPlaying ? "Pause" : "Play"}</Button>
                        <div className="rr-timeline-wrap">
                            {phaseTimeline && (
                                <div className="rr-phase-track" aria-hidden="true">
                                    <div className="rr-phase-marker" style={{ left: phaseTimeline.midMarkerLeft }} title={`Mid race starts at ${phaseTimeline.midTime.toFixed(2)}s`} />
                                    <div className="rr-phase-marker" style={{ left: phaseTimeline.lateMarkerLeft }} title={`Late race starts at ${phaseTimeline.lateTime.toFixed(2)}s`} />
                                </div>
                            )}
                            <Form.Control
                                type="range"
                                min={startTime}
                                max={endTime}
                                step={0.001}
                                value={clampedRenderTime}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setRenderTime(clamp(parseFloat(e.target.value), startTime, endTime))}
                                className="rr-timeline-range"
                            />
                        </div>
                        <span className="ms-3 rr-playback-time">
                            <span className="rr-playback-time-sizer" aria-hidden="true">{endTime.toFixed(2)}s / {endTime.toFixed(2)}s</span>
                            <span className="rr-playback-time-value">{clampedRenderTime.toFixed(2)}s / {endTime.toFixed(2)}s</span>
                        </span>
                    </div>
                    <div className="ms-3">
                        <InfoHover />
                    </div>
                </div>
            </div>
        </div>
    );
};

export default RaceReplay;
