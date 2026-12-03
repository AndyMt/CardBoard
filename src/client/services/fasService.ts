import type { Card } from '../../types/Card.js';
import type { Group } from '../../types/Group.js';
import type { Element } from '../../types/Element.js';
import type { Reference } from '../../types/Reference.js';
import type { Board } from '../../types/Board.js';
import type { View } from '../../types/View.js';
import WebSocketService from './WebSocketService.js';
import { transliterate, derivePackageNameFromTitle } from '../../shared/packageName.js';

interface ActionEntry {
  card: Card;
  cardID: string;
  name: string;
  index: number;
}

interface GroupEntry {
  group: Group;
  name: string;
  index: number;
}

interface FlowCell {
  source: string;
  target: string;
  item: string;
}

interface FasMatrix {
  actions: ActionEntry[];
  groups: GroupEntry[];
  flows: FlowCell[];
  // groupId -> Set of actionId (G matrix: groups × actions)
  membership: Map<string, Set<string>>;
}

function toIdentifier(raw: string, fallback: string): string {
  const cleaned = transliterate(raw).replace(/[^A-Za-z0-9_]/g, '');
  const prefixed = /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned;
  return prefixed || fallback;
}

function toActionName(raw: string): string {
  const words = transliterate(raw.trim()).split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'unnamed';
  const first = words[0].charAt(0).toLowerCase() + words[0].slice(1);
  const rest = words.slice(1).map((w: string) => w.charAt(0).toUpperCase() + w.slice(1));
  return toIdentifier([first, ...rest].join(''), 'unnamed');
}

function uniqueName(base: string, used: Set<string>): string {
  let candidate = base;
  let n = 2;
  while (used.has(candidate)) {
    candidate = `${base}_${n}`;
    n += 1;
  }
  used.add(candidate);
  return candidate;
}

function compareCardIDs(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (pa[i] ?? -1) - (pb[i] ?? -1);
    if (diff !== 0) return diff;
  }
  return 0;
}

function parseActionCard(card: Card): ActionEntry | null {
  const match = /^\s*=\s*([\d][\d.]*)\s*(.*)$/.exec(card.text ?? '');
  if (!match) return null;
  return {
    card,
    cardID: match[1],
    name: toActionName(match[2]),
    index: 0,
  };
}

function isActionCard(element: Element): element is Card {
  return element.elementType === 'card';
}

function isGroupElement(element: Element): element is Group {
  return element.elementType === 'group';
}

function getGroupIdForElement(elementId: string, viewId: string, references: Reference[]): string | undefined {
  for (const r of references) {
    if (r.elementId === elementId && r.viewId === viewId && r.groupId) {
      return r.groupId;
    }
  }
  return undefined;
}

export function buildFasMatrix(board: Board, viewId: string): FasMatrix {
  const elements = board.elements ?? [];
  const references = board.references ?? [];

  const viewElementIds = new Set<string>();
  for (const ref of references) {
    if (ref.viewId === viewId) {
      viewElementIds.add(ref.elementId);
    }
  }

  // Actions: cards with text starting with '=' present in the view.
  const rawActions = elements
    .filter(isActionCard)
    .filter((c) => /^\s*=/.test(c.text ?? ''))
    .filter((c) => viewElementIds.has(c.id))
    .map(parseActionCard)
    .filter((a): a is ActionEntry => a !== null)
    .sort((a, b) => a.name.localeCompare(b.name));

  const usedActionNames = new Set<string>();
  const actions: ActionEntry[] = rawActions.map((a, index) => ({
    ...a,
    name: uniqueName(a.name, usedActionNames),
    index,
  }));
  const actionById = new Map(actions.map((a) => [a.card.id, a]));

  // Functional groups: groups with label starting with '>' present in the view.
  const rawGroups = elements
    .filter(isGroupElement)
    .filter((g) => /^\s*>/.test(g.label ?? ''))
    .filter((g) => viewElementIds.has(g.id))
    .map((g) => ({ group: g, name: (g.label ?? '').replace(/^\s*>\s*/, '').trim() }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const usedGroupNames = new Set<string>();
  const groups: GroupEntry[] = rawGroups.map((g, index) => ({
    ...g,
    name: uniqueName(g.name, usedGroupNames),
    index,
  }));
  const groupById = new Map(groups.map((g) => [g.group.id, g]));

  // Membership from references: groupId -> Set of actionId (G matrix: groups × actions).
  const membership = new Map<string, Set<string>>();
  for (const action of actions) {
    const groupId = getGroupIdForElement(action.card.id, viewId, references);
    if (groupId && groupById.has(groupId)) {
      let set = membership.get(groupId);
      if (!set) {
        set = new Set();
        membership.set(groupId, set);
      }
      set.add(action.card.id);
    }
  }

  // Validate: every action in the view must be assigned to a functional group.
  // Ungrouped actions break F = G · O · Gᵀ because they contribute to no group cell.
  const unassignedActions = actions.filter((action) => {
    for (const actionIds of membership.values()) {
      if (actionIds.has(action.card.id)) {
        return false;
      }
    }
    return true;
  });
  if (unassignedActions.length > 0) {
    throw new Error(
      `FAS method aborted: unassigned action card(s) in Functional view: ${unassignedActions.map((a) => a.card.text).join(', ')}`
    );
  }

  // Object flows: connections between actions in the view.
  const flows: FlowCell[] = [];
  const seenFlows = new Set<string>();
  for (const action of actions) {
    for (const conn of action.card.connections ?? []) {
      if (!conn.name) continue;
      const target = actionById.get(conn.targetCardId);
      if (!target) continue;
      const item = transliterate(conn.name.trim().replace(/^\s*%\d+\s*/, '')).replace(/[^A-Za-z0-9_]/g, '_') || 'item';
      const key = `${action.card.id}->${target.card.id}:${item}`;
      if (seenFlows.has(key)) continue;
      seenFlows.add(key);
      flows.push({ source: action.card.id, target: target.card.id, item });
    }
  }

  return { actions, groups, flows, membership };
}

export function computeF(matrix: FasMatrix): string[][] {
  const { actions, groups, flows, membership } = matrix;
  const n = groups.length;

  // reverse map: actionId -> Set of groupIds
  const actionToGroups = new Map<string, Set<string>>();
  for (const [groupId, actionIds] of membership) {
    for (const actionId of actionIds) {
      let set = actionToGroups.get(actionId);
      if (!set) {
        set = new Set();
        actionToGroups.set(actionId, set);
      }
      set.add(groupId);
    }
  }

  const groupIndex = new Map(groups.map((g, i) => [g.group.id, i]));

  // F = G · O · Gᵀ => groups × groups; cell (gi, gj) = items from actions in group gi
  // to actions in group gj.
  const f: Set<string>[][] = Array.from({ length: n }, () =>
    Array.from({ length: n }, () => new Set<string>()),
  );

  for (const flow of flows) {
    const sourceGroups = actionToGroups.get(flow.source) ?? new Set<string>();
    const targetGroups = actionToGroups.get(flow.target) ?? new Set<string>();
    for (const sg of sourceGroups) {
      const gi = groupIndex.get(sg);
      if (gi === undefined) continue;
      for (const tg of targetGroups) {
        const gj = groupIndex.get(tg);
        if (gj === undefined) continue;
        f[gi][gj].add(flow.item);
      }
    }
  }

  return f.map((row) => row.map((cell) => Array.from(cell).join(' + ')));
}

export function renderFasMatrix(matrix: FasMatrix, sourceViewName: string): string {
  const { actions, groups, flows, membership } = matrix;
  const f = computeF(matrix);

  const lines: string[] = [];
  lines.push('# FAS Matrix');
  lines.push('');
  lines.push(`Source view: ${sourceViewName}`);
  lines.push(`Actions: ${actions.length} | Functional groups: ${groups.length} | Flows: ${flows.length}`);
  lines.push('');

  // Object Flow Matrix (O): actions × actions
  lines.push('## Object Flow Matrix (O)');
  lines.push('');
  lines.push('| Source \\ Target | ' + actions.map((a) => a.name).join(' | ') + ' |');
  lines.push('|---|' + actions.map(() => '---').join('|') + '|');

  const flowByPair = new Map<string, string>();
  for (const flow of flows) {
    const existing = flowByPair.get(`${flow.source}->${flow.target}`);
    flowByPair.set(`${flow.source}->${flow.target}`, existing ? `${existing}, ${flow.item}` : flow.item);
  }

  for (const source of actions) {
    const row: string[] = [source.name];
    for (const target of actions) {
      const cell = flowByPair.get(`${source.card.id}->${target.card.id}`) ?? '';
      row.push(cell);
    }
    lines.push('| ' + row.join(' | ') + ' |');
  }
  lines.push('');

  // Grouping Matrix (G): groups × actions
  lines.push('## Grouping Matrix (G)');
  lines.push('');
  lines.push('| Group \\ Action | ' + actions.map((a) => a.name).join(' | ') + ' |');
  lines.push('|---|' + actions.map(() => '---').join('|') + '|');

  for (const group of groups) {
    const row: string[] = [group.name];
    const actionIds = membership.get(group.group.id) ?? new Set<string>();
    for (const action of actions) {
      row.push(actionIds.has(action.card.id) ? 'X' : '');
    }
    lines.push('| ' + row.join(' | ') + ' |');
  }
  lines.push('');

  // Functional Architecture (F): groups × groups
  lines.push('## Functional Architecture (F = G · O · Gᵀ)');
  lines.push('');
  lines.push('| Group \\ Group | ' + groups.map((g) => g.name).join(' | ') + ' |');
  lines.push('|---|' + groups.map(() => '---').join('|') + '|');

  for (let gi = 0; gi < groups.length; gi += 1) {
    const row: string[] = [groups[gi].name];
    for (let gj = 0; gj < groups.length; gj += 1) {
      row.push(f[gi][gj]);
    }
    lines.push('| ' + row.join(' | ') + ' |');
  }
  lines.push('');

  lines.push('---');
  lines.push('Generated by CardBoard FAS-as-a-Formula integration.');

  return lines.join('\n') + '\n';
}

export async function downloadFasMatrixExport(): Promise<void> {
  const boardId = WebSocketService.getInstance().getBoardId();
  const response = await fetch(`/api/board${boardId ? `?boardId=${encodeURIComponent(boardId)}` : ''}`);
  if (!response.ok) {
    throw new Error(`Failed to fetch board: ${response.statusText}`);
  }
  const board = (await response.json()) as Board;

  const functionalView = board.views?.find((v: View) => v.type === 'Functional');
  if (!functionalView) {
    throw new Error('No Functional view found on the board.');
  }

  const matrix = buildFasMatrix(board, functionalView.id);
  const markdown = renderFasMatrix(matrix, functionalView.name);

  const packageName = board.packageName ?? derivePackageNameFromTitle((board as { title?: string; packageName?: string }).title ?? '');
  const fileName = `${packageName}.fas.md`;

  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
