import React, { useState, useEffect, useCallback } from 'react';
import BoardView from './components/BoardView.js';
import Toolbar from './components/Toolbar.js';
import ModelPanel from './components/ModelPanel.js';
import BoardUserPicker from './components/BoardUserPicker.js';
import ToolService, { ToolType } from './services/ToolService.js';
import UserService from './services/UserService.js';
import WebSocketService from './services/WebSocketService.js';
import BoardService from './services/BoardService.js';
import type { UsersUpdatePayload, UserDirectoryUpdatePayload } from './services/WebSocketService.js';
import { User } from '../types/User.js';
import type { Element } from '../types/Element.js';
import type { Reference } from '../types/Reference.js';
import type { View } from '../types/View.js';
import { quantizeScalar } from '../shared/geometry.js';
import { isValidPackageName } from '../shared/packageNameValidation.js';
import { derivePackageNameFromTitle } from '../shared/packageName.js';
import {
  CARD_DEFAULT_WIDTH,
  CARD_DEFAULT_HEIGHT,
  GROUP_DEFAULT_WIDTH,
  GROUP_DEFAULT_HEIGHT,
} from '../shared/element-sizes.js';

interface BoardData {
  elements: unknown[];
  views: View[];
  references: unknown[];
}

export interface AppProps {
  // Define props if needed
}

const App: React.FC<AppProps> = () => {
  // Get tool service instance
  const toolService = ToolService.getInstance();

  // State for selected tool (using service)
  const [selectedTool, setSelectedTool] = useState<ToolType>(
    toolService.getSelectedTool()
  );
  const [user, setUser] = useState<User | null>(null);
  const [userInitialized, setUserInitialized] = useState<boolean>(false);
  const [goodbye, setGoodbye] = useState<boolean>(false);
  const [connectedUsers, setConnectedUsers] = useState<number>(0);
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [boardId, setBoardIdState] = useState<string>(() => {
    return UserService.getInstance().getStoredBoardId() ?? '';
  });
  const [suggestedName, setSuggestedName] = useState<string>('');
  const [suggestedColor, setSuggestedColor] = useState<string | null>(null);

  // Board views and the currently active view (MVC: view selection is controller state)
  const [views, setViews] = useState<View[]>([]);
  const [activeViewId, setActiveViewId] = useState<string>('view-usecase');
  // Full model (elements) for the left-hand model panel.
  const [boardElements, setBoardElements] = useState<Element[]>([]);
  const [boardReferences, setBoardReferences] = useState<Reference[]>([]);
  const [boardTitle, setBoardTitle] = useState<string>('');
  const [boardPackageName, setBoardPackageName] = useState<string>('');

  const loadBoard = useCallback(async () => {
    const defaultViews: View[] = [
      { id: 'view-usecase', name: 'Usecase', type: 'Usecase', isDefault: true },
      { id: 'view-functional', name: 'Functional', type: 'Functional' },
    ];
    setViews(defaultViews);
    setActiveViewId('view-usecase');

    try {
      const response = await fetch('/api/board' + (boardId ? `?boardId=${encodeURIComponent(boardId)}` : ''));
      if (!response.ok) return;
      const board = await response.json();
      const serverViews: View[] = Array.isArray(board.views) ? board.views : [];
      if (serverViews.length > 0) {
        setViews(serverViews);
        const defaultView = serverViews.find((v) => v.isDefault) || serverViews[0];
        setActiveViewId(defaultView.id);
      }
      setBoardElements(Array.isArray(board.elements) ? board.elements : []);
      setBoardReferences(Array.isArray(board.references) ? board.references : []);
      setBoardTitle(board.title ?? '');
      setBoardPackageName(board.packageName ?? '');
    } catch (err) {
      console.error('Failed to load board:', err);
    }
  }, [boardId]);

  useEffect(() => {
    if (!boardId) return;
    loadBoard();
  }, [loadBoard, boardId]);

  const handleViewChange = useCallback((viewId: string) => {
    setActiveViewId(viewId);
  }, []);

  // Place a model element onto the current view: create a reference (or reposition
  // an existing one) at the drop position.
  const handlePlace = useCallback(
    async (elementId: string, elementType: 'card' | 'group', x: number, y: number) => {
      if (!activeViewId) return;
      const width = elementType === 'card' ? CARD_DEFAULT_WIDTH : GROUP_DEFAULT_WIDTH;
      const height = elementType === 'card' ? CARD_DEFAULT_HEIGHT : GROUP_DEFAULT_HEIGHT;

      // Link a dropped card to the group it lands on: groupId is the target
      // group's elementId, stored as the sole source of truth on the reference.
      // Hit-test uses raw drop coordinates (quantization only at storage) so a
      // boundary drop is not missed.
      let groupId: string | undefined;
      if (elementType === 'card') {
        const groupElementIds = new Set(
          boardElements.filter((e) => e.elementType === 'group').map((e) => e.id),
        );
        const targetGroupRef = boardReferences.find(
          (g) =>
            groupElementIds.has(g.elementId) &&
            g.viewId === activeViewId &&
            x >= g.x &&
            x <= g.x + g.width &&
            y >= g.y &&
            y <= g.y + g.height,
        );
        groupId = targetGroupRef?.elementId;
      }
      try {
        const boardService = BoardService.getInstance();
        const refId = await boardService.getNewId('ref');
        const board = await boardService.addReference({
          id: refId,
          elementId,
          x: quantizeScalar(x),
          y: quantizeScalar(y),
          width: quantizeScalar(width),
          height: quantizeScalar(height),
          viewId: activeViewId,
          groupId,
        });
        setBoardElements(Array.isArray(board.elements) ? board.elements : []);
        setBoardReferences(Array.isArray(board.references) ? board.references : []);
      } catch (err) {
        console.error('Failed to place element:', err);
      }
      window.dispatchEvent(new CustomEvent('board:changed'));
    },
    [activeViewId, boardElements, boardReferences],
  );

  // Delete a model element (card or group): the server removes the element and all
  // references to it (view placements, plus connections targeting a deleted card).
  const handleDeleteElement = useCallback(
    async (elementId: string, elementType: 'card' | 'group') => {
      const elementTypeLabel = elementType === 'card' ? 'card' : 'group';
      if (
        !window.confirm(
          `Delete ${elementTypeLabel} "${elementId}"?\r\n\r\nThis removes the element and all its placements on views.`,
        )
      ) {
        return;
      }
      const boardService = BoardService.getInstance();
      try {
        if (elementType === 'card') {
          const { elements, references } = await boardService.deleteCard(elementId);
          setBoardElements(elements);
          setBoardReferences(references);
        } else {
          const { elements, references } = await boardService.deleteGroup(elementId);
          setBoardElements(elements);
          setBoardReferences(references);
        }
      } catch (err) {
        console.error('Failed to delete element:', err);
        alert(
          `Failed to delete ${elementType}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      window.dispatchEvent(new CustomEvent('board:changed'));
    },
    [],
  );

  // Handle tool selection through service
  const handleToolSelect = (tool: ToolType) => {
    toolService.setSelectedTool(tool);
    setSelectedTool(tool);
  };

  // On mount, check localStorage for an existing user and board
  useEffect(() => {
    const storedBoardId = UserService.getInstance().getStoredBoardId();
    if (storedBoardId) {
      setBoardIdState(storedBoardId);
    }

    const storedUser = UserService.getInstance().getStoredUser();
    if (storedUser) {
      UserService.getInstance()
        .getUsers()
        .then((users) => {
          const exists = users.some((u) => u.name === storedUser.name);
          if (exists) {
            setUser(storedUser);
          } else {
            setSuggestedName(storedUser.name);
            setSuggestedColor(storedUser.color ?? null);
          }
        })
        .catch(() => {
          setSuggestedName(storedUser.name);
          setSuggestedColor(storedUser.color ?? null);
        })
        .finally(() => setUserInitialized(true));
    } else {
      setUserInitialized(true);
    }
  }, []);

  // Connect to the WebSocket and subscribe to real-time updates
  useEffect(() => {
    if (!boardId) return;
    const ws = WebSocketService.getInstance();
    ws.setBoardId(boardId);
    ws.connect();

    const unsubscribeBoard = ws.onBoardUpdate((payload) => {
      if (payload.boardId !== boardId) {
        return;
      }
      if (ws.isRecentLocalMutation()) {
        return;
      }
      if (payload.board) {
        setBoardElements(Array.isArray(payload.board.elements) ? payload.board.elements : []);
        setBoardReferences(Array.isArray(payload.board.references) ? payload.board.references : []);
      }
    });

    const unsubscribeUsers = ws.onUsersUpdate((payload: UsersUpdatePayload) => {
      if (payload.boardId !== boardId) {
        return;
      }
      setConnectedUsers(payload.count);
      setOnlineUserIds(payload.onlineUserIds ?? []);
    });

    const unsubscribeDirectory = ws.onUsersDirectoryUpdate((payload: UserDirectoryUpdatePayload) => {
      if (payload.boardId !== boardId) {
        return;
      }
      UserService.getInstance().setUsers(payload.users);
    });

    return () => {
      unsubscribeBoard();
      unsubscribeUsers();
      unsubscribeDirectory();
    };
  }, [boardId]);

  // Re-identify this socket with the current user whenever (re)connected,
  // so the server counts this user as online.
  useEffect(() => {
    if (!user || !boardId) return;
    const ws = WebSocketService.getInstance();
    const unsubscribeConnect = ws.onConnect(() => {
      ws.emitUserIdentify({ userId: user.id, userName: user.name, boardId });
    });
    if (ws.isConnected()) {
      ws.emitUserIdentify({ userId: user.id, userName: user.name, boardId });
    }
    return () => unsubscribeConnect();
  }, [user]);

  // When a user is confirmed via the picker, persist and show the app
  const handleUserConfirm = (
    confirmedBoardId: string,
    confirmedBoardName: string,
    confirmedModelName: string | undefined,
    confirmedUser: User,
  ) => {
    UserService.getInstance().setStoredUser(confirmedUser);
    UserService.getInstance().setStoredBoardId(confirmedBoardId);
    setUser(confirmedUser);
    setBoardIdState(confirmedBoardId);
    setBoardLabel(confirmedBoardName);
    setBoardModelName(confirmedModelName ?? '');
    const ws = WebSocketService.getInstance();
    ws.setBoardId(confirmedBoardId);
    ws.emitUserIdentify({
      userId: confirmedUser.id,
      userName: confirmedUser.name,
      boardId: confirmedBoardId,
    });
  };

  // Save board title and package name metadata
  const handleBoardMetaSave = async (label: string, packageName: string | undefined) => {
    const effectivePackageName = packageName || derivePackageNameFromTitle(label);
    if (effectivePackageName !== undefined && effectivePackageName !== null && effectivePackageName !== '' && !isValidPackageName(effectivePackageName)) {
      alert('Package name must be a valid JavaScript identifier.');
      return;
    }
    try {
      const response = await fetch(`/api/boards/${boardId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: label, packageName: effectivePackageName ?? undefined }),
      });
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        alert(errData.error || 'Failed to save board metadata.');
        return;
      }
      setBoardTitle(label);
      setBoardPackageName(effectivePackageName ?? '');
    } catch (err) {
      console.error('Failed to save board metadata:', err);
      alert('Failed to save board metadata.');
    }
  };

  // Delete user: remove from server directory AND clear local storage, then show goodbye screen
  const handleDeleteUser = async (userToDelete: User) => {
    if (!window.confirm(`Delete user "${userToDelete.name}" from the directory? This cannot be undone.`)) {
      return;
    }
    try {
      await UserService.getInstance().removeUser(userToDelete.id);
      UserService.getInstance().clearStoredUser();
      UserService.getInstance().clearStoredBoardId();
      setGoodbye(true);
    } catch (err) {
      console.error('Failed to delete user:', err);
      alert(`Failed to delete user: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Logout user: clear local storage only, keep user in directory, then show goodbye screen
  const handleLogoutUser = (userToLogout: User) => {
    UserService.getInstance().clearStoredUser();
    UserService.getInstance().clearStoredBoardId();
    setGoodbye(true);
  };

  // Goodbye screen after logout or delete
  if (goodbye) {
    return (
      <div className="app h-screen bg-white overflow-hidden flex flex-col items-center justify-center">
        <h1 className="text-2xl font-medium text-gray-900">CardBoard: Good bye</h1>
      </div>
    );
  }

  // Before a user is established, show only the picker modal
  if (!userInitialized) {
    return null;
  }

  if (!user || !boardId) {
    return (
      <div className="app h-screen bg-white overflow-hidden flex flex-col">
        <header className="px-6 py-4 text-lg font-medium text-gray-900 border-b border-gray-200">
          Welcome to CardBoard
        </header>
        <div className="flex-1 flex items-center justify-center">
          <BoardUserPicker
            onConfirm={handleUserConfirm}
            initialName={suggestedName}
            initialColor={suggestedColor}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="app h-screen bg-gray-100 overflow-hidden flex flex-col">
      {/* Toolbar with service and user */}
      <Toolbar
        selectedTool={selectedTool}
        onToolSelect={handleToolSelect}
        user={user}
        connectedUsers={connectedUsers}
        onlineUserIds={onlineUserIds}
        views={views}
        activeViewId={activeViewId}
        elements={boardElements}
        references={boardReferences}
        onViewChange={handleViewChange}
        onDeleteUser={handleDeleteUser}
        onLogoutUser={handleLogoutUser}
      />

      {/* Board view takes remaining space */}
      <div className="flex-1 overflow-hidden pt-12 flex h-full">
        <ModelPanel
          elements={boardElements}
          references={boardReferences}
          views={views}
          activeViewId={activeViewId}
          boardTitle={boardTitle}
          boardPackageName={boardPackageName}
          onMetaSave={handleBoardMetaSave}
          onPlace={handlePlace}
          onDelete={handleDeleteElement}
        />
        <div className="flex-1 relative min-w-0">
          {/* Add pt-12 to account for toolbar height */}
        <BoardView
          selectedTool={selectedTool}
          onToolChange={handleToolSelect}
          currentUser={user}
          views={views}
          activeViewId={activeViewId}
          onViewChange={handleViewChange}
          onPlace={handlePlace}
          onElementAdded={setBoardElements}
          onReferencesChanged={setBoardReferences}
          onCardTextChanged={(id, text) => setBoardElements((prev) => prev.map((c) => c.id === id ? { ...c, text } : c))}
          onGroupLabelChanged={(id, label) => setBoardElements((prev) => prev.map((g) => g.id === id ? { ...g, label } : g))}
        />
        </div>
      </div>
    </div>
  );
};

export default App;
