import { MarkerType, type Edge, type Node } from '@xyflow/react';
import { validateFieldConfigConsistency } from '@/lib/formValidation';
import type { EdgeCondition, FormConfig, FormField } from '@/types/forms';

export const HERO_NODE_ID = 'hero-node';
export const END_NODE_ID = 'end-node';

export interface HeroNodeData extends Record<string, unknown>, FormConfig {}

export interface QuestionNodeData extends Record<string, unknown> {
  field: FormField;
  stepNumber: number;
}

export interface EndNodeData extends Record<string, unknown> {
  submitLabel: string;
}

export interface FlowEdgeData extends Record<string, unknown> {
  condition?: EdgeCondition | null;
}

export type BuilderNode = Node<HeroNodeData | QuestionNodeData | EndNodeData>;
export type BuilderEdge = Edge<FlowEdgeData>;

const NODE_X = 240;
const START_Y = 40;
const HERO_HEIGHT_GAP = 220;
const QUESTION_HEIGHT_GAP = 165;

export function formatConditionLabel(cond?: EdgeCondition | null): string | undefined {
  if (!cond || !cond.field) return undefined;
  if (cond.op === 'is_empty') return `If ${cond.field} is empty`;
  return `If ${cond.field} ${cond.op.replace('_', ' ')} "${cond.value ?? ''}"`;
}

export function makeFlowEdge(
  source: string,
  target: string,
  condition: EdgeCondition | null = null
): BuilderEdge {
  const label = formatConditionLabel(condition);
  return {
    id: `e_${source}_${target}`,
    source,
    target,
    type: 'smoothstep',
    animated: true,
    label,
    labelStyle: { fontSize: 10, fontWeight: 600, fill: '#18181b' },
    labelBgStyle: { fill: '#f4f4f5', fillOpacity: 0.95 },
    data: { condition },
    style: { stroke: condition ? '#18181b' : '#52525b', strokeWidth: condition ? 2.2 : 1.75 },
    markerEnd: {
      type: MarkerType.ArrowClosed,
      color: condition ? '#18181b' : '#52525b',
      width: 16,
      height: 16,
    },
  };
}

export function buildInitialFlow(
  formConfig: FormConfig,
  fields: FormField[]
): { nodes: BuilderNode[]; edges: BuilderEdge[] } {
  const nodes: BuilderNode[] = [
    {
      id: HERO_NODE_ID,
      type: 'heroNode',
      position: { x: NODE_X, y: START_Y },
      data: { ...formConfig },
      deletable: false,
    },
  ];

  const edges: BuilderEdge[] = [];
  let prevId = HERO_NODE_ID;
  let currentY = START_Y + HERO_HEIGHT_GAP;

  fields.forEach((field, index) => {
    nodes.push({
      id: field.id,
      type: 'questionNode',
      position: { x: NODE_X, y: currentY },
      data: { field, stepNumber: index + 1 },
    });
    edges.push(makeFlowEdge(prevId, field.id));
    prevId = field.id;
    currentY += QUESTION_HEIGHT_GAP;
  });

  nodes.push({
    id: END_NODE_ID,
    type: 'endNode',
    position: { x: NODE_X, y: currentY },
    data: { submitLabel: formConfig.submitLabel || 'Submit' },
    deletable: false,
  });
  edges.push(makeFlowEdge(prevId, END_NODE_ID));

  return { nodes, edges };
}

export function getOrderedQuestionNodes(nodes: BuilderNode[]): Node<QuestionNodeData>[] {
  return nodes
    .filter((n): n is Node<QuestionNodeData> => n.type === 'questionNode')
    .sort((a, b) => a.position.y - b.position.y);
}

export function autoArrangeFlow(
  nodes: BuilderNode[],
  existingEdges: BuilderEdge[] = []
): {
  nodes: BuilderNode[];
  edges: BuilderEdge[];
} {
  const hero = nodes.find((n) => n.id === HERO_NODE_ID);
  const end = nodes.find((n) => n.id === END_NODE_ID);
  const questions = getOrderedQuestionNodes(nodes);

  const condMap = new Map<string, EdgeCondition | null>();
  for (const edge of existingEdges) {
    if (edge.data?.condition) {
      condMap.set(`${edge.source}->${edge.target}`, edge.data.condition);
    }
  }

  const nextNodes: BuilderNode[] = [];
  const nextEdges: BuilderEdge[] = [];

  if (hero) {
    nextNodes.push({ ...hero, position: { x: NODE_X, y: START_Y } });
  }

  let prevId = HERO_NODE_ID;
  let currentY = START_Y + HERO_HEIGHT_GAP;

  questions.forEach((qNode, idx) => {
    nextNodes.push({
      ...qNode,
      position: { x: NODE_X, y: currentY },
      data: { ...qNode.data, stepNumber: idx + 1 },
    });
    nextEdges.push(
      makeFlowEdge(prevId, qNode.id, condMap.get(`${prevId}->${qNode.id}`) ?? null)
    );
    prevId = qNode.id;
    currentY += QUESTION_HEIGHT_GAP;
  });

  if (end) {
    nextNodes.push({ ...end, position: { x: NODE_X, y: currentY } });
    nextEdges.push(
      makeFlowEdge(prevId, END_NODE_ID, condMap.get(`${prevId}->${END_NODE_ID}`) ?? null)
    );
  }

  return { nodes: nextNodes, edges: nextEdges };
}

export function validateFormGraph(
  nodes: BuilderNode[],
  edges: BuilderEdge[]
): { valid: boolean; error?: string } {
  const questions = getOrderedQuestionNodes(nodes);
  const inputQuestions = questions.filter((q) => q.data.field.type !== 'section');
  if (inputQuestions.length === 0) {
    return { valid: false, error: 'Add at least 1 input question node before publishing.' };
  }

  const seenKeys = new Set<string>();
  for (const q of questions) {
    const { key, label } = q.data.field;
    if (!label.trim()) {
      return { valid: false, error: 'Every question node must have a label.' };
    }
    if (!key.trim()) {
      return { valid: false, error: `Question "${label}" is missing a field key.` };
    }
    if (seenKeys.has(key)) {
      return { valid: false, error: `Duplicate field key "${key}" found. Keys must be unique.` };
    }
    seenKeys.add(key);

    const ruleError = validateFieldConfigConsistency(q.data.field);
    if (ruleError) {
      return { valid: false, error: ruleError };
    }
  }

  const adj = new Map<string, string[]>();
  for (const n of nodes) adj.set(n.id, []);
  for (const e of edges) {
    adj.get(e.source)?.push(e.target);
  }

  const reachable = new Set<string>([HERO_NODE_ID]);
  const queue: string[] = [HERO_NODE_ID];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const nxt of adj.get(curr) || []) {
      if (!reachable.has(nxt)) {
        reachable.add(nxt);
        queue.push(nxt);
      }
    }
  }

  const orphan = questions.find((q) => !reachable.has(q.id));
  if (orphan) {
    return {
      valid: false,
      error: `Node "${orphan.data.field.label}" is disconnected from the flow.`,
    };
  }
  if (!reachable.has(END_NODE_ID)) {
    return { valid: false, error: 'Flow must connect through to the End node.' };
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  function hasCycle(nodeId: string): boolean {
    if (visiting.has(nodeId)) return true;
    if (visited.has(nodeId)) return false;
    visiting.add(nodeId);
    for (const nxt of adj.get(nodeId) || []) {
      if (hasCycle(nxt)) return true;
    }
    visiting.delete(nodeId);
    visited.add(nodeId);
    return false;
  }

  if (hasCycle(HERO_NODE_ID)) {
    return { valid: false, error: 'Flow contains a loop/cycle. Remove circular edges.' };
  }

  return { valid: true };
}
