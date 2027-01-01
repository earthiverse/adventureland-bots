import type { CharacterType } from 'alclient';

import type { Context } from '@/context/context';
import {
  type ActiveAssignment,
  findBestMatchForSetup,
  groupContextsByServer,
  isBetterMatch,
  type ScoredMatch,
} from '@/setups/matching';
import { state } from '@/state/state';
import type { CharacterConfig, Setup, Setups } from '@/types/setup';
import type { Strategy } from '@/types/strategy';

export interface SetupManagerOptions {
  /**
   * Contexts to manage.
   * Defaults to `state.contexts`.
   */
  contexts?: Context[] | undefined;

  /**
   * Interval in ms between setup evaluations.
   * Defaults to 1000ms.
   */
  intervalMs?: number | undefined;
}

export class SetupManager {
  protected activeStrategies = new Map<Context, Set<Strategy>>();
  protected activeAssignments = new Map<Context, ActiveAssignment>();
  protected resolvedStrategies = new WeakMap<CharacterConfig, Map<CharacterType, Strategy[]>>();
  protected timeout: NodeJS.Timeout | undefined = undefined;
  protected isRunning = true;

  public constructor(
    public setups: Setups,
    protected options: SetupManagerOptions = {},
  ) {}

  public start(): this {
    this.scheduleNextTick(0);
    return this;
  }

  // TODO: this needs to be async for future logic
  // eslint-disable-next-line @typescript-eslint/require-await
  public async evaluate(): Promise<void> {
    if (!this.isRunning) return;

    const allContexts = this.options.contexts ?? state.contexts;
    const readyContexts = allContexts.filter((c) => c.bot.ready && !c.isBusy);
    const assignedContexts = new Set<Context>();

    // Match each server independently so multi-bot setups never combine bots on different servers
    for (const serverContexts of groupContextsByServer(readyContexts).values()) {
      this.assignContexts(serverContexts, assignedContexts);
    }

    // Remove setup strategies from contexts that didn't match any positive-priority setup
    for (const context of this.activeStrategies.keys()) {
      if (!assignedContexts.has(context)) {
        this.clearConfigStrategies(context);
      }
    }
  }

  protected assignContexts(availableContexts: Context[], assignedContexts: Set<Context>): void {
    while (availableContexts.length > 0) {
      let bestMatch: ScoredMatch | undefined;

      for (const setup of this.setups) {
        const match = findBestMatchForSetup(setup, availableContexts, this.activeAssignments);
        if (!match) continue;

        if (isBetterMatch(match, bestMatch)) {
          bestMatch = match;
        }
      }

      if (!bestMatch) break;

      for (const { context, config } of bestMatch.slots) {
        const prevSetup = this.activeAssignments.get(context)?.setup;
        this.logSetupChange(context.bot.id, prevSetup, bestMatch.setup);

        const strategies = this.resolveConfigStrategies(config, context.bot.ctype);
        this.applyConfigStrategies(context, strategies);
        this.activeAssignments.set(context, { config, setup: bestMatch.setup });
        assignedContexts.add(context);

        const index = availableContexts.indexOf(context);
        if (index !== -1) availableContexts.splice(index, 1);
      }
    }
  }

  protected logSetupChange(botId: string, prevSetup: Setup | undefined, nextSetup: Setup | undefined): void {
    if (prevSetup === nextSetup) return;
    if (!prevSetup?.name && !nextSetup?.name) return;

    const fromLabel = prevSetup ? (prevSetup.name ?? 'unnamed') : 'idle';
    const toLabel = nextSetup ? (nextSetup.name ?? 'unnamed') : 'idle';
    console.log(`[SetupManager] ${botId}: ${fromLabel} -> ${toLabel}`);
  }

  /**
   * Look up the strategies for a slot and character class.
   * Function-based slots are cached per class so later ticks reuse the same
   * strategy objects instead of removing and re-applying them every second.
   */
  protected resolveConfigStrategies(config: CharacterConfig, ctype: CharacterType): Strategy[] {
    if (Array.isArray(config.strategies)) {
      return config.strategies as Strategy[];
    }

    let byClass = this.resolvedStrategies.get(config);
    if (!byClass) {
      byClass = new Map<CharacterType, Strategy[]>();
      this.resolvedStrategies.set(config, byClass);
    }

    let cached = byClass.get(ctype);
    if (!cached) {
      cached = (config.strategies as (characterType: CharacterType) => Strategy[])(ctype);
      byClass.set(ctype, cached);
    }
    return cached;
  }

  protected applyConfigStrategies(context: Context, nextStrategies: Strategy[]): void {
    const nextSet = new Set(nextStrategies);
    const prevSet = this.activeStrategies.get(context);

    if (prevSet) {
      for (const strategy of prevSet) {
        if (!nextSet.has(strategy)) context.removeStrategy(strategy);
      }
    }

    for (const strategy of nextSet) context.applyStrategy(strategy);

    this.activeStrategies.set(context, nextSet);
  }

  protected clearConfigStrategies(context: Context): void {
    const prevSetup = this.activeAssignments.get(context)?.setup;
    if (prevSetup) {
      this.logSetupChange(context.bot.id, prevSetup, undefined);
    }

    const prevStrategies = this.activeStrategies.get(context);
    if (prevStrategies) {
      for (const strategy of prevStrategies) {
        context.removeStrategy(strategy);
      }
      this.activeStrategies.delete(context);
    }
    this.activeAssignments.delete(context);
  }

  private async runTick(): Promise<void> {
    try {
      await this.evaluate();
    } catch (error) {
      console.error('[SetupManager] Error evaluating setups:', error);
    } finally {
      this.scheduleNextTick(this.options.intervalMs ?? 1000);
    }
  }

  protected scheduleNextTick(delayMs: number): void {
    if (this.timeout) {
      clearTimeout(this.timeout);
      this.timeout = undefined;
    }
    if (!this.isRunning) return;

    this.timeout = setTimeout(() => void this.runTick(), delayMs);
  }

  public stop(): void {
    this.isRunning = false;
    if (this.timeout) {
      clearTimeout(this.timeout);
      this.timeout = undefined;
    }
    for (const context of this.activeStrategies.keys()) {
      this.clearConfigStrategies(context);
    }
  }
}
