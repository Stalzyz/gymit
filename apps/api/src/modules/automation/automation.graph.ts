import { automationGraphSchema } from '@gym-saas/validation';
import type {
  AutomationGraph,
  AutomationGraphEdge,
  AutomationGraphNode,
  AutomationNodeTypeValue,
} from '@gym-saas/types';

export interface GraphValidationResult {
  ok: boolean;
  code?: string;
  message?: string;
  graph?: AutomationGraph;
}

const ACTION_TYPES = new Set<AutomationNodeTypeValue>([
  'whatsapp', 'email', 'notification', 'task', 'payment_link', 'member_update', 'webhook',
]);

/**
 * Validates a workflow graph as data. The graph is never evaluated as code:
 * only the fixed node registry and declared edges are allowed.
 */
export function validateAutomationGraph(input: unknown): GraphValidationResult {
  const parsed = automationGraphSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID_WORKFLOW_GRAPH',
      message: parsed.error.issues[0]?.message ?? 'Invalid workflow graph',
    };
  }
  const graph = parsed.data as AutomationGraph;
  const ids = new Set<string>();
  for (const node of graph.nodes) {
    if (ids.has(node.id)) {
      return fail('DUPLICATE_NODE_ID', `Duplicate node id: ${node.id}`);
    }
    ids.add(node.id);
  }

  const triggers = graph.nodes.filter((node) => node.type === 'trigger');
  if (triggers.length !== 1) {
    return fail('TRIGGER_REQUIRED', 'A workflow must contain exactly one trigger node');
  }
  const triggerId = triggers[0]?.id;
  if (!triggerId) return fail('TRIGGER_REQUIRED', 'A workflow must contain exactly one trigger node');

  const seenEdges = new Set<string>();
  for (const edge of graph.edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) {
      return fail('INVALID_EDGE', `Edge references an unknown node: ${edge.from} -> ${edge.to}`);
    }
    if (edge.from === edge.to) {
      return fail('CYCLE_DETECTED', 'A node cannot connect to itself');
    }
    const key = `${edge.from}:${edge.to}:${edge.label ?? 'NEXT'}`;
    if (seenEdges.has(key)) return fail('DUPLICATE_EDGE', `Duplicate edge: ${key}`);
    seenEdges.add(key);
  }
  if (graph.edges.some((edge) => edge.to === triggerId)) {
    return fail('TRIGGER_LOOP', 'No edge may point back to the trigger');
  }

  const indegree = new Map<string, number>(graph.nodes.map((node) => [node.id, 0]));
  const outgoing = new Map<string, string[]>(graph.nodes.map((node) => [node.id, []]));
  for (const edge of graph.edges) {
    indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1);
    outgoing.get(edge.from)?.push(edge.to);
  }
  const queue = graph.nodes.filter((node) => (indegree.get(node.id) ?? 0) === 0).map((node) => node.id);
  let visited = 0;
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    visited += 1;
    for (const next of outgoing.get(current) ?? []) {
      const remaining = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, remaining);
      if (remaining === 0) queue.push(next);
    }
  }
  if (visited !== graph.nodes.length) {
    return fail('CYCLE_DETECTED', 'Workflow graph contains a cycle');
  }

  const reachable = reachableFrom(graph, triggerId);
  const unreachable = graph.nodes.find((node) => !reachable.has(node.id));
  if (unreachable) {
    return fail('UNREACHABLE_NODE', `Node is not reachable from trigger: ${unreachable.id}`);
  }

  for (const node of graph.nodes) {
    const problem = validateNode(node);
    if (!problem.ok) return problem;
  }

  for (const node of graph.nodes) {
    const edges = graph.edges.filter((edge) => edge.from === node.id);
    if (node.type === 'condition') {
      const labels = new Set(edges.map((edge) => edge.label ?? 'NEXT'));
      if (!labels.has('TRUE') || !labels.has('FALSE')) {
        return fail('CONDITION_BRANCHES_REQUIRED', `Condition ${node.id} needs TRUE and FALSE edges`);
      }
    }
    if (node.type === 'trigger' && edges.length === 0) {
      return fail('EMPTY_WORKFLOW', 'Trigger must lead to at least one action');
    }
    if (ACTION_TYPES.has(node.type) && edges.length === 0) {
      // Terminal action nodes are allowed; no error.
      void edges;
    }
  }

  return { ok: true, graph };
}

function fail(code: string, message: string): GraphValidationResult {
  return { ok: false, code, message };
}

function validateNode(node: AutomationGraphNode): GraphValidationResult {
  const config = node.config;
  switch (node.type) {
    case 'trigger':
      return { ok: true };
    case 'condition':
      if (!config.field || !config.operator) {
        return fail('CONDITION_CONFIG_REQUIRED', `Condition ${node.id} needs field and operator`);
      }
      if (config.operator !== 'EXISTS' && config.value === undefined) {
        return fail('CONDITION_VALUE_REQUIRED', `Condition ${node.id} needs a comparison value`);
      }
      return { ok: true };
    case 'delay':
      if (!config.seconds || config.seconds < 1 || config.seconds > 86_400) {
        return fail('DELAY_CONFIG_REQUIRED', `Delay ${node.id} needs seconds between 1 and 86400`);
      }
      return { ok: true };
    case 'whatsapp':
      if (!config.recipient && !config.recipientField) {
        return fail('RECIPIENT_REQUIRED', `WhatsApp node ${node.id} needs a recipient`);
      }
      if (!config.templateName && !config.sessionText) {
        return fail('MESSAGE_CONTENT_REQUIRED', `WhatsApp node ${node.id} needs a template or session text`);
      }
      return { ok: true };
    case 'email':
      if (!config.recipient && !config.recipientField) {
        return fail('RECIPIENT_REQUIRED', `Email node ${node.id} needs a recipient`);
      }
      if (!config.subject || !config.htmlContent) {
        return fail('EMAIL_CONTENT_REQUIRED', `Email node ${node.id} needs subject and htmlContent`);
      }
      return { ok: true };
    case 'notification':
      if (!config.channel || !config.purpose) {
        return fail('NOTIFICATION_CONFIG_REQUIRED', `Notification node ${node.id} needs channel and purpose`);
      }
      if (!config.recipient && !config.recipientField) {
        return fail('RECIPIENT_REQUIRED', `Notification node ${node.id} needs a recipient`);
      }
      if (config.channel === 'EMAIL' && (!config.subject || !config.htmlContent)) {
        return fail('EMAIL_CONTENT_REQUIRED', `Notification node ${node.id} needs subject and htmlContent`);
      }
      if (config.channel === 'WHATSAPP' && !config.templateName && !config.sessionText) {
        return fail('MESSAGE_CONTENT_REQUIRED', `Notification node ${node.id} needs WhatsApp content`);
      }
      return { ok: true };
    case 'task':
      if (!config.title) return fail('TASK_TITLE_REQUIRED', `Task node ${node.id} needs a title`);
      return { ok: true };
    case 'payment_link':
      if (!config.amountPaise || config.amountPaise < 1) {
        return fail('AMOUNT_REQUIRED', `Payment link node ${node.id} needs a positive amountPaise`);
      }
      if (!config.memberField && !config.memberId) {
        return fail('MEMBER_REQUIRED', `Payment link node ${node.id} needs a member`);
      }
      return { ok: true };
    case 'member_update':
      if (!config.updates || Object.keys(config.updates).length === 0) {
        return fail('UPDATES_REQUIRED', `Member update node ${node.id} needs at least one field`);
      }
      for (const key of Object.keys(config.updates)) {
        if (!['name', 'email', 'phone', 'status'].includes(key)) {
          return fail('MEMBER_FIELD_NOT_ALLOWED', `Member field is not updatable: ${key}`);
        }
      }
      return { ok: true };
    case 'webhook':
      if (!config.url || !config.secretRef) {
        return fail('WEBHOOK_CONFIG_REQUIRED', `Webhook node ${node.id} needs a URL and secretRef`);
      }
      return { ok: true };
    default:
      return fail('UNKNOWN_NODE_TYPE', `Unknown node type: ${String(node.type)}`);
  }
}

export function triggerNodeId(graph: AutomationGraph): string | null {
  return graph.nodes.find((node) => node.type === 'trigger')?.id ?? null;
}

export function reachableFrom(graph: AutomationGraph, startId: string): Set<string> {
  const seen = new Set<string>([startId]);
  const queue = [startId];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    for (const edge of nextEdges(graph, current)) {
      if (!seen.has(edge.to)) {
        seen.add(edge.to);
        queue.push(edge.to);
      }
    }
  }
  return seen;
}

export function nextEdges(
  graph: AutomationGraph,
  nodeId: string,
  label?: 'TRUE' | 'FALSE' | 'NEXT',
): AutomationGraphEdge[] {
  return graph.edges.filter(
    (edge) => edge.from === nodeId && (label === undefined || (edge.label ?? 'NEXT') === label),
  );
}

export function readPath(source: unknown, path: string): unknown {
  let current: unknown = source;
  for (const segment of path.split('.')) {
    if (current === null || current === undefined || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

export function evaluateCondition(
  config: AutomationGraphNode['config'],
  context: Record<string, unknown>,
): boolean {
  const actual = config.field ? readPath(context, config.field) : undefined;
  const expected = config.value;
  switch (config.operator) {
    case 'EQ': return actual === expected;
    case 'NEQ': return actual !== expected;
    case 'GT': return typeof actual === 'number' && typeof expected === 'number' && actual > expected;
    case 'GTE': return typeof actual === 'number' && typeof expected === 'number' && actual >= expected;
    case 'LT': return typeof actual === 'number' && typeof expected === 'number' && actual < expected;
    case 'LTE': return typeof actual === 'number' && typeof expected === 'number' && actual <= expected;
    case 'CONTAINS': return typeof actual === 'string' && String(expected).length > 0 && actual.includes(String(expected));
    case 'EXISTS': return actual !== undefined && actual !== null;
    default: return false;
  }
}

export function resolveTemplateVariables(
  variables: Record<string, string> | undefined,
  context: Record<string, unknown>,
): Record<string, string> {
  const output: Record<string, string> = {};
  for (const [key, template] of Object.entries(variables ?? {})) {
    const value = readPath(context, template);
    output[key] = value === undefined || value === null ? '' : String(value);
  }
  return output;
}

export function graphJson(value: unknown): AutomationGraph | null {
  if (value === null || typeof value !== 'object') return null;
  return value as AutomationGraph;
}
