'use client';

import { createApiClient, type ApiClient } from '@gym-saas/api-client';
import {
  AUTOMATION_ACTIONS, AUTOMATION_TRIGGERS,
  type AutomationExecutionView,
  type AutomationGraph,
  type AutomationGraphEdge,
  type AutomationGraphNode,
  type AutomationNodeTypeValue,
  type AutomationStepView,
  type AutomationLogView,
  type AutomationWorkflowView,
} from '@gym-saas/types';
import { useEffect, useMemo, useState } from 'react';

type BuilderProps = {
  initialWorkflows: AutomationWorkflowView[];
  initialError: string | null;
};

const defaultConfig = (type: AutomationNodeTypeValue, id: string): AutomationGraphNode['config'] => {
  switch (type) {
    case 'condition': return { field: 'payload.amount', operator: 'GT', value: 0 };
    case 'delay': return { seconds: 60 };
    case 'email': return {
      recipient: 'member@example.com', subject: 'Automation message', htmlContent: '<p>Hello</p>',
    };
    case 'whatsapp': return { recipient: '+919999999999', templateName: 'membership_expiry' };
    case 'notification': return {
      channel: 'EMAIL', purpose: 'UTILITY', recipient: 'member@example.com',
      subject: 'Automation message', htmlContent: '<p>Hello</p>',
    };
    case 'task': return { title: 'Follow up' };
    case 'payment_link': return { amountPaise: 1000, memberField: 'entity.id' };
    case 'member_update': return { updates: { status: 'ACTIVE' } };
    case 'webhook': return { url: 'https://example.com/hook', secretRef: id };
    default: return {};
  }
};

const starterGraph = (): AutomationGraph => ({
  version: 1,
  nodes: [{ id: 'trigger', type: 'trigger', name: 'Event received', config: {} }],
  edges: [],
});

const key = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);

export default function AutomationBuilder({ initialWorkflows, initialError }: BuilderProps) {
  const api = useMemo<ApiClient>(() => createApiClient({ baseUrl: '' }), []);
  const [workflows, setWorkflows] = useState(initialWorkflows);
  const [selectedId, setSelectedId] = useState<string | null>(initialWorkflows[0]?.id ?? null);
  const [graph, setGraph] = useState<AutomationGraph>(initialWorkflows[0]?.graph ?? starterGraph());
  const [name, setName] = useState(initialWorkflows[0]?.name ?? '');
  const [triggerType, setTriggerType] = useState<string>(initialWorkflows[0]?.triggerType ?? 'member.created');
  const [configText, setConfigText] = useState('{}');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [edge, setEdge] = useState<AutomationGraphEdge>({ from: 'trigger', to: '', label: 'NEXT' });
  const [error, setError] = useState<string | null>(initialError);
  const [notice, setNotice] = useState<string | null>(null);
  const [validation, setValidation] = useState<{ valid: boolean; code?: string; message?: string } | null>(null);
  const [executions, setExecutions] = useState<AutomationExecutionView[]>([]);
  const [detail, setDetail] = useState<{
    steps: AutomationStepView[]; logs: AutomationLogView[];
  } | null>(null);

  const selected = workflows.find((workflow) => workflow.id === selectedId) ?? null;
  const selectedNode = graph.nodes.find((node) => node.id === selectedNodeId) ?? null;

  useEffect(() => {
    if (!selectedNode) {
      setConfigText('{}');
      return;
    }
    setConfigText(JSON.stringify(selectedNode.config, null, 2));
  }, [selectedNode]);

  const refresh = async (): Promise<void> => {
    const next = await api.automation.workflows();
    setWorkflows(next);
    const current = next.find((workflow) => workflow.id === selectedId);
    if (current) {
      setName(current.name);
      setTriggerType(current.triggerType);
      setGraph(current.graph ?? starterGraph());
    }
  };

  const choose = (workflow: AutomationWorkflowView): void => {
    setSelectedId(workflow.id);
    setName(workflow.name);
    setTriggerType(workflow.triggerType);
    setGraph(workflow.graph ?? starterGraph());
    setSelectedNodeId(null);
    setValidation(null);
    setExecutions([]);
    setDetail(null);
    setNotice(null);
  };

  const addNode = (type: AutomationNodeTypeValue): void => {
    const id = `${type}_${key().slice(0, 8)}`;
    const node: AutomationGraphNode = {
      id, type, name: type === 'trigger' ? 'Event received' : `${type} action`,
      config: defaultConfig(type, id),
    };
    setGraph((current) => ({ ...current, nodes: [...current.nodes, node] }));
    setSelectedNodeId(id);
    setNotice(`Added ${type} node. Connect it from another node to make it reachable.`);
  };

  const updateNodeConfig = (): void => {
    if (!selectedNodeId) return;
    try {
      const config = JSON.parse(configText) as AutomationGraphNode['config'];
      setGraph((current) => ({
        ...current,
        nodes: current.nodes.map((node) => node.id === selectedNodeId ? { ...node, config } : node),
      }));
      setNotice('Node configuration updated in draft.');
      setError(null);
    } catch {
      setError('Node configuration is not valid JSON.');
    }
  };

  const removeNode = (): void => {
    if (!selectedNodeId || selectedNodeId === 'trigger') return;
    setGraph((current) => ({
      ...current,
      nodes: current.nodes.filter((node) => node.id !== selectedNodeId),
      edges: current.edges.filter((item) => item.from !== selectedNodeId && item.to !== selectedNodeId),
    }));
    setSelectedNodeId(null);
  };

  const run = async (fn: () => Promise<unknown>, success: string | (() => string)): Promise<void> => {
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(typeof success === 'function' ? success() : success);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Automation request failed');
    }
  };

  const save = async (): Promise<void> => {
    if (!selected) return;
    await run(async () => {
      const updated = await api.automation.updateWorkflow(selected.id, selected.version, {
        name, triggerType, graph,
      });
      setWorkflows((current) => current.map((item) => item.id === updated.id ? updated : item));
      setGraph(updated.graph ?? graph);
    }, 'Draft saved with a new version.');
  };

  const create = async (): Promise<void> => {
    await run(async () => {
      const created = await api.automation.createWorkflow({
        name: name || 'New automation', triggerType, graph: starterGraph(),
      }, key());
      setWorkflows((current) => [created, ...current]);
      choose(created);
    }, 'Workflow created.');
  };

  const loadExecutions = async (): Promise<void> => {
    if (!selectedId) return;
    let loadedCount = 0;
    await run(async () => {
      const result = await api.automation.executions({ workflowId: selectedId, limit: 20 });
      setExecutions(result.items);
      loadedCount = result.items.length;
    }, () => `Loaded ${loadedCount} executions.`);
  };

  const openExecution = async (id: string): Promise<void> => {
    await run(async () => {
      const result = await api.automation.getExecution(id);
      setDetail({ steps: result.steps, logs: result.logs });
    }, 'Execution detail loaded.');
  };

  const palette = [...AUTOMATION_ACTIONS];

  return (
    <section className="space-y-6 rounded-2xl border border-white/10 bg-panel p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-medium">Automation builder</h2>
          <p className="mt-1 text-sm text-slate-400">
            Versioned workflows, validated graphs and observable executions.
          </p>
        </div>
        <button
          type="button"
          className="rounded-lg border border-accent px-4 py-2 text-sm text-accent"
          onClick={() => void create()}
        >
          New workflow
        </button>
      </div>

      {error ? <p className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-300">{error}</p> : null}
      {notice ? <p className="rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-300">{notice}</p> : null}

      <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
        <aside className="space-y-3">
          <p className="text-xs uppercase tracking-widest text-slate-400">Workflows</p>
          {workflows.map((workflow) => (
            <button
              key={workflow.id}
              type="button"
              onClick={() => choose(workflow)}
              className={`block w-full rounded-lg border px-3 py-2 text-left text-sm ${
                workflow.id === selectedId
                  ? 'border-accent text-accent'
                  : 'border-white/10 text-slate-300 hover:border-white/30'
              }`}
            >
              {workflow.name}
              <span className="ml-2 text-xs text-slate-500">{workflow.status} · v{workflow.version}</span>
            </button>
          ))}
        </aside>

        <div className="space-y-5">
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-sm text-slate-300">
              Name
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="mt-1 w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2"
              />
            </label>
            <label className="text-sm text-slate-300">
              Trigger
              <select
                value={triggerType}
                onChange={(event) => setTriggerType(event.target.value)}
                className="mt-1 w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2"
              >
                {AUTOMATION_TRIGGERS.map((trigger) => (
                  <option key={trigger} value={trigger}>{trigger}</option>
                ))}
              </select>
            </label>
          </div>

          <div>
            <p className="text-xs uppercase tracking-widest text-slate-400">Node palette (drag onto canvas)</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {palette.map((type) => (
                <button
                  key={type}
                  type="button"
                  draggable
                  onDragStart={(event) => event.dataTransfer.setData('automation/node', type)}
                  onClick={() => addNode(type)}
                  className="rounded-full border border-white/10 px-3 py-1 text-xs text-slate-300 hover:border-accent hover:text-accent"
                >
                  + {type}
                </button>
              ))}
            </div>
          </div>

          <div
            className="min-h-40 rounded-xl border border-dashed border-white/15 p-4"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const type = event.dataTransfer.getData('automation/node') as AutomationNodeTypeValue;
              if (type) addNode(type);
            }}
          >
            <p className="text-xs uppercase tracking-widest text-slate-400">Canvas</p>
            <div className="mt-3 flex flex-wrap gap-3">
              {graph.nodes.map((node) => (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => setSelectedNodeId(node.id)}
                  className={`rounded-lg border px-3 py-2 text-left text-xs ${
                    node.id === selectedNodeId ? 'border-accent text-accent' : 'border-white/10 text-slate-300'
                  }`}
                >
                  <span className="block font-medium">{node.type}</span>
                  <span className="text-slate-500">{node.id}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-white/10 p-4">
              <p className="text-sm font-medium">Node configuration</p>
              {selectedNode ? (
                <>
                  <textarea
                    value={configText}
                    onChange={(event) => setConfigText(event.target.value)}
                    rows={10}
                    className="mt-3 w-full rounded-lg border border-white/10 bg-black/20 p-3 font-mono text-xs"
                  />
                  <div className="mt-3 flex gap-2">
                    <button type="button" onClick={updateNodeConfig} className="rounded-lg border border-accent px-3 py-1 text-xs text-accent">
                      Apply config
                    </button>
                    {selectedNode.id !== 'trigger' ? (
                      <button type="button" onClick={removeNode} className="rounded-lg border border-rose-500/50 px-3 py-1 text-xs text-rose-300">
                        Remove node
                      </button>
                    ) : null}
                  </div>
                </>
              ) : (
                <p className="mt-2 text-sm text-slate-500">Select a node to edit its configuration.</p>
              )}
            </div>

            <div className="rounded-xl border border-white/10 p-4">
              <p className="text-sm font-medium">Connections</p>
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <label className="text-xs text-slate-400">
                  From
                  <select
                    value={edge.from}
                    onChange={(event) => setEdge({ ...edge, from: event.target.value })}
                    className="mt-1 block rounded-lg border border-white/10 bg-black/20 px-2 py-1"
                  >
                    {graph.nodes.map((node) => <option key={node.id} value={node.id}>{node.id}</option>)}
                  </select>
                </label>
                <label className="text-xs text-slate-400">
                  To
                  <select
                    value={edge.to}
                    onChange={(event) => setEdge({ ...edge, to: event.target.value })}
                    className="mt-1 block rounded-lg border border-white/10 bg-black/20 px-2 py-1"
                  >
                    <option value="">Select target</option>
                    {graph.nodes.filter((node) => node.type !== 'trigger').map((node) => (
                      <option key={node.id} value={node.id}>{node.id}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-slate-400">
                  Label
                  <select
                    value={edge.label ?? 'NEXT'}
                    onChange={(event) => setEdge({ ...edge, label: event.target.value as 'NEXT' | 'TRUE' | 'FALSE' })}
                    className="mt-1 block rounded-lg border border-white/10 bg-black/20 px-2 py-1"
                  >
                    <option value="NEXT">NEXT</option>
                    <option value="TRUE">TRUE</option>
                    <option value="FALSE">FALSE</option>
                  </select>
                </label>
                <button
                  type="button"
                  className="rounded-lg border border-accent px-3 py-1 text-xs text-accent"
                  onClick={() => {
                    if (!edge.to) return;
                    setGraph((current) => ({
                      ...current,
                      edges: [...current.edges.filter((item) => !(item.from === edge.from && item.to === edge.to)), edge],
                    }));
                  }}
                >
                  Connect
                </button>
              </div>
              <ul className="mt-3 space-y-1 text-xs text-slate-400">
                {graph.edges.map((item) => (
                  <li key={`${item.from}:${item.to}:${item.label ?? 'NEXT'}`}>
                    {item.from} → {item.to} ({item.label ?? 'NEXT'})
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {validation ? (
            <p className={`text-sm ${validation.valid ? 'text-emerald-300' : 'text-rose-300'}`}>
              {validation.valid ? 'Graph is valid.' : `${validation.code}: ${validation.message}`}
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {selected ? (
              <>
                <button type="button" onClick={() => void save()} className="rounded-lg border border-white/20 px-3 py-1 text-sm">Save draft</button>
                <button
                  type="button"
                  onClick={() => void run(async () => {
                    const result = await api.automation.validateGraph(selected.id, graph);
                    setValidation(result);
                  }, 'Validation completed.')}
                  className="rounded-lg border border-white/20 px-3 py-1 text-sm"
                >
                  Validate
                </button>
                <button
                  type="button"
                  onClick={() => void run(async () => {
                    await api.automation.publishWorkflow(selected.id, key());
                    await refresh();
                  }, 'Workflow published.')}
                  className="rounded-lg border border-emerald-500/50 px-3 py-1 text-sm text-emerald-300"
                >
                  Publish
                </button>
                <button
                  type="button"
                  onClick={() => void run(async () => {
                    await api.automation.pauseWorkflow(selected.id, key());
                    await refresh();
                  }, 'Workflow paused.')}
                  className="rounded-lg border border-white/20 px-3 py-1 text-sm"
                >
                  Pause
                </button>
                <button
                  type="button"
                  onClick={() => void run(async () => {
                    await api.automation.testWorkflow(selected.id, {}, key());
                    setNotice('Test execution started.');
                  }, 'Test execution started.')}
                  className="rounded-lg border border-white/20 px-3 py-1 text-sm"
                >
                  Run test
                </button>
                <button
                  type="button"
                  onClick={() => void run(async () => {
                    await api.automation.duplicateWorkflow(selected.id, `${selected.name} copy`, key());
                    await refresh();
                  }, 'Workflow duplicated.')}
                  className="rounded-lg border border-white/20 px-3 py-1 text-sm"
                >
                  Duplicate
                </button>
              </>
            ) : null}
            <button type="button" onClick={() => void refresh()} className="rounded-lg border border-white/20 px-3 py-1 text-sm">
              Refresh
            </button>
          </div>

          <div className="rounded-xl border border-white/10 p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Executions</p>
              <button type="button" onClick={() => void loadExecutions()} className="text-xs text-accent">Load</button>
            </div>
            <div className="mt-3 space-y-1 text-xs text-slate-300">
              {executions.map((execution) => (
                <button
                  key={execution.id}
                  type="button"
                  onClick={() => void openExecution(execution.id)}
                  className="block w-full rounded border border-white/10 px-2 py-1 text-left"
                >
                  {execution.id.slice(0, 8)} · {execution.status} · {execution.createdAt}
                </button>
              ))}
              {executions.length === 0 ? <p className="text-slate-500">No executions loaded.</p> : null}
            </div>
            {detail ? (
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                <div>
                  <p className="text-xs uppercase tracking-widest text-slate-500">Steps</p>
                  {detail.steps.map((step) => (
                    <p key={step.id} className="mt-1 text-xs">{step.nodeType}: {step.status} (attempt {step.attempt})</p>
                  ))}
                </div>
                <div>
                  <p className="text-xs uppercase tracking-widest text-slate-500">Logs</p>
                  {detail.logs.map((log) => (
                    <p key={log.id} className="mt-1 text-xs">[{log.level}] {log.message}</p>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
