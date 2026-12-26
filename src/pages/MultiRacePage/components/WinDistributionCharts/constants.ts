export {
    STRATEGY_COLORS,
    COLORBLIND_STRATEGY_COLORS,
    STRATEGY_NAMES,
    STRATEGY_SHORT_NAMES,
    STRATEGY_DISPLAY_ORDER,
    STYLE_BREAKDOWN_STRATEGY_ORDER,
    OONIGE_SKILL_ID,
} from "../../../../data/strategies";

// Unique colors for characters
export const CHARACTER_COLORS = [
    "#667eea", "#764ba2", "#48bb78", "#ed8936", "#e53e3e",
    "#38b2ac", "#dd6b20", "#9f7aea", "#f6e05e", "#fc8181",
    "#68d391", "#63b3ed", "#f687b3", "#b794f4", "#fbd38d",
    "#81e6d9", "#feb2b2", "#a3bffa", "#faf089", "#c6f6d5",
];

// Per uma smoothing
export const BAYES_UMA = {
    K: 54,
    PRIOR: 1 / 9,
} as const;

// Per team smoothing
export const BAYES_TEAM = {
    K: 18,
    PRIOR: 1 / 3,
} as const;

// Minimum fraction of total races a saturation bucket must have to display a data point.
// e.g. 0.003 @ 13600 rooms -> floor of ~41 races.
export const SAT_MIN_RACE_FRACTION = 0.01;

export const POP_FILTER_OPTIONS = [
    { value: 0.5, label: "\u22650.5% pop" },
    { value: 1, label: "\u22651% pop" },
    { value: 2, label: "\u22652% pop" },
    { value: 0, label: "No minimum pop" },
] as const;

export const STYLE_POP_FILTER_OPTIONS = [
    { value: 1, label: "\u22651%" },
    { value: 3, label: "\u22653%" },
    { value: 5, label: "\u22655%" },
    { value: 0, label: "All" },
] as const;
