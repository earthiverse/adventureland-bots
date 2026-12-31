import type { CharacterType, PingCompensatedCharacter } from 'alclient';

import type { Context } from '@/context/context';
import type { CharacterConfig, EvaluatedMatch, MatchedSlot, Setup } from '@/types/setup';

export interface ScoredMatch extends EvaluatedMatch {
  setup: Setup;
  retainedSlots: number;
}

export interface ActiveAssignment {
  setup: Setup;
  config: CharacterConfig;
}

/**
 * Group contexts by their current server so multi-bot setups never combine
 * bots connected to different servers.
 */
export function groupContextsByServer(contexts: Context[]): Map<string, Context[]> {
  const groups = new Map<string, Context[]>();
  for (const context of contexts) {
    const region = context.bot.serverData?.region ?? context.serverRegion;
    const identifier = context.bot.serverData?.name ?? context.serverIdentifier;
    const key = `${region}:${identifier}`;

    let group = groups.get(key);
    if (!group) {
      group = [];
      groups.set(key, group);
    }
    group.push(context);
  }
  return groups;
}

export function matchesSlot(context: Context, config: CharacterConfig): boolean {
  if (config.ctype) {
    const matches = Array.isArray(config.ctype)
      ? (config.ctype as readonly CharacterType[]).includes(context.bot.ctype)
      : context.bot.ctype === config.ctype;
    if (!matches) return false;
  }
  return !config.require || config.require(context.bot as never);
}

/**
 * Count how many slots in a candidate match keep a bot on the exact setup and
 * slot it is already running.
 */
export function countRetainedSlots(
  setup: Setup,
  slots: MatchedSlot[],
  activeAssignments: ReadonlyMap<Context, ActiveAssignment>,
): number {
  let retained = 0;
  for (const { context, config } of slots) {
    const active = activeAssignments.get(context);
    if (active?.setup === setup && active.config === config) {
      retained += 1;
    }
  }
  return retained;
}

/**
 * Rank candidate matches by priority, then more filled slots, then retaining
 * existing assignments on ties so bots do not thrash between equal setups.
 */
export function isBetterMatch(candidate: ScoredMatch, current: ScoredMatch | undefined): boolean {
  if (!current) return true;
  if (candidate.priority !== current.priority) return candidate.priority > current.priority;
  return candidate.slots.length === current.slots.length
    ? candidate.retainedSlots > current.retainedSlots
    : candidate.slots.length > current.slots.length;
}

/**
 * Find the highest-scoring slot assignment for a setup from the given contexts.
 * Returns undefined when no combination yields a positive priority.
 */
export function findBestMatchForSetup(
  setup: Setup,
  availableContexts: Context[],
  activeAssignments: ReadonlyMap<Context, ActiveAssignment>,
): ScoredMatch | undefined {
  if (setup.configs.length === 0 || setup.configs.length > availableContexts.length) return undefined;

  const priorityFn = typeof setup.priority === 'function' ? setup.priority : undefined;
  const staticPriority = typeof setup.priority === 'number' ? setup.priority : 0;
  if (!priorityFn && staticPriority <= 0) return undefined; // Require positive priority

  let best: ScoredMatch | undefined;
  const currentSlots: MatchedSlot[] = [];
  const usedContexts = new Set<Context>();

  const search = (configIndex: number): void => {
    if (configIndex === setup.configs.length) {
      const bots: PingCompensatedCharacter[] = currentSlots.map((s) => s.context.bot);
      const priority = priorityFn ? priorityFn(bots) : staticPriority;
      if (priority <= 0) return; // Require positive priority to assign

      const retainedSlots = countRetainedSlots(setup, currentSlots, activeAssignments);
      const candidate: ScoredMatch = { priority, retainedSlots, setup, slots: [...currentSlots] };
      if (isBetterMatch(candidate, best)) {
        best = candidate;
      }
      return;
    }

    const config = setup.configs[configIndex]!;
    for (const context of availableContexts) {
      if (usedContexts.has(context)) continue;
      if (!matchesSlot(context, config)) continue;

      usedContexts.add(context);
      currentSlots.push({ context, config });
      search(configIndex + 1);
      currentSlots.pop();
      usedContexts.delete(context);

      // Stop early for static priority only once we already retained every slot
      if (!priorityFn && best && best.retainedSlots === setup.configs.length) return;
    }
  };

  search(0);
  return best;
}
