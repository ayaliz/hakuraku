// Shared core Umamusume race physics constants and pure stat formulas.
// Single source of truth for Replay speedCalculations, RacePrediction featureBuilder,
// and RaceWinRateSimulation.

export const STAT_CAP = 1200;

export const BASE_SPEED_CONSTANT = 20.0;
export const BASE_SPEED_COURSE_OFFSET = 2000.0;
export const BASE_SPEED_COURSE_SCALE = 1000.0;

// Speed term in base target speed: Math.sqrt(SPEED_TERM_COEFF * adjustedSpeed) * distMod * SPEED_TERM_SCALE
export const SPEED_TERM_COEFF = 500;
export const SPEED_TERM_SCALE = 0.002;

// Last spurt guts term: Math.pow(GUTS_TERM_BASE * guts, GUTS_TERM_EXPONENT) * GUTS_TERM_SCALE
export const GUTS_TERM_BASE = 450;
export const GUTS_TERM_EXPONENT = 0.597;
export const GUTS_TERM_SCALE = 0.0001;

// Last spurt speed formula: (lateBase + LAST_SPURT_BASE_RATIO * baseSpeed) * LAST_SPURT_MULTIPLIER + speedTerm + gutsTerm
export const LAST_SPURT_MULTIPLIER = 1.05;
export const LAST_SPURT_BASE_RATIO = 0.01;

// Track stat threshold modifiers
export const TRACK_STAT_THRESHOLD_HIGH = 900;
export const TRACK_STAT_MODIFIER_HIGH = 1.2;
export const TRACK_STAT_THRESHOLD_MID = 600;
export const TRACK_STAT_MODIFIER_MID = 1.15;
export const TRACK_STAT_THRESHOLD_LOW = 300;
export const TRACK_STAT_MODIFIER_LOW = 1.1;
export const TRACK_STAT_MODIFIER_BASE = 1.05;

export const MOOD_MODIFIER: Record<number, number> = {
    5: 1.04, // Great
    4: 1.02, // Good
    3: 1.0,  // Normal
    2: 0.98, // Bad
    1: 0.96, // Awful
};

// [Early, Mid, Late] phase target-speed coefficients by running style (1=Front, 2=Pace, 3=Late, 4=End)
export const STRATEGY_PHASE_COEFFS: Record<number, number[]> = {
    1: [1.0, 0.98, 0.962],
    2: [0.978, 0.991, 0.975],
    3: [0.938, 0.998, 0.994],
    4: [0.931, 1.0, 1.0],
};

export const OONIGE_COEFFS = [1.063, 0.962, 0.95];

// MaxHP strategy coefficients (1=Front, 2=Pace, 3=Late, 4=End, 5=Runaway/Oonige)
export const HP_STRATEGY_COEFFICIENT: Record<number, number> = {
    1: 0.95,
    2: 0.89,
    3: 1.0,
    4: 0.995,
    5: 0.86,
};

export const DISTANCE_PROFICIENCY_MODIFIER: Record<number, number> = {
    8: 1.05, // S
    7: 1.0,  // A
    6: 0.9,  // B
    5: 0.8,  // C
    4: 0.6,  // D
    3: 0.4,  // E
    2: 0.2,  // F
    1: 0.1,  // G
};

export const STRATEGY_PROFICIENCY_MODIFIER: Record<number, number> = {
    8: 1.1,  // S
    7: 1.0,  // A
    6: 0.85, // B
    5: 0.75, // C
    4: 0.6,  // D
    3: 0.4,  // E
    2: 0.2,  // F
    1: 0.1,  // G
};

export function computeGroundPowerBonus(surface: number, condition: number): number {
    if (surface === 2) { // Dirt
        return condition === 2 ? -50 : -100;
    } else if (surface === 1) { // Turf
        return condition === 1 ? 0 : -50;
    }
    return 0;
}

export function adjustStat(stat: number, mood: number, bonus: number = 0): number {
    let val = stat;
    if (val > STAT_CAP) {
        val = STAT_CAP + (val - STAT_CAP) / 2;
    }
    const moodMod = MOOD_MODIFIER[mood] ?? 1.0;
    return val * moodMod + bonus;
}
