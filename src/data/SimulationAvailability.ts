export const SIMULATION_UNAVAILABLE = 'Simulation features temporarily unavailable';
export const UPSTREAM_UNAVAILABLE = 'upstream-unavailable';

export function isSimulationUnavailable(message: string): boolean {
    return message === UPSTREAM_UNAVAILABLE || message.includes(SIMULATION_UNAVAILABLE)
        || /\bHTTP\s*(?:408|502|503|504|520|521|522|523|524|525|526)\b/i.test(message)
        || /^(?:uma\.moe )?simulation (?:timed out|request failed)|^Simulation service is unavailable\.?$/i.test(message);
}
