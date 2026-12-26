export const OONIGE_SKILL_ID = 202051;

// Strategy colors matching CharaList columns.tsx
export const STRATEGY_COLORS: Record<number, string> = {
    1: "rgb(94, 152, 231)",   // Front Runner - Blue
    2: "rgb(164, 219, 34)",   // Pace Chaser - Green
    3: "rgb(253, 222, 52)",   // Late Surger - Yellow
    4: "rgb(255, 178, 49)",   // End Closer - Orange
    5: "rgb(178, 102, 255)",  // Runaway - Purple
    6: "rgb(239, 68, 68)",    // Debuffer - Red
};

export const COLORBLIND_STRATEGY_COLORS: Record<number, string> = {
    1: "#648fff",
    2: "#dc267f",
    3: "#fe6100",
    4: "#ffb000",
    5: "#785ef0",
    6: "#B8C0CC",
};

export const STRATEGY_NAMES: Record<number, string> = {
    1: "Front Runner",
    2: "Pace Chaser",
    3: "Late Surger",
    4: "End Closer",
    5: "Runaway",
    6: "Debuffer",
};

export const STRATEGY_SHORT_NAMES: Record<number, string> = {
    1: "Front",
    2: "Pace",
    3: "Late",
    4: "End",
    5: "Runaway",
    6: "Debuffer",
};

export const STRATEGY_DISPLAY_ORDER = [5, 1, 2, 3, 4, 6] as const;
export const STYLE_BREAKDOWN_STRATEGY_ORDER = [5, 1, 2, 3, 4] as const;
