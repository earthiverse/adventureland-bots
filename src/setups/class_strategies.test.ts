import { describe, expect, test } from 'bun:test';

import { createAttackStrategy } from '@/setups/class_strategies';
import { AttackStrategy, type AttackStrategyOptions } from '@/strategies/attack';
import { PriestAttackStrategy } from '@/strategies/priest/attack';
import { RangerAttackStrategy } from '@/strategies/ranger/attack';

describe('createAttackStrategy', () => {
  test('returns ranger strategy for ranger', () => {
    const strategy = createAttackStrategy('ranger', { type: 'bee' });

    expect(strategy).toBeInstanceOf(RangerAttackStrategy);
  });

  test('returns priest strategy for priest', () => {
    const strategy = createAttackStrategy('priest', { type: 'bee' });

    expect(strategy).toBeInstanceOf(PriestAttackStrategy);
  });

  test('falls back to base strategy', () => {
    const strategy = createAttackStrategy('warrior', { type: 'bee' });

    expect(strategy).toBeInstanceOf(AttackStrategy);
    expect(strategy).not.toBeInstanceOf(RangerAttackStrategy);
    expect(strategy).not.toBeInstanceOf(PriestAttackStrategy);
  });

  test('applies priest class overrides', () => {
    // PriestAttackStrategy throws when healIfMissingHp is <= 0, confirming the override was passed through
    expect(() => createAttackStrategy('priest', { type: 'bee' }, { priest: { healIfMissingHp: 0 } })).toThrow(
      'healIfMissingHp must be > 0',
    );
  });

  test('leaves caller options unchanged', () => {
    // PriestAttackStrategy fills in healIfMissingHp on the options object it receives
    const options: AttackStrategyOptions = { type: 'bee' };

    createAttackStrategy('priest', options);

    expect(options).toEqual({ type: 'bee' });
  });
});
