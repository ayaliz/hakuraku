import React from 'react';
import { Modal, OverlayTrigger, Tooltip } from 'react-bootstrap';
import { CharaTableData } from './types';
import AssetLoader from "../../../../data/AssetLoader";
import GameDataLoader from "../../../../data/GameDataLoader";
import { getSkillDef } from "../../../RaceReplay/utils/SkillDataUtils";
import { courseCornerNumber } from '../../../RaceReplay/utils/courseCornerNumber';
import './SkillBreakdownModal.css';
import { layoutTrackLabels } from './trackLabelLayout';

interface DistanceMarker {
    distance: number;
    text: string;
    slope?: boolean;
    color?: string;
}

const TrackDistanceMarkers: React.FC<{
    markers: DistanceMarker[];
    totalDistance: number;
    onLabelSpace: (height: number) => void;
}> = ({ markers, totalDistance, onLabelSpace }) => {
    const container = React.useRef<HTMLDivElement>(null);
    const [layout, setLayout] = React.useState<ReturnType<typeof layoutTrackLabels>>([]);
    React.useLayoutEffect(() => {
        const element = container.current;
        if (!element) return;
        const measure = () => {
            const width = element.getBoundingClientRect().width;
            if (width <= 0) return;
            const texts = element.querySelectorAll<HTMLElement>('[data-distance-label]');
            const next = layoutTrackLabels(markers.map((marker, index) => ({
                position: marker.distance / totalDistance * width,
                width: texts[index].getBoundingClientRect().width,
                preferredRow: marker.slope ? 1 : 0,
            })), width);
            setLayout(next);
            onLabelSpace(Math.max(34, ...next.map(label => (label.row + 1) * 17 + 4)));
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, [markers, totalDistance, onLabelSpace]);
    return <div className="sbm-distance-markers" ref={container}>
        {markers.map((marker, index) => {
            const row = layout[index]?.row ?? (marker.slope ? 1 : 0);
            const top = -(row + 1) * 17;
            return <React.Fragment key={`${marker.text}-${index}`}>
                <div className={marker.slope ? 'sbm-slope-line' : 'sbm-marker-line'} style={{
                    left: `${marker.distance / totalDistance * 100}%`,
                    top: top + 15, height: `calc(100% + ${-top - 15}px)`,
                    ...(marker.color ? { backgroundColor: marker.color, opacity: 0.6 } : {}),
                }} />
                <div data-distance-label className={marker.slope ? 'sbm-slope-text' : 'sbm-marker-text'} style={{
                    left: layout[index] ? `${layout[index].left}px` : `${marker.distance / totalDistance * 100}%`,
                    top, color: marker.color,
                }}>{marker.text}</div>
            </React.Fragment>;
        })}
    </div>;
};

interface SkillBreakdownModalProps {
    show: boolean;
    onHide: () => void;
    charaData: CharaTableData;
    courseId?: number;
}

const SegmentDistanceLabels: React.FC<{
    distances: number[];
    totalDistance: number;
    onLabelSpace: (height: number) => void;
}> = ({ distances, totalDistance, onLabelSpace }) => {
    const container = React.useRef<HTMLDivElement>(null);
    const [layout, setLayout] = React.useState<ReturnType<typeof layoutTrackLabels>>([]);
    const [height, setHeight] = React.useState(18);
    React.useLayoutEffect(() => {
        const element = container.current;
        if (!element) return;
        const measure = () => {
            const width = element.getBoundingClientRect().width;
            if (width <= 0) return;
            const texts = element.querySelectorAll<HTMLElement>('[data-segment-distance]');
            const next = layoutTrackLabels(distances.map((distance, index) => ({
                position: distance / totalDistance * width,
                width: texts[index].getBoundingClientRect().width,
                preferredRow: 0,
            })), width);
            const nextHeight = Math.max(18, ...next.map(label => (label.row + 1) * 14 + 4));
            setLayout(next);
            setHeight(nextHeight);
            onLabelSpace(nextHeight);
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, [distances, totalDistance, onLabelSpace]);
    return <div className="sbm-segment-distances" ref={container} style={{ height }}>
        {distances.map((distance, index) => {
            const row = layout[index]?.row ?? 0;
            return <React.Fragment key={distance}>
                <div className="sbm-segment-distance-tick" style={{
                    left: `${distance / totalDistance * 100}%`, height: row * 14 + 3,
                }} />
                <div data-segment-distance className="sbm-segment-label" style={{
                    left: layout[index] ? `${layout[index].left}px` : `${distance / totalDistance * 100}%`,
                    top: row * 14 + 3,
                }}>{Math.round(distance)}m</div>
            </React.Fragment>;
        })}
    </div>;
};

const TrackVisualization: React.FC<{
    courseId?: number;
    totalDistance: number;
    onLabelSpace: (height: number) => void;
}> = ({ courseId, totalDistance, onLabelSpace }) => {
    if (!courseId) return null;
    let courseData: any;
    try {
        courseData = GameDataLoader.courseData[courseId];
    } catch {
        return null;
    }
    if (!courseData) return null;

    const p1 = totalDistance / 6;
    const p2 = totalDistance * 2 / 3;
    const p3 = totalDistance * 5 / 6;

    const criticalPoints = new Set([0, totalDistance]);
    (courseData.slopes || []).forEach((s: any) => {
        criticalPoints.add(Math.min(totalDistance, s.start));
        criticalPoints.add(Math.min(totalDistance, Math.max(0, s.start + s.length)));
    });
    const sortedPoints = Array.from(criticalPoints).sort((a, b) => a - b);

    let elevation = 0;
    const pathObj = [{ x: 0, y: 0 }];
    let maxElevation = 0;
    let minElevation = 0;

    for (let i = 0; i < sortedPoints.length - 1; i++) {
        const start = sortedPoints[i];
        const end = sortedPoints[i + 1];
        const mid = (start + end) / 2;
        const activeSlope = (courseData.slopes || []).find((s: any) => mid >= s.start && mid <= s.start + s.length);
        const slopeVal = activeSlope ? activeSlope.slope / 10000 : 0;

        elevation += (end - start) * slopeVal;
        pathObj.push({ x: end, y: elevation });
        if (elevation > maxElevation) maxElevation = elevation;
        if (elevation < minElevation) minElevation = elevation;
    }

    const h = 40;
    const range = Math.max(1, maxElevation - minElevation);
    const getY = (y: number) => ((maxElevation - y) / range) * (h - 10) + 5;

    const pathD = `M 0 ${h} ` + pathObj.map(p => `L ${(p.x / totalDistance) * 100} ${getY(p.y)}`).join(" ") + ` L 100 ${h} Z`;

    const markers: DistanceMarker[] = [p1, p2, p3].map(distance => ({ distance, text: `${Math.round(distance)}m` }));
    for (const distance of sortedPoints.filter(p => p > 0 && p < totalDistance)) {
        const slope = (courseData.slopes || []).find((s: any) =>
            (s.start === distance || s.start + s.length === distance) && s.slope !== 0);
        if (!slope) continue;
        const isUp = slope.slope > 0;
        markers.push({ distance, text: `${isUp ? '↑' : '↓'}${Math.round(distance)}m`, slope: true,
            color: isUp ? '#fbbf24' : '#60a5fa' });
    }

    return (
        <div className="sbm-vis-wrapper">
            <div className="sbm-phase-map">
                <svg width="100%" height="100%" viewBox="0 0 100 40" preserveAspectRatio="none" className="sbm-phase-svg">
                    <defs>
                        <clipPath id={`track-clip-${courseId}`}>
                            <path d={pathD} />
                        </clipPath>
                    </defs>
                    <g clipPath={`url(#track-clip-${courseId})`}>
                        <rect x="0" y="0" width={`${(p1 / totalDistance) * 100}`} height="40" fill="#3B82F6" opacity="0.8" />
                        <rect x={`${(p1 / totalDistance) * 100}`} y="0" width={`${((p2 - p1) / totalDistance) * 100}`} height="40" fill="#10B981" opacity="0.8" />
                        <rect x={`${(p2 / totalDistance) * 100}`} y="0" width={`${((p3 - p2) / totalDistance) * 100}`} height="40" fill="#F59E0B" opacity="0.8" />
                        <rect x={`${(p3 / totalDistance) * 100}`} y="0" width={`${((totalDistance - p3) / totalDistance) * 100}`} height="40" fill="#EF4444" opacity="0.8" />
                    </g>
                </svg>
                <TrackDistanceMarkers markers={markers} totalDistance={totalDistance} onLabelSpace={onLabelSpace} />
            </div>
        </div>
    );
};

const SkillBreakdownModal: React.FC<SkillBreakdownModalProps> = ({ show, onHide, charaData, courseId }) => {
    const totalDistance = charaData.raceDistance;
    const [hoveredIdx, setHoveredIdx] = React.useState<number | null>(null);
    const [labelSpace, setLabelSpace] = React.useState(28);
    const [segmentLabelSpace, setSegmentLabelSpace] = React.useState(18);

    // Sort events by time
    const rawEvents = (charaData.skillEvents ?? [])
        .slice()
        .sort((a, b) => a.time - b.time);

    let validEvents: any[] = [];
    const zeroMEvents = rawEvents.filter(e => e.startDistance === 0 && e.durationSecs === 0);
    const otherEvents = rawEvents.filter(e => !(e.startDistance === 0 && e.durationSecs === 0));

    if (zeroMEvents.length > 1) {
        validEvents.push({
            isGroupedZeroM: true,
            name: `${zeroMEvents.length} Start Skills`,
            events: zeroMEvents,
            startDistance: 0,
            endDistance: Math.max(...zeroMEvents.map(e => e.endDistance)),
            durationSecs: Math.max(...zeroMEvents.map(e => e.durationSecs)),
            isInstant: false,
            isMode: false,
            time: 0
        });
        validEvents.push(...otherEvents);
    } else {
        validEvents = rawEvents;
    }

    return (
        <Modal show={show} onHide={onHide} size="lg" centered>
            <Modal.Header closeButton closeVariant="white">
                <Modal.Title>Skill Activation Breakdown</Modal.Title>
            </Modal.Header>
            <div className="sbm-header-container" style={{
                '--sbm-label-space': `${labelSpace}px`,
                '--sbm-segment-label-space': `${segmentLabelSpace}px`,
            } as React.CSSProperties}>
                {/* Left Labels Column */}
                <div className="sbm-labels">
                    <div className="sbm-label-course">
                        Course Layout
                    </div>
                    {charaData.positionHistory && charaData.positionHistory.length > 0 && (
                        <div className="sbm-label-pos">
                            Race Position
                        </div>
                    )}
                </div>

                <div className="sbm-visualizer">
                    <TrackVisualization courseId={courseId} totalDistance={totalDistance} onLabelSpace={setLabelSpace} />
                    {(() => {
                        let courseData: any;
                        try { courseData = GameDataLoader.courseData[courseId!]; } catch { return null; }
                        const segments: { start: number; end: number; type: 'straight' | 'corner'; label: string; fullLabel: string }[] = [];
                        const corners = courseData?.corners || [];
                        corners.forEach((c: any, index: number) => {
                            const number = courseCornerNumber(index, corners.length);
                            const label = `C${number}`;
                            const fullLabel = `Corner ${number}`;
                            segments.push({ start: c.start, end: c.start + c.length, type: 'corner', label, fullLabel });
                        });
                        const straights = courseData?.straights || [];
                        straights.forEach((s: any, index: number) => {
                            const label = `S${index + 1}`;
                            const fullLabel = `Straight ${index + 1}`;
                            segments.push({ start: s.start, end: s.end, type: 'straight', label, fullLabel });
                        });
                        segments.sort((a, b) => a.start - b.start);
                        const validSegments = segments.filter(s => s.start < totalDistance).map(s => ({ ...s, end: Math.min(s.end, totalDistance) }));
                        return (
                            <div className="sbm-segments-container">
                                <div className="sbm-segments-bar">
                                    {validSegments.map((s, i) => {
                                        const widthPct = ((s.end - s.start) / totalDistance) * 100;
                                        if (widthPct <= 0) return null;
                                        return (
                                            <div key={i} className="sbm-segment" style={{
                                                left: `${s.start / totalDistance * 100}%`,
                                                width: `${widthPct}%`,
                                                backgroundColor: s.type === 'straight' ? '#A3E635' : '#10B981',
                                                borderRight: i < validSegments.length - 1 ? '1px solid rgba(0,0,0,0.2)' : 'none',
                                            }} title={`${s.fullLabel} (${Math.round(s.start)}m - ${Math.round(s.end)}m)`}>
                                                {s.label}
                                            </div>
                                        );
                                    })}
                                </div>
                                <SegmentDistanceLabels
                                    distances={Array.from(new Set([0, ...validSegments.map(s => s.start), totalDistance])).sort((a, b) => a - b)}
                                    totalDistance={totalDistance}
                                    onLabelSpace={setSegmentLabelSpace}
                                />
                            </div>
                        );
                    })()}

                    {charaData.positionHistory && charaData.positionHistory.length > 0 && (
                        <div className="sbm-pos-container">
                            {charaData.positionHistory.map((p, i) => {
                                const widthPct = ((p.endDistance - p.startDistance) / totalDistance) * 100;
                                if (widthPct <= 0) return null;

                                const rankColors = [
                                    '#fbbf24', '#cbd5e1', '#b45309', '#3b82f6', '#10b981', '#a855f7', '#ec4899', '#ef4444',
                                    '#f97316', '#84cc16', '#14b8a6', '#0ea5e9', '#6366f1', '#d946ef', '#f43f5e', '#8b5cf6',
                                    '#059669', '#dc2626'
                                ];
                                const rankColor = p.rank === 1 ? '#fbbf24' : rankColors[(p.rank - 1) % rankColors.length];

                                return (
                                    <div key={`pos-${i}`} className="sbm-pos-segment" style={{
                                        width: `${widthPct}%`,
                                        backgroundColor: rankColor,
                                        borderRight: i < charaData.positionHistory!.length - 1 ? '1px solid rgba(0,0,0,0.2)' : 'none',
                                    }} title={`Rank ${p.rank} (${Math.round(p.startDistance)}m - ${Math.round(p.endDistance)}m)`}>
                                        {widthPct > 2 && p.rank}
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    {hoveredIdx !== null && validEvents[hoveredIdx] && (() => {
                        const evt = validEvents[hoveredIdx];
                        if (evt.isGroupedZeroM) {
                            return evt.events.map((subEvt: any, sIdx: number) => {
                                const startPct = 0;
                                const endPct = Math.min(100, Math.max(0, (subEvt.endDistance / totalDistance) * 100));
                                const widthPct = Math.max(0, endPct - startPct);
                                return (widthPct > 0 ?
                                    <div key={`hov-sub-${sIdx}`} className="sbm-highlight-box" style={{
                                        left: `${startPct}%`,
                                        width: `${widthPct}%`,
                                    }} />
                                    : null
                                );
                            });
                        }

                        if (evt.segments) {
                            return evt.segments.map((seg: any, sIdx: number) => {
                                const startPct = Math.min(100, Math.max(0, (seg.startDistance / totalDistance) * 100));
                                const endPct = Math.min(100, Math.max(0, (seg.endDistance / totalDistance) * 100));
                                const widthPct = Math.max(0, endPct - startPct);
                                return (
                                    <div key={`hov-${sIdx}`} className="sbm-highlight-box" style={{
                                        left: `${startPct}%`,
                                        width: `${widthPct}%`,
                                    }} />
                                );
                            });
                        }

                        if (evt.isMode) return null;

                        const startPct = Math.min(100, Math.max(0, (evt.startDistance / totalDistance) * 100));
                        const endPct = Math.min(100, Math.max(0, (evt.endDistance / totalDistance) * 100));
                        const widthPct = Math.max(0, endPct - startPct);
                        return (
                            <div className="sbm-highlight-box" style={{
                                left: `${startPct}%`,
                                width: `${widthPct}%`,
                            }} />
                        );
                    })()}
                </div>
            </div>
            <Modal.Body className="sbm-modal-body">
                <div className="sbm-list-container">
                    {validEvents.map((evt, idx) => {
                        if (evt.isGroupedZeroM) {
                            return (
                                <div
                                    key={idx}
                                    onMouseEnter={() => setHoveredIdx(idx)}
                                    onMouseLeave={() => setHoveredIdx(null)}
                                    className="sbm-list-item"
                                >
                                    <div className="sbm-item-left">
                                        <div className="sbm-skill-icons">
                                            {evt.events.map((e: any, i: number) => {
                                                const skillDef = getSkillDef(e.skillId);
                                                const iconUrl = e.iconId ? AssetLoader.getSkillIcon(e.iconId) : (skillDef?.iconId ? AssetLoader.getSkillIcon(skillDef.iconId) : null);
                                                return iconUrl ? (
                                                    <OverlayTrigger key={i} placement="top" overlay={<Tooltip id={`tt-${idx}-${i}`}>{e.name}</Tooltip>}>
                                                        <img src={iconUrl} alt="skill" className="sbm-item-icon sbm-item-icon--sm" />
                                                    </OverlayTrigger>
                                                ) : (
                                                    <OverlayTrigger key={i} placement="top" overlay={<Tooltip id={`tt-${idx}-${i}`}>{e.name}</Tooltip>}>
                                                        <span className="sbm-skill-fallback-badge">{e.name}</span>
                                                    </OverlayTrigger>
                                                );
                                            })}
                                        </div>
                                        <span className="sbm-item-name">
                                            {evt.name}
                                        </span>
                                    </div>
                                    <div className="sbm-item-right">
                                        <div className="sbm-item-desc">
                                            Activation: 0m (0%)
                                        </div>
                                        <div className="sbm-item-track-container">
                                            <div className="sbm-item-track-bg">
                                                {evt.events.map((e: any, i: number) => {
                                                    const sPct = 0;
                                                    const ePct = Math.min(100, Math.max(0, (e.endDistance / totalDistance) * 100));
                                                    const wPct = Math.max(0, ePct - sPct);
                                                    const skillDef = getSkillDef(e.skillId);
                                                    const isGold = skillDef?.rarity === 2 || skillDef?.rarity === 3;

                                                    return wPct > 0 ? (
                                                        <div key={`gseg-${i}`} style={{
                                                            position: 'absolute',
                                                            left: `${sPct}%`,
                                                            width: `${wPct}%`,
                                                            height: '100%',
                                                            backgroundColor: isGold ? '#fbbf24' : '#65D283',
                                                            opacity: 0.5
                                                        }} />
                                                    ) : null;
                                                })}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            );
                        }

                        const skillDef = getSkillDef(evt.skillId);
                        const isGold = skillDef?.rarity === 2 || skillDef?.rarity === 3;
                        const iconUrl = evt.iconId ? AssetLoader.getSkillIcon(evt.iconId) : (skillDef?.iconId ? AssetLoader.getSkillIcon(skillDef.iconId) : null);

                        const startPct = Math.min(100, Math.max(0, (evt.startDistance / totalDistance) * 100));
                        const endPct = Math.min(100, Math.max(0, (evt.endDistance / totalDistance) * 100));
                        const widthPct = Math.max(0.5, endPct - startPct);

                        return (
                            <div
                                key={idx}
                                onMouseEnter={() => setHoveredIdx(idx)}
                                onMouseLeave={() => setHoveredIdx(null)}
                                className="sbm-list-item"
                            >
                                <div className="sbm-item-left">
                                    {iconUrl && <img src={iconUrl} alt="skill" className="sbm-item-icon" />}
                                    <span className="sbm-item-name" title={evt.name}>
                                        {evt.name}
                                    </span>
                                    {evt.name === "Pace Up Mode" && (
                                        <OverlayTrigger
                                            placement="top"
                                            overlay={
                                                <Tooltip id={`tooltip-pace-${idx}`}>
                                                    For front runners, both speed up mode and overtake mode are treated as pace up mode here
                                                </Tooltip>
                                            }
                                        >
                                            <span className="sbm-item-info">
                                                i
                                            </span>
                                        </OverlayTrigger>
                                    )}
                                </div>
                                <div className="sbm-item-right">
                                    <div className="sbm-item-desc">
                                        {evt.isMode ? (
                                            `Total Duration: ${evt.durationSecs.toFixed(1)}s`
                                        ) : (
                                            <>
                                                {evt.isInstant ? (
                                                    `Activation: ${Math.round(evt.startDistance)}m (${Math.round(startPct)}%)`
                                                ) : (
                                                    `Activation: ${Math.round(evt.startDistance)}m-${Math.round(evt.endDistance)}m (${Math.round(startPct)}%-${Math.round(endPct)}%)`
                                                )}
                                                {!evt.isInstant && (
                                                    <span className="sbm-item-dur">{evt.durationSecs.toFixed(1)}s duration</span>
                                                )}
                                            </>
                                        )}
                                    </div>
                                    {(evt.segments || !evt.isMode) && (
                                        <div className="sbm-item-track-container">
                                            <div className="sbm-item-track-bg">
                                                {evt.segments ? (
                                                    evt.segments.map((seg: any, sIdx: number) => {
                                                        const sPct = Math.min(100, Math.max(0, (seg.startDistance / totalDistance) * 100));
                                                        const ePct = Math.min(100, Math.max(0, (seg.endDistance / totalDistance) * 100));
                                                        const wPct = Math.max(0, ePct - sPct);
                                                        return (
                                                            <div key={`seg-${sIdx}`} style={{
                                                                position: 'absolute',
                                                                left: `${sPct}%`,
                                                                width: `${wPct}%`,
                                                                height: '100%',
                                                                backgroundColor: '#65D283'
                                                            }} />
                                                        );
                                                    })
                                                ) : (
                                                    <div style={{
                                                        position: 'absolute',
                                                        left: `${startPct}%`,
                                                        width: `${widthPct}%`,
                                                        height: '100%',
                                                        backgroundColor: isGold ? '#fbbf24' : '#65D283'
                                                    }} />
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                    {validEvents.length === 0 && (
                        <div className="sbm-empty">
                            No skill activations recorded.
                        </div>
                    )}
                </div>
            </Modal.Body>
        </Modal>
    );
};

export default SkillBreakdownModal;
