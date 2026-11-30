import type { AutomationGraph } from '@gym-saas/types';
import { describe, expect, it } from 'vitest';
import { evaluateCondition, validateAutomationGraph } from './automation.graph';
import { nextRunFrom } from './automation-queue.service';

const taskGraph = (): AutomationGraph => ({
  version: 1 as const,
  nodes: [
    { id: 'trigger', type: 'trigger' as const, config: {} },
    { id: 'task_1', type: 'task' as const, config: { title: 'Follow up' } },
  ],
  edges: [{ from: 'trigger', to: 'task_1', label: 'NEXT' as const }],
});

describe('automation graph validation', () => {
  it('accepts a valid trigger-to-action graph', () => {
    expect(validateAutomationGraph(taskGraph()).ok).toBe(true);
  });

  it('rejects cycles, unreachable nodes and missing condition branches', () => {
    const cyclic = taskGraph();
    cyclic.edges.push({ from: 'task_1', to: 'trigger', label: 'NEXT' });
    expect(validateAutomationGraph(cyclic).code).toBe('TRIGGER_LOOP');

    const unreachable = taskGraph();
    unreachable.nodes.push({
      id: 'orphan', type: 'task', config: { title: 'Orphan' },
    });
    expect(validateAutomationGraph(unreachable).code).toBe('UNREACHABLE_NODE');

    const condition = taskGraph();
    condition.nodes[1] = {
      id: 'check', type: 'condition',
      config: { field: 'payload.amount', operator: 'GT', value: 100 },
    } as AutomationGraph['nodes'][number];
    condition.edges = [{ from: 'trigger', to: 'check', label: 'NEXT' }];
    expect(validateAutomationGraph(condition).code).toBe('CONDITION_BRANCHES_REQUIRED');
  });

  it('evaluates fixed condition operators without evaluating arbitrary code', () => {
    expect(evaluateCondition(
      { field: 'payload.amount', operator: 'GT', value: 100 },
      { payload: { amount: 250 } },
    )).toBe(true);
    expect(evaluateCondition(
      { field: 'payload.missing', operator: 'EXISTS' },
      { payload: {} },
    )).toBe(false);
  });

  it('advances supported schedule intervals', () => {
    const from = new Date('2026-11-30T10:00:00.000Z');
    expect(nextRunFrom('FREQ=DAILY;INTERVAL=2', from).toISOString()).toBe('2026-12-02T10:00:00.000Z');
    expect(nextRunFrom('FREQ=HOURLY;INTERVAL=3', from).toISOString()).toBe('2026-11-30T13:00:00.000Z');
    expect(nextRunFrom('FREQ=WEEKLY;INTERVAL=1', from).toISOString()).toBe('2026-12-07T10:00:00.000Z');
  });
});
