import { describe, expect, it } from 'vitest';
import { decodeTaskTriage, isTriaged, isUntriaged } from './index.js';

describe('task triage', () => {
  it.each([
    [{}, true],
    [{ vital: null, size: 'M' }, true],
    [{ vital: null, size: null }, true],
    [{ vital: false, size: null }, false],
    [{ vital: true }, false],
  ] as const)('classifies %o as untriaged: %s', (task, untriaged) => {
    expect(isUntriaged(task)).toBe(untriaged);
    expect(isTriaged(task)).toBe(!untriaged);
  });
});

describe('decodeTaskTriage', () => {
  it.each([
    [{}, { vital: null, size: null }],
    [{ priority: 'high' }, { vital: true, size: null }],
    [{ classification: 'rock' }, { vital: false, size: 'M' }],
    [{ classification: 'rock', size: 'S' }, { vital: null, size: 'S' }],
    [{ classification: 'rock', size: null }, { vital: null, size: null }],
    [{ priority: 'high', size: 'S' }, { vital: true, size: 'S' }],
    [{ vital: null, classification: 'rock' }, { vital: null, size: 'M' }],
    [{ vital: null, priority: 'high' }, { vital: null, size: null }],
    [{ vital: false }, { vital: false, size: null }],
    [{ vital: false, priority: 'high' }, { vital: false, size: null }],
    [{ vital: true, priority: 'low' }, { vital: true, size: null }],
  ] as const)('decodes %o as %o', (data, expected) => {
    expect(decodeTaskTriage(data)).toEqual(expected);
  });
});
