import { describe, expect, test } from 'bun:test';

import { buildSetups } from '@/setups';
import type { MonsterGeneratorGData } from '@/setups/monsters/generate';

const MOCK_G_DATA = {
  maps: {
    main: {
      monsters: [{ type: 'bee' }, { type: 'squig' }, { type: 'squigtoad' }],
    },
  },
  monsters: {
    bee: { attack: 16, damage_type: 'physical', frequency: 0.5, range: 20, speed: 12, xp: 100 },
    squig: { attack: 7, damage_type: 'physical', frequency: 0.5, range: 15, speed: 10, xp: 100 },
    squigtoad: { attack: 24, damage_type: 'physical', frequency: 0.6, range: 20, speed: 16, xp: 200 },
  },
} as unknown as MonsterGeneratorGData;

describe('buildSetups', () => {
  test('combines errands, custom overrides, and generated setups', () => {
    const setups = buildSetups({ enableMonsterHunts: true, gData: MOCK_G_DATA, itemsConfig: {} });
    const names = setups.map((setup) => setup.name);

    expect(names).toContain('restock');
    expect(names).toContain('monsterhunt');
    expect(names).toContain('bee');
    // squig override handles both squig and squigtoad, so squigtoad is not auto-generated separately
    expect(names).toContain('squig');
    expect(names).not.toContain('squigtoad');
  });

  test('omits monsterhunt errand when disabled', () => {
    const setups = buildSetups({ enableMonsterHunts: false, gData: MOCK_G_DATA, itemsConfig: {} });
    const names = setups.map((setup) => setup.name);

    expect(names).toContain('restock');
    expect(names).not.toContain('monsterhunt');
  });
});
