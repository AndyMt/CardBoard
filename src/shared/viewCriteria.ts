import type { Element } from '../types/Element.js';
import type { Group } from '../types/Group.js';
import type { Reference } from '../types/Reference.js';
import type { ViewType } from '../types/View.js';

export const GROUP_PREFIX_BY_VIEW_TYPE: Record<ViewType, string> = {
  Usecase: '=',
  Functional: '>',
};

export function getGroupPrefix(viewType: ViewType): string {
  return GROUP_PREFIX_BY_VIEW_TYPE[viewType];
}

export function isGroupEligibleForView(groupLabel: string | undefined, viewType: ViewType): boolean {
  const prefix = getGroupPrefix(viewType);
  return (groupLabel ?? '').startsWith(prefix);
}

export function computeUsedElementIds(
  elements: Element[],
  references: Reference[],
  activeViewId: string | undefined,
  viewType: ViewType | undefined,
): Set<string> {
  if (!activeViewId) return new Set();

  const viewRefs = references.filter((r) => r.viewId === activeViewId);
  const usedIds = new Set<string>();

  for (const ref of viewRefs) {
    const element = elements.find((e) => e.id === ref.elementId);
    if (!element) continue;
    if (element.elementType === 'card') {
      usedIds.add(element.id);
    } else if (element.elementType === 'group' && viewType) {
      const group = element as Group;
      if (isGroupEligibleForView(group.label, viewType)) {
        usedIds.add(element.id);
      }
    }
  }

  return usedIds;
}

export function getAllEligibleElementIds(
  elements: Element[],
  viewType: ViewType | undefined,
): Set<string> {
  const eligibleIds = new Set<string>();
  for (const element of elements) {
    if (element.elementType === 'card') {
      eligibleIds.add(element.id);
    } else if (element.elementType === 'group' && viewType) {
      const group = element as Group;
      if (isGroupEligibleForView(group.label, viewType)) {
        eligibleIds.add(element.id);
      }
    }
  }
  return eligibleIds;
}
