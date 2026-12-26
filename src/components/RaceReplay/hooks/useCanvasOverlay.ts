import { useRef, useCallback, useEffect, type MutableRefObject, type RefObject } from "react";
import { bisectFrameIndex, clamp01, lerp, getCharaIcon, formatSigned, mixWithWhite } from "../RaceReplay.utils";
import { buildPositionKeepSeries, teamColorFor } from "../utils/chartBuilders";
import { getSpeedUpCheckRanges } from '../utils/positionKeepUtils';
import { getSkillDurationSecs, getActiveSpeedDebuff, getRushedDebuffDurationSecs, hasTargetDebuffEffect, getActiveSpeedModifier, countGreenSkills, isAutomaticPassiveSkill } from "../utils/SkillDataUtils";
import { calculateSectionBaseSpeedWitRoll, calculateTargetSpeed, getDistanceCategory, computeGroundPowerBonus } from "../utils/speedCalculations";
import { sectionWitSpeedAddend } from '../utils/sectionWitSpeed';
import GameDataLoader from "../../../data/GameDataLoader";
import { InterpolatedFrame } from "../RaceReplay.types";
import { TrainedCharaData } from "../../../data/TrainedCharaData";
import {
    BG_OFFSET_X_PX, BG_OFFSET_Y_PX, BG_SIZE, ICON_SIZE, DOT_SIZE,
    BLOCKED_ICON_SIZE,
    SPEED_BOX_WIDTH, SPEED_BOX_HEIGHT, SPEED_BOX_BG, SPEED_BOX_BORDER, SPEED_BOX_TEXT, SPEED_BOX_FONT_SIZE,
    OVERLAY_INSET, ACCEL_BOX_GAP_Y,
    EXCLUDE_SKILL_RE, TEMPTATION_TEXT, STACK_BASE_PX, STACK_GAP_PX,
} from "../RaceReplay.constants";
import { TEMPTATION_MODE_RUSH_BOOST } from "../utils/raceConstants";
import AssetLoader from "../../../data/AssetLoader";
import { isSkillEventTargetingFrame } from "../../../data/RaceDataUtils";
import { RaceSimulateData, RaceSimulateEventData_SimulateEventType } from "../../../data/race_data_pb";
import {
    getDetailedSkillActivationDuration,
    type DetailedHorseMetrics,
} from "../../../data/DetailedRaceSimulation";
import {
    formatRaceStateLabel,
    formatSkillDurationSuffix,
    getSkillEffectRemainingSeconds,
    isSkillLabelVisible,
    raceStateLabelIdentity,
} from "../utils/skillLabelTiming";

function dataToPixel(instance: any, x: number, y: number): [number, number] | null {
    const pixel = instance.convertToPixel?.({ xAxisId: "distance-axis", yAxisId: "lane-axis" }, [x, y]);
    if (!Array.isArray(pixel) || pixel.length < 2) return null;
    const [px, py] = pixel;
    if (!Number.isFinite(px) || !Number.isFinite(py)) return null;
    return [px, py];
}

const imgCache = new Map<string, HTMLImageElement>();
function getImg(url: string, onFirstLoad?: () => void): HTMLImageElement {
    let img = imgCache.get(url);
    if (!img) {
        img = new Image();
        if (onFirstLoad) img.onload = onFirstLoad;
        img.src = url;
        imgCache.set(url, img);
    }
    return img;
}

let _blockedIconUrl: string | null | undefined;
function getBlockedIconUrl(): string | null {
    if (_blockedIconUrl === undefined) _blockedIconUrl = AssetLoader.getBlockedIcon();
    return _blockedIconUrl;
}

function drawRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
}

function drawOverlayBox(ctx: CanvasRenderingContext2D, x: number, y: number, text: string) {
    drawRoundRect(ctx, x, y, SPEED_BOX_WIDTH, SPEED_BOX_HEIGHT, 6);
    ctx.fillStyle = SPEED_BOX_BG;
    ctx.fill();
    ctx.strokeStyle = SPEED_BOX_BORDER;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = SPEED_BOX_TEXT;
    ctx.font = `700 ${SPEED_BOX_FONT_SIZE}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x + SPEED_BOX_WIDTH / 2, y + SPEED_BOX_HEIGHT / 2);
}

function isHeuristicLabel(name: string): boolean {
    return name === "Pace Up"
        || name === "Pace Down"
        || name === "Pace Up EX"
        || name === "Speed Up"
        || name === "Overtake"
        || name === "Downhill Mode"
        || name === "Fully Charged";
}

interface CanvasOverlayParams {
    raceData: RaceSimulateData;
    raceHorseInfo: any[];
    frames: any[];
    displayNames: Record<number, string>;
    horseInfoByIdx: Record<number, any>;
    trainerColors: Record<number, string> | undefined;
    characterVisibility: Record<string, 0 | 1 | 2>;
    hoveredLegendName: string | null;
    toggles: {
        speed: boolean;
        accel: boolean;
        blocked: boolean;
        skills: boolean;
        heuristics: boolean;
        skillDuration: boolean;
        positionKeep: boolean;
    };
    maxHpByIdx: Record<number, number>;
    goalInX: number;
    trainedCharaByIdx: Record<number, TrainedCharaData>;
    oonigeByIdx: Record<number, boolean>;
    lastSpurtStartDistances: Record<number, number>;
    trackSlopes: any[];
    skillActivations: Record<number, { time: number; name: string; param: number[] }[]> | undefined;
    passiveStatModifiers: Record<number, { speed: number; stamina: number; power: number; guts: number; wisdom: number }> | undefined;
    combinedOtherEvents: Record<number, { time: number; duration: number; name: string }[]>;
    selectedTrackId: string | null;
    startDelayByIdx: Record<number, number>;
    cameraWindow: number;
    yMaxWithHeadroom: number;
    groundCondition?: number;
    sectionWitRollsByFrameOrder?: Map<number, number[]>;
    authoritativeHorseMetrics?: Record<number, DetailedHorseMetrics>;
}

function telemetryIndex(times: number[] | undefined, time: number): number {
    if (!times?.length) return -1;
    let lo = 0, hi = times.length - 1;
    while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (times[mid] <= time) lo = mid;
        else hi = mid - 1;
    }
    return lo;
}

function isAuthoritativelyFrontBlocked(metrics: DetailedHorseMetrics | undefined, time: number): boolean | undefined {
    if (!metrics?.frontBlockSpans) return undefined;
    return metrics.frontBlockSpans.some(span => time >= span.startTime && time < span.endTime);
}

function activeSpan<T extends { startTime: number; endTime: number }>(
    spans: T[] | undefined, time: number,
): T | undefined {
    return spans?.find(span => time >= span.startTime && time < span.endTime);
}

const POSITION_KEEP_MODE_NAMES = ["None", "Speed Up", "Overtake", "Pace Up", "Pace Down", "Pace Up EX"];

function activationTargetsFrame(p: CanvasOverlayParams, activation: { time: number; param: number[] }, frameOrder: number): boolean {
    return isSkillEventTargetingFrame(p.raceData, {
        type: RaceSimulateEventData_SimulateEventType.SKILL,
        frameTime: activation.time,
        param: activation.param,
        paramCount: activation.param.length,
    } as any, frameOrder, p.raceHorseInfo);
}

function authoritativeActivationDuration(
    p: CanvasOverlayParams,
    activation: { time: number; param: number[] },
): number | undefined {
    const ownerIndex = activation.param[0];
    const skillId = activation.param[1];
    return getDetailedSkillActivationDuration(
        p.authoritativeHorseMetrics?.[ownerIndex]?.activeSkillSpans,
        skillId,
        activation.time,
        activation.param?.[3],
    );
}

type OverlayPopupLabel = {
    text: string;
    bg: string;
};

export type HorseHoverEntry = {
    idx: number;
    cx: number; cy: number;
    speed: number; accel: number;
    hp: number; maxHp: number;
    distance: number; lanePosition: number;
    startDelay: number;
    targetSpeedMin?: number;
    targetSpeedMax?: number;
    sectionNumber?: number;
    sectionBaseSpeedAddend?: number;
    sectionBaseSpeedPercentage?: number;
    blockedByName?: string;
    positionKeepReferenceName?: string;
    positionKeepDecision?: string;
    speedUpCheckRange?: number;
};

export function useCanvasOverlay(
    echartsRef: RefObject<any>,
    canvasRef: RefObject<HTMLCanvasElement | null>,
    params: CanvasOverlayParams
): { tick: (time: number) => void; interpolatedFrameRef: MutableRefObject<InterpolatedFrame>; xAxisRef: MutableRefObject<{ min: number; max: number }>; horseHoverDataRef: MutableRefObject<HorseHoverEntry[]> } {
    const paramsRef = useRef<CanvasOverlayParams>(params);
    paramsRef.current = params;

    const latestTimeRef = useRef(0);
    const redrawRef = useRef<() => void>(() => {});
    const horseHoverDataRef = useRef<HorseHoverEntry[]>([]);

    const interpolatedFrameRef = useRef<InterpolatedFrame>({
        frameIndex: 0,
        horseFrame: [],
        time: 0,
    });

    const xAxisRef = useRef({ min: 0, max: params.cameraWindow });

    const tick = useCallback((time: number) => {
        latestTimeRef.current = time;
        const instance = echartsRef.current?.getEchartsInstance?.();
        if (!instance) return;
        const currentOption = instance.getOption?.();
        if (!Array.isArray(currentOption?.xAxis) || currentOption.xAxis.length === 0) return;

        const p = paramsRef.current;
        if (!p.frames.length) return;

        const i = bisectFrameIndex(p.frames, time);
        const f0 = p.frames[i], f1 = p.frames[i + 1] ?? f0;
        const t0 = f0.time ?? 0, t1 = f1.time ?? 0;
        const a = i < p.frames.length - 1 ? clamp01((time - t0) / Math.max(1e-9, t1 - t0)) : 0;
        const cnt = Math.min(f0.horseFrame.length, f1.horseFrame.length);
        const horseFrame = Array.from({ length: cnt }, (_, idx) => {
            const h0 = f0.horseFrame[idx], h1 = f1.horseFrame[idx] ?? h0, take1 = a >= 0.5;
            return {
                distance: lerp(h0.distance ?? 0, h1.distance ?? 0, a),
                lanePosition: lerp(h0.lanePosition ?? 0, h1.lanePosition ?? 0, a),
                speed: lerp(h0.speed ?? 0, h1.speed ?? 0, a),
                hp: lerp(h0.hp ?? 0, h1.hp ?? 0, a),
                temptationMode: (take1 ? h1 : h0).temptationMode,
                blockFrontHorseIndex: (take1 ? h1 : h0).blockFrontHorseIndex,
            };
        });
        const interpolatedFrame: InterpolatedFrame = { time: lerp(t0, t1, a), horseFrame, frameIndex: i };
        interpolatedFrameRef.current = interpolatedFrame;

        const accByIdx: Record<number, number> = {};
        const f0a = p.frames[i], f1a = p.frames[i + 1];
        if (f0a && f1a) {
            const dt = Math.max(1e-9, (f1a.time ?? 0) - (f0a.time ?? 0));
            const cnt2 = Math.min(f0a.horseFrame.length, f1a.horseFrame.length);
            for (let idx = 0; idx < cnt2; idx++) {
                accByIdx[idx] = ((f1a.horseFrame[idx]?.speed ?? 0) - (f0a.horseFrame[idx]?.speed ?? 0)) / dt;
            }
        } else {
            (f0a?.horseFrame ?? []).forEach((_: any, idx: number) => { accByIdx[idx] = 0; });
        }
        Object.entries(p.authoritativeHorseMetrics ?? {}).forEach(([idxText, metrics]) => {
            const sampleIndex = telemetryIndex(metrics.sampleTimes, time);
            const acceleration = sampleIndex >= 0 ? metrics.accelerationRates?.[sampleIndex] : undefined;
            if (acceleration !== null && acceleration !== undefined) {
                // Replay overlay values use recorder units (cm/s²); simulator telemetry is m/s².
                accByIdx[+idxText] = acceleration * 100;
            }
        });

        const frontRunnerDistance = horseFrame.reduce((m: number, h: any) => Math.max(m, h?.distance ?? 0), 0);
        const lead = p.cameraWindow * 0.1;
        const front = Math.min(frontRunnerDistance, p.goalInX) + lead;
        const xMin = Math.max(0, Math.max(p.cameraWindow, front) - p.cameraWindow);
        const xMax = Math.max(p.cameraWindow, front);
        xAxisRef.current = { min: xMin, max: xMax };

        const seriesUpdate: any[] = [];
        if (p.toggles.positionKeep && p.goalInX) {
            const paceMakerSpans = Object.values(p.authoritativeHorseMetrics ?? {})[0]?.paceMakerSpans;
            const paceMakerIndex = activeSpan(paceMakerSpans, time)?.horseIndex;
            // Simulator annotations select the reference; its displayed distance still
            // comes exclusively from the normal captured replay frames.
            const referenceDistance = paceMakerIndex !== undefined
                ? interpolatedFrame.horseFrame[paceMakerIndex]?.distance ?? frontRunnerDistance
                : frontRunnerDistance;
            if (referenceDistance < (10 / 24) * p.goalInX) {
                seriesUpdate.push(buildPositionKeepSeries(referenceDistance, p.goalInX, p.yMaxWithHeadroom));
            } else {
                seriesUpdate.push({ id: "position-keep-areas", type: "scatter", markArea: { data: [] } });
            }
        }
        instance.setOption(
            {
                xAxis: { id: "distance-axis", type: "value", min: xMin, max: xMax },
                graphic: {
                    elements: [
                        { id: "distance-readout", type: "text", style: { text: `${Math.round(xMax)} m` } },
                    ],
                },
                ...(seriesUpdate.length ? { series: seriesUpdate } : {}),
            },
            { notMerge: false }
        );

        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const w = canvas.offsetWidth;
        const h = canvas.offsetHeight;
        if (w === 0 || h === 0) return;

        const dpr = window.devicePixelRatio || 1;
        canvas.width = w * dpr;
        canvas.height = h * dpr;

        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, w, h);

        type CharEntry = { idx: number; name: string; vis: 0 | 1 | 2; cx: number; cy: number; hf: any; teamColor: string; iconUrl: string };
        const charDataList: CharEntry[] = [];
        const hoverEntries: HorseHoverEntry[] = [];
        const speedUpRanges = p.toggles.positionKeep && time > 0
            ? getSpeedUpCheckRanges(horseFrame.map((horse, index) => {
                const spans = p.authoritativeHorseMetrics?.[index]?.temptationSpans;
                const runningStyle = Number(p.horseInfoByIdx[index]?.running_style ?? p.trainedCharaByIdx[index]?.rawData?.param?.runningStyle ?? 1);
                return {
                    index, distance: horse.distance, runningStyle,
                    isRunaway: p.oonigeByIdx[index] === true || runningStyle === 5,
                    temptationMode: spans !== undefined ? activeSpan(spans, time)?.mode ?? 0 : horse.temptationMode ?? 0,
                };
            }), p.goalInX)
            : new Map<number, number>();

        Object.entries(p.displayNames).forEach(([iStr, name]) => {
            const vis = (p.characterVisibility?.[name] ?? 0) as 0 | 1 | 2;
            if (vis === 2) return; // hidden
            const idx = +iStr;
            const hf = interpolatedFrame.horseFrame[idx];
            if (!hf) return;

            const info = p.horseInfoByIdx[idx] ?? {};
            const teamColor = teamColorFor(idx, info, p.trainerColors);
            const iconUrl = getCharaIcon(info?.chara_id) ?? "";
            const pixel = dataToPixel(instance, hf.distance ?? 0, hf.lanePosition ?? 0);
            if (!pixel) return;
            const [cx, cy] = pixel;

            charDataList.push({ idx, name, vis, cx, cy, hf, teamColor, iconUrl });

            // Compute target speed for hover tooltip
            let targetSpeedMin: number | undefined;
            let targetSpeedMax: number | undefined;
            let sectionNumber: number | undefined;
            let sectionBaseSpeedAddend: number | undefined;
            let sectionBaseSpeedPercentage: number | undefined;
            const trainedChara = p.trainedCharaByIdx[idx];
            const detailedMetrics = p.authoritativeHorseMetrics?.[idx];
            const detailedSampleIndex = telemetryIndex(detailedMetrics?.sampleTimes, time);
            const authoritativeTargetSpeed = detailedSampleIndex >= 0
                ? detailedMetrics?.targetSpeeds?.[detailedSampleIndex]
                : undefined;
            if (trainedChara && p.goalInX > 0) {
                const sectionIndex = Math.max(0, Math.min(23,
                    Math.floor((hf.distance ?? 0) / (p.goalInX / 24))));
                const exactSection = detailedMetrics?.baseTargetSpeedSections?.[sectionIndex];
                if (exactSection) {
                    sectionNumber = sectionIndex + 1;
                    // Some upstream versions duplicate the percentage into `random`.
                    // Derive m/s from the explicit percentage for consistent units.
                    sectionBaseSpeedAddend = sectionWitSpeedAddend(p.goalInX, exactSection.randomPercentage);
                    sectionBaseSpeedPercentage = exactSection.randomPercentage;
                }
            }
            if (authoritativeTargetSpeed !== undefined) {
                targetSpeedMin = authoritativeTargetSpeed;
                targetSpeedMax = authoritativeTargetSpeed;
            } else if (trainedChara && p.goalInX > 0) {
                const runningStyleStr = info.running_style ?? 0;
                const strategy = +runningStyleStr > 0 ? +runningStyleStr : (trainedChara.rawData?.param?.runningStyle ?? 1);
                const isOonige = p.oonigeByIdx[idx] ?? false;
                const currentDistance = hf.distance ?? 0;
                const lastSpurtDist = p.lastSpurtStartDistances[idx] ?? -1;
                const inLastSpurt = lastSpurtDist > 0 && currentDistance >= lastSpurtDist;
                const currentSlopeObj = p.trackSlopes.find((s: any) => currentDistance >= s.start && currentDistance < s.start + s.length);
                const currentSlope = currentSlopeObj?.slope ?? 0;
                const greenStats = p.passiveStatModifiers?.[idx];
                const trackSurface: number = p.selectedTrackId ? (GameDataLoader.courseData as any)[+p.selectedTrackId]?.surface ?? 0 : 0;
                const groundPowerBonus = computeGroundPowerBonus(trackSurface, p.groundCondition ?? 0);
                const learnedSkillLevelById = new Map(trainedChara.skills.map(skill => [skill.skillId, skill.level]));
                const scalingStats = { ...trainedChara, greenSkillCount: countGreenSkills(p.skillActivations?.[idx]) };
                const strategyProficiency = trainedChara.properRunningStyles[isOonige ? 1 : strategy] ?? 7;

                const sectionIndex = Math.max(0, Math.min(23, Math.floor(currentDistance / (p.goalInX / 24))));
                const sectionRoll = p.sectionWitRollsByFrameOrder?.get(idx + 1)?.[sectionIndex];
                if (sectionBaseSpeedAddend === undefined && sectionRoll !== undefined) {
                    const sectionWitRoll = calculateSectionBaseSpeedWitRoll({
                        courseDistance: p.goalInX,
                        wisdomStat: trainedChara.wiz,
                        strategyProficiency,
                        mood: info.motivation ?? 3,
                        wisdomBonus: greenStats?.wisdom ?? 0,
                        roll: sectionRoll,
                    });
                    sectionNumber = sectionIndex + 1;
                    sectionBaseSpeedAddend = sectionWitRoll.speedAddend;
                    sectionBaseSpeedPercentage = sectionWitRoll.percentage;
                }

                let activeSpeedBuff = 0;
                (p.skillActivations?.[idx] ?? []).forEach((s: any) => {
                    const skillId = s.param[1];
                    const duration = getSkillDurationSecs(skillId, p.goalInX, s.time, s.param?.[2], s.param?.[3]);
                    if (time >= s.time && time < s.time + duration) {
                        activeSpeedBuff += getActiveSpeedModifier(
                            skillId,
                            s.param?.[3],
                            s.skillLevel ?? learnedSkillLevelById.get(skillId),
                            scalingStats
                        );
                    }
                });

                let activeSpeedDebuff = 0;
                Object.values(p.skillActivations ?? {}).flat().forEach((s: any) => {
                    if (!activationTargetsFrame(p, s, idx)) return;
                    if ((p.skillActivations?.[idx] ?? []).some((self: any) => self === s)) return;
                    const skillId = s.param[1];
                    const debuff = getActiveSpeedDebuff(skillId, s.param?.[3]);
                    if (debuff <= 0) return;
                    const dur = getSkillDurationSecs(skillId, p.goalInX, s.time, s.param?.[2], s.param?.[3]);
                    if (time >= s.time && time < s.time + dur) activeSpeedDebuff += debuff;
                });

                let isSpotStruggle = false, isDueling = false, isRushed = false, rushedType = 0;
                let isPaceUp = false, isPaceDown = false, isSpeedUp = false, isOvertake = false;
                const exactTemptationSpan = activeSpan(detailedMetrics?.temptationSpans, time);
                const tempMode = exactTemptationSpan?.mode ?? hf.temptationMode ?? 0;
                if (exactTemptationSpan || tempMode > 0) {
                    isRushed = true;
                    if (tempMode === TEMPTATION_MODE_RUSH_BOOST) rushedType = 2;
                }
                (p.combinedOtherEvents[idx] ?? []).forEach(evt => {
                    if (time >= evt.time && time < evt.time + evt.duration) {
                        const evtName = evt.name ?? "";
                        if (evtName.includes("Spot Struggle") || evtName.includes("Competes (Pos)")) isSpotStruggle = true;
                        if (evtName.includes("Dueling") || evtName.includes("Competes (Speed)")) isDueling = true;
                        if (evtName.includes("Rushed")) { isRushed = true; if (evtName.includes("Boost")) rushedType = 2; }
                        if (evtName === "Pace Up" || evtName === "Pace Up EX") isPaceUp = true;
                        if (evtName === "Pace Down") isPaceDown = true;
                        if (evtName === "Speed Up") isSpeedUp = true;
                        if (evtName === "Overtake") isOvertake = true;
                    }
                });

                const res = calculateTargetSpeed({
                    courseDistance: p.goalInX,
                    courseId: p.selectedTrackId ? +p.selectedTrackId : undefined,
                    currentDistance,
                    speedStat: trainedChara.speed,
                    wisdomStat: trainedChara.wiz,
                    powerStat: trainedChara.pow,
                    gutsStat: trainedChara.guts,
                    staminaStat: trainedChara.stamina,
                    strategy,
                    distanceProficiency: trainedChara.properDistances[getDistanceCategory(p.goalInX)] ?? 1,
                    strategyProficiency,
                    mood: info.motivation ?? 3,
                    isOonige,
                    inLastSpurt,
                    slope: currentSlope,
                    greenSkillBonuses: greenStats ? { ...greenStats, power: greenStats.power + groundPowerBonus } : { speed: 0, stamina: 0, power: groundPowerBonus, guts: 0, wisdom: 0 },
                    activeSpeedBuff,
                    activeSpeedDebuff,
                    isSpotStruggle,
                    isDueling,
                    isRushed,
                    rushedType,
                    isPaceUp,
                    isPaceDown,
                    isSpeedUp,
                    isOvertake,
                });
                targetSpeedMin = res.min;
                targetSpeedMax = res.max;
            }

            const blockingSpan = activeSpan(detailedMetrics?.frontBlockSpans, time);
            const referenceSpan = activeSpan(detailedMetrics?.positionKeepReferenceSpans, time);
            const recentDecision = detailedMetrics?.positionKeepDecisions
                ?.filter(decision => decision.time <= time && time - decision.time < 2)
                .at(-1);
            const decisionMode = recentDecision
                ? POSITION_KEEP_MODE_NAMES[recentDecision.attemptedMode] ?? `Mode ${recentDecision.attemptedMode}`
                : undefined;
            const decisionRoll = recentDecision?.roll != null && recentDecision.threshold != null
                ? ` (${recentDecision.roll.toFixed(3)} vs ${recentDecision.threshold.toFixed(3)})`
                : "";
            hoverEntries.push({
                idx, cx, cy,
                speed: hf.speed ?? 0,
                accel: accByIdx[idx] ?? 0,
                hp: hf.hp ?? 0,
                maxHp: p.maxHpByIdx[idx] ?? 0,
                distance: hf.distance ?? 0,
                lanePosition: hf.lanePosition ?? 0,
                startDelay: p.startDelayByIdx[idx] ?? 0,
                targetSpeedMin,
                targetSpeedMax,
                sectionNumber,
                sectionBaseSpeedAddend,
                sectionBaseSpeedPercentage,
                blockedByName: blockingSpan
                    ? p.displayNames[blockingSpan.blockerHorseIndex] ?? `Uma ${blockingSpan.blockerHorseIndex + 1}`
                    : undefined,
                positionKeepReferenceName: referenceSpan
                    ? p.displayNames[referenceSpan.referenceHorseIndex]
                        ?? `Uma ${referenceSpan.referenceHorseIndex + 1}`
                    : undefined,
                positionKeepDecision: recentDecision
                    ? `${decisionMode}: ${({ Started: "Started", FailedRoll: "Failed roll", Rejected: "Rejected", NoMode: "No mode" } as Record<string, string>)[recentDecision.outcome] ?? recentDecision.outcome}${decisionRoll}`
                    : undefined,
                speedUpCheckRange: speedUpRanges.get(idx),
            });
        });
        horseHoverDataRef.current = hoverEntries;

        // Draw rear check boundaries below portraits, including recorded clips.
        // Convert meter endpoints through the camera's axes.
        if (speedUpRanges.size) {
            const left = dataToPixel(instance, xMin, 0)?.[0];
            const right = dataToPixel(instance, xMax, 0)?.[0];
            const top = dataToPixel(instance, xMin, p.yMaxWithHeadroom)?.[1];
            const bottom = dataToPixel(instance, xMin, 0)?.[1];
            if (left !== undefined && right !== undefined && top !== undefined && bottom !== undefined) {
                ctx.save();
                ctx.beginPath(); ctx.rect(left, 0, right - left, h); ctx.clip();
                for (const { idx, vis, cx, cy, hf, teamColor } of charDataList) {
                    const range = speedUpRanges.get(idx);
                    if (range === undefined) continue;
                    const rear = dataToPixel(instance, hf.distance - range, hf.lanePosition);
                    if (!rear) continue;
                    const opacity = vis === 1 ? 0.3 : 1;
                    ctx.globalAlpha = opacity * 0.95;
                    ctx.setLineDash([1, 7]); ctx.lineCap = 'round';
                    ctx.beginPath(); ctx.moveTo(rear[0], top); ctx.lineTo(rear[0], bottom);
                    ctx.strokeStyle = '#07101b'; ctx.lineWidth = 5; ctx.stroke();
                    ctx.strokeStyle = mixWithWhite(teamColor, 0.45); ctx.lineWidth = 2.5; ctx.stroke();
                    ctx.setLineDash([]); ctx.lineCap = 'butt';
                    ctx.globalAlpha = opacity;
                    ctx.beginPath();
                    ctx.moveTo(rear[0], cy); ctx.lineTo(cx, cy);
                    ctx.moveTo(cx, cy - 6); ctx.lineTo(cx, cy + 6);
                    ctx.strokeStyle = '#0b111b'; ctx.lineWidth = 5; ctx.stroke();
                    ctx.strokeStyle = teamColor; ctx.lineWidth = 2; ctx.stroke();
                }
                ctx.restore();
            }
        }

        // Two-pass draw: dim characters (vis=1) rendered first (below), then visible (vis=0)
        for (const targetVis of [1, 0] as const) {
            for (const { idx, name, vis, cx, cy, hf, teamColor, iconUrl } of charDataList) {
                if (vis !== targetVis) continue;

                if (vis === 1) ctx.globalAlpha = 0.3;

                if (iconUrl) {
                    ctx.beginPath();
                    ctx.arc(cx + BG_OFFSET_X_PX, cy + BG_OFFSET_Y_PX, BG_SIZE / 2, 0, 2 * Math.PI);
                    ctx.fillStyle = teamColor;
                    ctx.fill();

                    const img = getImg(iconUrl, redrawRef.current);
                    if (img.complete && img.naturalWidth > 0) {
                        ctx.drawImage(img, cx - ICON_SIZE / 2, cy - ICON_SIZE / 2, ICON_SIZE, ICON_SIZE);
                    }
                } else {
                    ctx.beginPath();
                    ctx.arc(cx, cy, DOT_SIZE / 2, 0, 2 * Math.PI);
                    ctx.fillStyle = teamColor;
                    ctx.fill();
                    ctx.strokeStyle = "#000";
                    ctx.lineWidth = 1;
                    ctx.stroke();
                }

                const authoritativeBlocked = isAuthoritativelyFrontBlocked(p.authoritativeHorseMetrics?.[idx], time);
                const isBlocked = p.toggles.blocked && (authoritativeBlocked
                    ?? (hf.blockFrontHorseIndex != null && hf.blockFrontHorseIndex !== -1));
                if (isBlocked) {
                    const blockedUrl = getBlockedIconUrl();
                    if (blockedUrl) {
                        const img = getImg(blockedUrl, redrawRef.current);
                        if (img.complete && img.naturalWidth > 0) {
                            const bx = cx + (iconUrl ? ICON_SIZE : DOT_SIZE) / 2 - BLOCKED_ICON_SIZE;
                            const by = cy + (iconUrl ? ICON_SIZE : DOT_SIZE) / 2 - BLOCKED_ICON_SIZE;
                            ctx.drawImage(img, bx, by, BLOCKED_ICON_SIZE, BLOCKED_ICON_SIZE);
                        }
                    }
                }

                const baseSize = iconUrl ? ICON_SIZE : DOT_SIZE;
                const speedRectX = cx - baseSize / 2 + OVERLAY_INSET;
                const speedRectY = cy + baseSize / 2 - SPEED_BOX_HEIGHT - OVERLAY_INSET;
                const accelRectX = speedRectX;
                const accelRectY = speedRectY - SPEED_BOX_HEIGHT - ACCEL_BOX_GAP_Y;

                if (p.toggles.speed) {
                    drawOverlayBox(ctx, speedRectX, speedRectY, ((hf.speed ?? 0) / 100).toFixed(2));
                }
                if (p.toggles.accel) {
                    drawOverlayBox(ctx, accelRectX, accelRectY, formatSigned(accByIdx[idx] ?? 0));
                }

                if (p.hoveredLegendName === name) {
                    ctx.globalAlpha = 1.0;
                    ctx.beginPath();
                    ctx.arc(cx, cy, baseSize / 2 + 4, 0, 2 * Math.PI);
                    ctx.strokeStyle = "#fff";
                    ctx.lineWidth = 2.5;
                    ctx.stroke();
                }

                if (vis === 1) ctx.globalAlpha = 1.0;
            }
        }

        if (p.toggles.skills || p.toggles.heuristics) {
          for (const targetVis of [1, 0] as const) {
            Object.entries(p.displayNames).forEach(([iStr, name]) => {
                const vis = (p.characterVisibility?.[name] ?? 0) as 0 | 1 | 2;
                if (vis === 2) return; // hidden
                if (vis !== targetVis) return;
                const idx = +iStr;
                const hf = interpolatedFrame.horseFrame[idx];
                if (!hf) return;

                const info = p.horseInfoByIdx[idx] ?? {};
                const teamColor = teamColorFor(idx, info, p.trainerColors);
                const bgColor = mixWithWhite(teamColor, 0.9);
                const pixel = dataToPixel(instance, hf.distance ?? 0, hf.lanePosition ?? 0);
                if (!pixel) return;
                const [cx, cy] = pixel;

                const labels: OverlayPopupLabel[] = [];
                const labelIdentities = new Set<string>();
                const addUniqueLabel = (identity: string, label: OverlayPopupLabel) => {
                    if (labelIdentities.has(identity)) return;
                    labelIdentities.add(identity);
                    labels.push(label);
                };
                const mergedSkillLabels = new Map<string, {
                    name: string;
                    bg: string;
                    count: number;
                    remaining: number;
                    sortOrder: number;
                    prefix: string;
                }>();
                const addMergedSkillLabel = (
                    name: string,
                    bg: string,
                    remaining: number,
                    sortOrder: number,
                    prefix: string = "",
                ) => {
                    const key = `${bg}::${prefix}::${name}`;
                    const existing = mergedSkillLabels.get(key);
                    if (existing) {
                        existing.count += 1;
                        existing.remaining = Math.max(existing.remaining, remaining);
                        existing.sortOrder = Math.min(existing.sortOrder, sortOrder);
                        return;
                    }
                    mergedSkillLabels.set(key, { name, bg, count: 1, remaining, sortOrder, prefix });
                };

                const authoritativeTemptationSpans = p.authoritativeHorseMetrics?.[idx]?.temptationSpans;
                const hasAuthoritativeTemptationSpans = authoritativeTemptationSpans !== undefined;
                const exactTemptationSpan = activeSpan(authoritativeTemptationSpans, time);
                const mode = hasAuthoritativeTemptationSpans
                    ? exactTemptationSpan?.mode ?? 0
                    : hf.temptationMode ?? 0;
                const hasActiveFrenziedRushedTimer = !hasAuthoritativeTemptationSpans && (p.combinedOtherEvents[idx] ?? []).some(e =>
                    e.name === "Rushed (Frenzied)" && time >= e.time && time < e.time + e.duration
                );
                if (p.toggles.skills && !hasAuthoritativeTemptationSpans && (mode || hasActiveFrenziedRushedTimer)) {
                    const text = mode ? TEMPTATION_TEXT[mode] ?? "Rushed" : "Rushed";
                    addUniqueLabel(`state:${raceStateLabelIdentity(text)}`, { text, bg: bgColor });
                }

                if (p.toggles.skills) {
                    const authoritativeSkillSpans = p.authoritativeHorseMetrics?.[idx]?.activeSkillSpans;
                    (p.skillActivations?.[idx] ?? [])
                        .map(s => ({
                            activation: s,
                            duration: getDetailedSkillActivationDuration(
                                authoritativeSkillSpans,
                                s.param[1],
                                s.time,
                                s.param?.[3],
                            ) ?? getSkillDurationSecs(s.param[1], p.goalInX, s.time, s.param?.[2], s.param?.[3]),
                        }))
                        .filter(({ activation: s, duration }) =>
                            isSkillLabelVisible(s.time, duration, time)
                            && !isAutomaticPassiveSkill(s.param[1])
                            && !EXCLUDE_SKILL_RE.test(s.name)
                        )
                        .sort((a, b) => a.activation.time - b.activation.time
                            || a.activation.name.localeCompare(b.activation.name))
                        .forEach(({ activation: s, duration }) => {
                            const remaining = getSkillEffectRemainingSeconds(s.time, duration, time);
                            addMergedSkillLabel(s.name, bgColor, remaining, s.time);
                        });

                    Object.values(p.skillActivations ?? {}).flat()
                        .filter(s => {
                            if (!activationTargetsFrame(p, s, idx)) return false;
                            if ((p.skillActivations?.[idx] ?? []).some((self: any) => self === s)) return false;
                            if (!hasTargetDebuffEffect(s.param[1], s.param?.[3])) return false;
                            const authoritativeDuration = authoritativeActivationDuration(p, s);
                            const dur = authoritativeDuration ?? (
                                getRushedDebuffDurationSecs(s.param[1], s.param?.[3])
                                || getSkillDurationSecs(s.param[1], p.goalInX, s.time, s.param?.[2], s.param?.[3])
                            );
                            return isSkillLabelVisible(s.time, dur, time)
                                && !isAutomaticPassiveSkill(s.param[1])
                                && !EXCLUDE_SKILL_RE.test(s.name);
                        })
                        .forEach(s => {
                            const authoritativeDuration = authoritativeActivationDuration(p, s);
                            const dur = authoritativeDuration ?? (
                                getRushedDebuffDurationSecs(s.param[1], s.param?.[3])
                                || getSkillDurationSecs(s.param[1], p.goalInX, s.time, s.param?.[2], s.param?.[3])
                            );
                            const remaining = getSkillEffectRemainingSeconds(s.time, dur, time);
                            addMergedSkillLabel(s.name, "#ffcccb", remaining, s.time, "↓ ");
                        });

                    Array.from(mergedSkillLabels.values())
                        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
                        .forEach(label => {
                            const countSuffix = label.count > 1 ? ` x${label.count}` : "";
                            const durationSuffix = formatSkillDurationSuffix(label.remaining, p.toggles.skillDuration);
                            addUniqueLabel(`skill:${label.prefix}${label.name}`, {
                                text: `${label.prefix}${label.name}${countSuffix}${durationSuffix}`,
                                bg: label.bg,
                            });
                        });
                }

                (p.combinedOtherEvents[idx] ?? [])
                    .filter(e => {
                        if (time < e.time || time >= e.time + e.duration) return false;
                        if (e.name === "Rushed (Frenzied)") return false;
                        return p.toggles.skills || (p.toggles.heuristics && isHeuristicLabel(e.name));
                    })
                    .sort((a, b) => a.time - b.time || a.name.localeCompare(b.name))
                    .forEach(e => {
                        addUniqueLabel(`state:${raceStateLabelIdentity(e.name)}`, {
                            text: formatRaceStateLabel(
                                e.name,
                                e.time,
                                e.duration,
                                time,
                                p.toggles.skillDuration,
                            ),
                            bg: bgColor,
                        });
                    });

                if (labels.length === 0) return;

                if (vis === 1) ctx.globalAlpha = 0.3;

                const boxH = 20;
                ctx.font = "12px sans-serif";
                let labelY = cy - STACK_BASE_PX - boxH / 2;

                for (const lbl of labels) {
                    const textW = ctx.measureText(lbl.text).width;
                    const boxW = textW + 12;
                    const boxX = cx - boxW / 2;
                    const boxY = labelY - boxH / 2;

                    drawRoundRect(ctx, boxX, boxY, boxW, boxH, 5);
                    ctx.fillStyle = lbl.bg;
                    ctx.fill();
                    ctx.strokeStyle = "#000";
                    ctx.lineWidth = 1;
                    ctx.stroke();

                    ctx.fillStyle = "#000";
                    ctx.textAlign = "center";
                    ctx.textBaseline = "middle";
                    ctx.fillText(lbl.text, cx, labelY);

                    labelY -= STACK_GAP_PX;
                }

                if (vis === 1) ctx.globalAlpha = 1.0;
            });
          }
        }

        ctx.restore();
    }, [echartsRef, canvasRef]);

    useEffect(() => { redrawRef.current = () => tick(latestTimeRef.current); }, [tick]);

    return { tick, interpolatedFrameRef, xAxisRef, horseHoverDataRef };
}
