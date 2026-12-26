import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import SimulationErrorMessage from '../components/SimulationErrorMessage';
import { isSimulationUnavailable } from './SimulationAvailability';

test('outages and legacy queue timeouts display a real provider link', () => {
    for (const message of ['upstream-unavailable', 'HTTP 521', 'Simulation failed (HTTP 503).', 'Simulation timed out.', 'Simulation service is unavailable.']) {
        assert.equal(isSimulationUnavailable(message), true);
        const html = renderToStaticMarkup(React.createElement(SimulationErrorMessage, { message }));
        assert.match(html, /Simulation features temporarily unavailable/);
        assert.match(html, /href="https:\/\/uma.moe\/"/);
        assert.match(html, /may be down/);
    }
});

test('validation, permission and rate-limit failures retain their actual messages', () => {
    for (const message of ['HTTP 422', 'HTTP 429', 'HTTP 403', 'Runner 1 aptitudes must be ranks G through S.', 'unsupported skill 210071: fan-count scaling requires the captured fan_count input']) {
        assert.equal(isSimulationUnavailable(message), false);
        assert.equal(renderToStaticMarkup(React.createElement(SimulationErrorMessage, { message })), message);
    }
});
