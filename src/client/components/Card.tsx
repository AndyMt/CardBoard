import { useState, useEffect, useRef } from 'react';
import { useElementSelection } from '../hooks/useElementSelection.js';
import { UNKNOWN_USER_COLOR } from '../../shared/userColorNormalization.js';
import {
  CARD_DEFAULT_WIDTH,
  CARD_DEFAULT_HEIGHT,
} from '../../shared/element-sizes.js';

interface CardProps {
  id: string;
  text: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  isSelected: boolean;
  onTextChange?: (id: string, newText: string) => void;
  onTextCommit?: (id: string, newText: string) => void;
  onEditingChange?: (id: string, editing: boolean) => void;
  onHeightChange?: (id: string, height: number) => void;
  onEditEnd?: (id: string, height: number) => void;
  onSelect?: (id: string, ctrlKey?: boolean) => void;
  onCardClick?: (id: string, ctrlKey: boolean) => void;
  onCardMouseDown?: (id: string) => void;
  onDragStart?: (e: React.PointerEvent, id: string, type: 'card' | 'group') => void;
  onResizeStart?: (e: React.PointerEvent, id: string) => void;
  isResizing?: boolean;
  tool?: string;
  createdBy?: string;
  createdColor?: string;
  autoFocus?: boolean;
  groupId?: string;
}

export const Card: React.FC<CardProps> = ({
  id,
  text,
  x,
  y,
  width = CARD_DEFAULT_WIDTH,
  height = CARD_DEFAULT_HEIGHT,
  isSelected = false,
  onTextChange,
  onTextCommit,
  onEditingChange,
  onHeightChange,
  onEditEnd,
  onSelect,
  onCardClick,
  onCardMouseDown,
  onDragStart,
  onResizeStart,
  isResizing = false,
  tool = 'select',
  createdBy,
  createdColor,
  autoFocus = false,
  groupId,
}) => {
  const [cardText, setCardText] = useState(text);
  const [isEditing, setIsEditing] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const autoFocusRef = useRef(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const [contentHeight, setContentHeight] = useState(20);
  const prevEditingRef = useRef(false);
  const contentMeasuredRef = useRef(false);
  const { handleMouseDown, handleMouseUp } = useElementSelection(
    id,
    onCardClick,
    2
  );

  useEffect(() => {
    if (!isEditing && text !== cardText) {
      setCardText(text);
    }
  }, [text, isEditing, cardText]);

  useEffect(() => {
    onEditingChange?.(id, isEditing);
  }, [id, isEditing, onEditingChange]);

  useEffect(() => {
    if (!contentMeasuredRef.current && !isEditing && textRef.current) {
      const measuredHeight = textRef.current.scrollHeight;
      const measuredContentHeight = Math.max(measuredHeight, 20);
      setContentHeight(measuredContentHeight);
      contentMeasuredRef.current = true;
    }
    return () => {
      contentMeasuredRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (prevEditingRef.current && !isEditing) {
      // Editing just ended (user committed). Persist final height without re-measuring.
      onEditEnd?.(id, 14 + contentHeight + 8);
    }
    prevEditingRef.current = isEditing;
  }, [id, isEditing, contentHeight, onEditEnd]);

  const updateHeight = (): number => {
    if (isEditing && textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      const height = textareaRef.current.scrollHeight;
      const contentHeight = Math.max(height, 20);
      setContentHeight(contentHeight);
      // Sync total card height: drag handle (14px) + content height + bottom margin (8px)
      onHeightChange?.(id, 14 + contentHeight + 8);
      return contentHeight;
    } else if (!isEditing && textRef.current) {
      const height = textRef.current.scrollHeight;
      const contentHeight = Math.max(height, 20);
      setContentHeight(contentHeight);
      // Sync total card height: drag handle (14px) + content height + bottom margin (8px)
      onHeightChange?.(id, 14 + contentHeight + 8);
      return contentHeight;
    }
    return contentHeight;
  };

  const style = {
    left: `${x}px`,
    top: `${y}px`,
    width: `${width}px`,
    minHeight: `${height}px`,
    zIndex: 3,
  };

  const handleCardMouseDown = (e: React.MouseEvent) => {
    e.stopPropagation();
    onCardMouseDown?.(id);
  };

  const handleTextChange = (newText: string) => {
    setCardText(newText);
    if (onTextChange) {
      onTextChange(id, newText);
    }
  };

  const commitText = () => {
    if (onTextCommit) {
      onTextCommit(id, cardText);
    }
  };



  const handleContentClick = () => {
    // Start editing on single click (only when not in connection tool)
    if (tool === 'connection') return;
    setIsEditing(true);
  };

  // Auto-focus and select all text when editing starts
  useEffect(() => {
    if (isEditing && textareaRef.current) {
      textareaRef.current.focus();
      textareaRef.current.select();
    }
  }, [isEditing]);

  // Enter edit mode on mount when autoFocus is true
  useEffect(() => {
    if (autoFocus && !autoFocusRef.current && !isEditing) {
      autoFocusRef.current = true;
      setIsEditing(true);
    }
  }, [autoFocus, isEditing]);

  return (
    <div
      ref={cardRef}
      style={style}
      data-card-id={id}
      onMouseDown={(e) => { if (tool !== 'connection') handleMouseDown(e); handleCardMouseDown(e); }}
      onMouseUp={(e) => { if (tool !== 'connection') handleMouseUp(e); }}
      onClick={(e) => e.stopPropagation()}
      className={`absolute border-2 border-solid ${groupId ? 'border-gray-500' : 'border-gray-800'} rounded-lg bg-white flex flex-col overflow-hidden card-component ${isSelected ? 'selected' : ''}`}
    >
      {/* Drag handle - 8px visible bar, 14px active area */}
      <div
        data-drag-handle="card"
        onPointerDown={(e) => { e.stopPropagation(); onDragStart?.(e, id, 'card'); }}
        style={{ touchAction: 'none', userSelect: 'none', background: `linear-gradient(to bottom, ${createdColor || UNKNOWN_USER_COLOR} 8px, transparent 8px)` }}
        className={`h-[14px] w-full drag-handle-area ${tool === 'select' ? 'cursor-move' : ''}`}
      ></div>
      
      {/* Content area */}
      <div className="flex-1" style={{ marginLeft: '8px', marginRight: '8px', marginBottom: '0px' }}>
        {isEditing ? (
          <textarea
            ref={textareaRef}
            value={cardText}
            rows={1}
            onChange={(e) => {
              handleTextChange(e.target.value);
              updateHeight();
            }}
            onBlur={() => {
              setIsEditing(false);
              commitText();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                setIsEditing(false);
                commitText();
              }
            }}
            className="outline-none w-full bg-blue-50 rounded resize-none"
            style={
              {
                whiteSpace: 'pre-wrap',
                wordWrap: 'break-word',
                fontFamily: 'inherit',
                fontSize: 'inherit',
                lineHeight: '1.4',
                minHeight: '20px',
                boxSizing: 'border-box',
                border: 'none',
                paddingLeft: '0px',
                paddingRight: '0px',
                paddingTop: '0px',
                paddingBottom: '0px',
                fieldSizing: 'content',
                height: `${contentHeight}px`
              }
            }
          />
        ) : (
          <div
            ref={textRef}
            onClick={handleContentClick}
            className={`w-full ${tool === 'select' ? 'cursor-text' : ''} hover:bg-gray-50 rounded`}
            style={
              {
                whiteSpace: 'pre-wrap',
                wordWrap: 'break-word',
                fontFamily: 'inherit',
                fontSize: 'inherit',
                lineHeight: '1.4',
                minHeight: '20px',
                boxSizing: 'border-box',
                paddingLeft: '0px',
                paddingRight: '0px',
                paddingTop: '0px',
                paddingBottom: '0px',
                height: `${contentHeight}px`
              }
            }
          >
            {cardText || 'Click to edit'}
          </div>
        )}
      </div>

      {/* Resize handle - bottom-right corner triangle */}
      <div
        data-resize-handle="card"
        onPointerDown={(e) => { e.stopPropagation(); onResizeStart?.(e, id); }}
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          position: 'absolute',
          right: 0,
          bottom: 0,
          width: 12,
          height: 12,
          backgroundColor: '#d1d5db',
          clipPath: 'polygon(0 100%, 100% 100%, 100% 0)',
          zIndex: 20,
          cursor: 'nwse-resize',
          touchAction: 'none',
          userSelect: 'none',
        }}
        className={`resize-handle ${isResizing ? 'active' : ''}`}
      ></div>
    </div>
  );
};

export default Card;
