import React, { useState, useCallback, useRef, useEffect } from 'react';
import type { Card } from '../../types/Card.js';
import type { Element } from '../../types/Element.js';
import type { Group } from '../../types/Group.js';
import type { Reference } from '../../types/Reference.js';
import type { View } from '../../types/View.js';
import { computeUsedElementIds } from '../../shared/viewCriteria.js';

interface ModelPanelProps {
  elements: Element[];
  references: Reference[];
  views: View[];
  activeViewId?: string;
  boardTitle?: string;
  boardPackageName?: string;
  onMetaSave?: (label: string, packageName: string | undefined) => void;
  onPlace?: (elementId: string, elementType: 'card' | 'group', x: number, y: number) => void;
  onDelete?: (elementId: string, elementType: 'card' | 'group') => void;
}

export const ModelPanel: React.FC<ModelPanelProps> = ({
  elements,
  references,
  views,
  activeViewId,
  boardTitle,
  boardPackageName,
  onMetaSave,
  onPlace,
  onDelete,
}) => {
  const cards = elements.filter((e): e is Card => e.elementType === 'card');
  const groups = elements.filter((e): e is Group => e.elementType === 'group');
  const activeView = views.find((v) => v.id === activeViewId);
  const viewType = activeView?.type;
  const usedElementIds = computeUsedElementIds(elements, references, activeViewId, viewType);

  // Inline meta-edit state
  const [editingMeta, setEditingMeta] = useState(false);
  const [metaLabel, setMetaLabel] = useState(boardTitle ?? '');
  const [metaPackageName, setMetaPackageName] = useState(boardPackageName ?? '');
  const metaLabelRef = useRef<HTMLInputElement>(null);

  // Sync edit-state from props when board title/packageName changes (e.g. after load).
  // useState initial value is only read on first mount, so changed props would otherwise
  // be ignored until an explicit cancel re-syncs them (handleMetaCancel does that).
  useEffect(() => {
    setMetaLabel(boardTitle ?? '');
    setMetaPackageName(boardPackageName ?? '');
  }, [boardTitle, boardPackageName]);

  const startDrag = (elementId: string, elementType: 'card' | 'group') => (e: React.DragEvent) => {
    e.dataTransfer.setData('application/cardboard-element', JSON.stringify({ elementId, elementType }));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDelete = (elementId: string, elementType: 'card' | 'group') => (e: React.MouseEvent) => {
    e.stopPropagation();
    onDelete?.(elementId, elementType);
  };

  const deleteIcon = (elementId: string, elementType: 'card' | 'group') => (
    <button
      draggable={false}
      onDragStart={(e) => e.stopPropagation()}
      onClick={handleDelete(elementId, elementType)}
      className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity duration-200 p-1.5 rounded hover:bg-red-50 text-red-500 hover:text-red-700 focus:outline-none"
      aria-label="Delete"
      title="Delete element"
    >
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 18L18 6M6 6l12 12" />
      </svg>
    </button>
  );

  const handleMetaSave = () => {
    const label = metaLabel.trim();
    const packageName = metaPackageName.trim();
    onMetaSave?.(label, packageName || undefined);
    setEditingMeta(false);
  };

  const handleMetaCancel = () => {
    setMetaLabel(boardTitle ?? '');
    setMetaPackageName(boardPackageName ?? '');
    setEditingMeta(false);
  };

  return (
    <aside className="w-60 bg-gray-50 border-r border-gray-200 flex flex-col h-full">
      <div className="p-4 border-b border-gray-200 flex flex-col">
        {editingMeta ? (
          <div className="space-y-2">
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Board label</label>
              <input
                ref={metaLabelRef}
                autoFocus
                value={metaLabel}
                onChange={(e) => setMetaLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleMetaSave();
                  if (e.key === 'Escape') handleMetaCancel();
                }}
                className="w-full px-2 py-1 border border-gray-300 rounded focus:ring-2 focus:ring-blue-500 focus:outline-none text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Package name (JS identifier)</label>
              <input
                value={metaPackageName}
                onChange={(e) => setMetaPackageName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleMetaSave();
                  if (e.key === 'Escape') handleMetaCancel();
                }}
                placeholder="e.g. myPackage"
                className="w-full px-2 py-1 border border-gray-300 rounded focus:ring-2 focus:ring-blue-500 focus:outline-none text-sm"
              />
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleMetaSave}
                className="px-3 py-1 bg-blue-500 text-white rounded text-sm hover:bg-blue-600 disabled:bg-gray-300"
              >
                Save
              </button>
              <button
                onClick={handleMetaCancel}
                className="px-3 py-1 text-gray-700 bg-gray-200 rounded text-sm hover:bg-gray-300"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between cursor-pointer group" onClick={() => setEditingMeta(true)}>
            <h2 className="text-sm font-semibold text-gray-700 truncate" title={boardTitle || 'Model'}>
              {boardTitle || 'Model'}
            </h2>
            <span className="text-xs text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity">edit</span>
          </div>
        )}
        <p className="text-xs text-gray-500 mt-1">
          Elements available to place in the{activeViewId ? ' current view' : ' view'}
        </p>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        <div className="text-xs font-semibold text-gray-400 uppercase px-2 mb-1">Cards</div>
        {cards.slice().sort((a, b) => (a.text || '').localeCompare(b.text || '')).map((card) => (
          <div
            key={card.id}
            draggable
            onDragStart={startDrag(card.id, 'card')}
            className="group relative flex items-center justify-between px-3 py-2 rounded border border-gray-200 bg-white text-gray-700 text-sm cursor-grab active:cursor-grabbing hover:border-gray-300 hover:bg-gray-100 transition"
            data-element-id={card.id}
            data-element-type="card"
          >
            <span
              title={card.text}
              className={usedElementIds.has(card.id) ? 'font-semibold' : undefined}
            >
              {card.text}
            </span>
            {deleteIcon(card.id, 'card')}
          </div>
        ))}
        {cards.length === 0 && (
          <div className="px-3 py-2 text-xs text-gray-400">No cards</div>
        )}
        <div className="text-xs font-semibold text-gray-400 uppercase px-2 mb-1 mt-3">Groups</div>
        {groups.slice().sort((a, b) => (a.label || '').localeCompare(b.label || '')).map((group) => (
          <div
            key={group.id}
            draggable
            onDragStart={startDrag(group.id, 'group')}
            className="group relative flex items-center justify-between px-3 py-2 rounded border border-gray-200 bg-white text-gray-700 text-sm cursor-grab active:cursor-grabbing hover:border-gray-300 hover:bg-gray-100 transition"
            data-element-id={group.id}
            data-element-type="group"
          >
            <span
              title={group.label}
              className={usedElementIds.has(group.id) ? 'font-semibold' : undefined}
            >
              {group.label}
            </span>
            {deleteIcon(group.id, 'group')}
          </div>
        ))}
        {groups.length === 0 && (
          <div className="px-3 py-2 text-xs text-gray-400">No groups</div>
        )}
      </div>
    </aside>
  );
};

export default ModelPanel;
