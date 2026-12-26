import { isSimulationUnavailable, SIMULATION_UNAVAILABLE } from '../data/SimulationAvailability';

export default function SimulationErrorMessage({ message, prefix = '' }: { message: string; prefix?: string }) {
    return isSimulationUnavailable(message)
        ? <>{SIMULATION_UNAVAILABLE} (<a href="https://uma.moe/" target="_blank" rel="noopener noreferrer">uma.moe</a> may be down)</>
        : <>{prefix}{message}</>;
}
