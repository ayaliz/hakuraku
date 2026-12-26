import { JsonView, darkStyles, collapseAllNested } from "react-json-view-lite";
const hakuJsonStyles = { ...darkStyles, container: 'haku-json-viewer' };
import "react-json-view-lite/dist/index.css";
import { computeOtherEvents } from "../RaceReplay/utils/analysisUtils";
import memoize from "memoize-one";
import React from "react";
import { Alert, Form } from "react-bootstrap";
import { toJson } from "@bufbuild/protobuf";
import {
    RaceSimulateData,
    RaceSimulateDataSchema,
} from "../../data/race_data_pb";
import {
    filterCharaSkills,
} from "../../data/RaceDataUtils";

import UMDatabaseWrapper from "../../data/UMDatabaseWrapper";
import CharaList from "./components/CharaList";
import RaceGraph from "./components/RaceGraph";
import {
    calculateRaceDistance,
    parseGroundCondition,
    unknownCharaTag,
} from "./utils/RacePresenterUtils";

import RaceReplay from "../RaceReplay/index";
import type { DetailedHorseMetrics } from "../../data/DetailedRaceSimulation";


const supportedRaceDataVersion = 100000002;

type RaceDataPresenterProps = {
    raceHorseInfo: any[],
    raceData: RaceSimulateData,
    detectedCourseId?: number,
    laneDistanceMax?: number,
    randomSeed?: number,
    raceType?: string,
    playerFrameOrder?: number,
    trackDetails?: {
        condition?: string,
        weather?: string,
        season?: string,
    },
    showRawJsonTools?: boolean,
    authoritativeModeEvents?: Record<number, { time: number; duration: number; name: string; phase?: number }[]>,
    authoritativeHorseMetrics?: Record<number, DetailedHorseMetrics>,
};

type RaceDataPresenterState = {
    selectedCharaFrameOrder: number | undefined,
    activeCourseId: number | undefined,

    showSkills: boolean,
    showTargetedSkills: boolean,
    showBlocks: boolean,
    showTemptationMode: boolean,
    showOtherRaceEvents: boolean,
};

function getInitialSelectedCharaFrameOrder(props: RaceDataPresenterProps): number | undefined {
    if (props.raceType !== 'Single') return undefined;
    if (
        Number.isInteger(props.playerFrameOrder)
        && props.playerFrameOrder! >= 0
        && props.playerFrameOrder! < props.raceData.horseResult.length
    ) return props.playerFrameOrder;
    return props.raceData.horseResult.length > 0 ? 0 : undefined;
}

class RaceDataPresenter extends React.PureComponent<RaceDataPresenterProps, RaceDataPresenterState> {
    constructor(props: RaceDataPresenterProps) {
        super(props);

        this.state = {
            selectedCharaFrameOrder: getInitialSelectedCharaFrameOrder(props),
            activeCourseId: props.detectedCourseId,

            showSkills: true,
            showTargetedSkills: true,
            showBlocks: true,
            showTemptationMode: true,
            showOtherRaceEvents: true,
        };
    }


    handleTrackChange = (courseId: number | undefined) => {
        this.setState({ activeCourseId: courseId });
    };

    displayNames = memoize((raceHorseInfo: any[], raceData: RaceSimulateData) => {
        const nameFromRaceHorseInfo: Record<number, string> = {};
        if (raceHorseInfo && raceHorseInfo.length === raceData.horseResult.length) {
            raceHorseInfo.forEach((d: any) => {
                const frameOrder = d['frame_order'] - 1; // 0-indexed
                const charaDisplayName = UMDatabaseWrapper.raceHorseDisplayName(d) ?? unknownCharaTag;
                const trainerNameSuffix = d['trainer_name'] ? ` [${d['trainer_name']}]` : '';
                nameFromRaceHorseInfo[frameOrder] = ` ${charaDisplayName}${trainerNameSuffix}`;
            });
        }

        const m: Record<number, string> = {};
        for (let frameOrder = 0; frameOrder < raceData.horseResult.length; frameOrder++) {
            // frameOrder is 0 ordered.
            const finishOrder = raceData.horseResult[frameOrder].finishOrder! + 1; // 1-indexed
            m[frameOrder] = `#${finishOrder}${nameFromRaceHorseInfo[frameOrder] ?? ''}`;
        }
        return m;
    });

    skillActivations = memoize((raceData: RaceSimulateData) => {
        const allSkillActivations: Record<number, { time: number; name: string; param: number[] }[]> = {};
        for (let i = 0; i < raceData.horseResult.length; i++) {
            const frameOrder = i;
            const skills = filterCharaSkills(raceData, frameOrder).map(event => ({
                time: event.frameTime!,
                name: UMDatabaseWrapper.skillNameWithEnglishFallback(event.param[1]),
                param: event.param,
            }));
            allSkillActivations[frameOrder] = skills;
        }
        return allSkillActivations;
    });

    otherEvents = memoize((raceData: RaceSimulateData, raceHorseInfo: any[], detectedCourseId: number | undefined, skillActivations: Record<number, { time: number; name: string; param: number[] }[]>, groundCondition: number | undefined) => {
        const goalInX = calculateRaceDistance(raceData);
        return computeOtherEvents(raceData, raceHorseInfo, detectedCourseId, skillActivations, goalInX, groundCondition);
    });


    render() {
        const showRawJsonTools = this.props.showRawJsonTools ?? true;
        const inferredOtherEvents = this.props.authoritativeModeEvents
            ? {}
            : this.otherEvents(this.props.raceData, this.props.raceHorseInfo, this.state.activeCourseId, this.skillActivations(this.props.raceData), parseGroundCondition(this.props.trackDetails?.condition));
        const authoritativeNames = new Set(["Dueling", "Spot Struggle", "Competes (Speed)", "Competes (Pos)"]);
        const displayOtherEvents = this.props.authoritativeModeEvents
            ? Object.fromEntries(Array.from(new Set([
                ...Object.keys(inferredOtherEvents).map(Number),
                ...Object.keys(this.props.authoritativeModeEvents).map(Number),
            ])).map(horseIndex => [horseIndex, [
                ...(inferredOtherEvents[horseIndex] ?? []).filter(event => !authoritativeNames.has(event.name)),
                ...(this.props.authoritativeModeEvents?.[horseIndex] ?? []).filter(event => authoritativeNames.has(event.name)),
            ]]))
            : inferredOtherEvents;
        const sectionDividerStyle = {
            height: '1px',
            background: 'linear-gradient(90deg, transparent 0%, rgba(165, 201, 184, 0.4) 20%, rgba(165, 201, 184, 0.4) 80%, transparent 100%)',
            margin: '20px 0',
            border: 'none',
        };

        return <div>
            {(this.props.raceData.header!.version! > supportedRaceDataVersion) &&
                <Alert variant="warning">
                    RaceData version {this.props.raceData.header!.version!} higher than supported
                    version {supportedRaceDataVersion}, use at your own risk!
                </Alert>}
            <CharaList
                raceHorseInfo={this.props.raceHorseInfo}
                raceData={this.props.raceData}
                detectedCourseId={this.state.activeCourseId}
                laneDistanceMax={this.props.laneDistanceMax}
                skillActivations={this.skillActivations(this.props.raceData)}
                otherEvents={displayOtherEvents}
                authoritativeModeEvents={this.props.authoritativeModeEvents}
                authoritativeHorseMetrics={this.props.authoritativeHorseMetrics}
                raceType={this.props.raceType}
                groundCondition={parseGroundCondition(this.props.trackDetails?.condition)}
                randomSeed={this.props.randomSeed}
            />

            <div style={sectionDividerStyle} />

            <div className="replay-section">
                <RaceReplay
                    raceData={this.props.raceData}
                    raceHorseInfo={this.props.raceHorseInfo}
                    displayNames={this.displayNames(this.props.raceHorseInfo, this.props.raceData)}
                    skillActivations={this.skillActivations(this.props.raceData)}
                    otherEvents={inferredOtherEvents}
                    authoritativeModeEvents={this.props.authoritativeModeEvents}
                    authoritativeHorseMetrics={this.props.authoritativeHorseMetrics}
                    detectedCourseId={this.props.detectedCourseId}
                    laneDistanceMax={this.props.laneDistanceMax}
                    raceType={this.props.raceType}
                    randomSeed={this.props.randomSeed}
                    trackDetails={this.props.trackDetails}
                    onTrackChange={this.handleTrackChange}
                />
            </div>

            <div style={sectionDividerStyle} />

            <div className="chara-analysis-section">
                <Form>
                    <div className="d-flex flex-wrap align-items-center gap-3 mb-3">
                        <Form.Select
                            size="sm"
                            style={{ width: 'auto', minWidth: '240px', maxWidth: '340px' }}
                            value={this.state.selectedCharaFrameOrder ?? ''}
                            onChange={(e) => this.setState({ selectedCharaFrameOrder: e.target.value ? parseInt(e.target.value) : undefined })}>
                            <option value="">Select uma</option>
                            {Object.entries(this.displayNames(this.props.raceHorseInfo, this.props.raceData))
                                .sort(([, a], [, b]) => a.localeCompare(b, undefined, { numeric: true }))
                                .map(([frameOrder, displayName]) => {
                                    return <option key={frameOrder} value={frameOrder}>{displayName}</option>;
                                })}
                        </Form.Select>
                        <Form.Switch
                            checked={this.state.showSkills}
                            onChange={(e) => this.setState({ showSkills: e.target.checked })}
                            id="show-skills"
                            label="Show Skills" />
                        <Form.Switch
                            checked={this.state.showTargetedSkills}
                            onChange={(e) => this.setState({ showTargetedSkills: e.target.checked })}
                            id="show-targeted-skills"
                            label="Show Targeted Skills" />
                        <Form.Switch
                            checked={this.state.showBlocks}
                            onChange={(e) => this.setState({ showBlocks: e.target.checked })}
                            id="show-blocks"
                            label="Show Blocks" />
                        <Form.Switch
                            checked={this.state.showTemptationMode}
                            onChange={(e) => this.setState({ showTemptationMode: e.target.checked })}
                            id="show-temptation-mode"
                            label="Show Rushed" />
                        <Form.Switch
                            checked={this.state.showOtherRaceEvents}
                            onChange={(e) => this.setState({ showOtherRaceEvents: e.target.checked })}
                            id="show-competes"
                            label="Show Other Race Events" />
                    </div>
                </Form>
                {this.state.selectedCharaFrameOrder !== undefined &&
                    <RaceGraph
                        raceData={this.props.raceData}
                        raceHorseInfo={this.props.raceHorseInfo}
                        frameOrder={this.state.selectedCharaFrameOrder}
                        displayNames={this.displayNames(this.props.raceHorseInfo, this.props.raceData)}
                        showSkills={this.state.showSkills}
                        showTargetedSkills={this.state.showTargetedSkills}
                        showBlocks={this.state.showBlocks}
                        showTemptationMode={this.state.showTemptationMode}
                        showOtherRaceEvents={this.state.showOtherRaceEvents}
                        authoritativeHorseMetrics={this.props.authoritativeHorseMetrics}
                    />
                }
            </div>

            {showRawJsonTools && (
                <>
                    <div style={sectionDividerStyle} />

                    <details className="race-graph-debug">
                        <summary>Inspect Raw JSON</summary>
                        <div className="race-graph-debug-content">
                            <div className="haku-json-download">
                                <button
                                    onClick={() => {
                                        const json = toJson(RaceSimulateDataSchema, this.props.raceData);
                                        const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
                                        const url = URL.createObjectURL(blob);
                                        const a = document.createElement('a');
                                        a.href = url;
                                        a.download = 'race_data.json';
                                        a.click();
                                        URL.revokeObjectURL(url);
                                    }}
                                    className="btn btn-outline-secondary btn-sm"
                                >
                                    Save JSON
                                </button>
                            </div>

                            <JsonView data={toJson(RaceSimulateDataSchema, this.props.raceData) as object} style={hakuJsonStyles} shouldExpandNode={collapseAllNested} />
                        </div>
                    </details>
                </>
            )}
        </div>;
    }
}

export default RaceDataPresenter;
