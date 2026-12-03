import React, { useState, useEffect, useCallback } from 'react';
import { User, USER_COLORS } from '../../types/User.js';
import WebSocketService from '../services/WebSocketService.js';
import UserService from '../services/UserService.js';
import { isValidPackageName } from '../../shared/packageNameValidation.js';
import { derivePackageNameFromTitle } from '../../shared/packageName.js';

interface BoardUserPickerProps {
  onConfirm: (boardId: string, boardName: string, packageName: string | undefined, user: User) => void;
  initialName?: string;
  initialColor?: string | null;
}

interface BoardSummary {
  id: string;
  title: string;
  creatorId?: string;
}

const BoardUserPicker: React.FC<BoardUserPickerProps> = ({
  onConfirm,
  initialName,
  initialColor,
}) => {
  const [name, setName] = useState(initialName ?? '');
  const [color, setColor] = useState<string | null>(initialColor ?? null);
  const [matchedUserColor, setMatchedUserColor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [takenColors, setTakenColors] = useState<Set<string>>(new Set());
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(null);
  const [newBoardName, setNewBoardName] = useState('');
  const [packageName, setPackageName] = useState('');

  const fetchBoards = useCallback(async () => {
    try {
      const response = await fetch('/api/boards');
      if (!response.ok) return;
      const data = await response.json();
      setBoards(Array.isArray(data.boards) ? data.boards : []);
    } catch (err) {
      console.error('Failed to fetch boards:', err);
    }
  }, []);

  useEffect(() => {
    fetchBoards();
    const unsubscribe = UserService.getInstance().onUsersDirectoryUpdate((users) => {
      setTakenColors(new Set(users.map((u) => u.color)));
    });
    return () => unsubscribe();
  }, [fetchBoards]);

  // When the board selection changes, update the board id on the WebSocket service
  // so color availability reflects only users of that board. With no board selected
  // (or when creating a new board), all colors are available since no users exist yet.
  useEffect(() => {
    const ws = WebSocketService.getInstance();
    const userService = UserService.getInstance();
    if (!selectedBoardId || selectedBoardId === 'new') {
      ws.setBoardId('');
      userService.invalidateUsers();
      setTakenColors(new Set());
      return;
    }
    ws.setBoardId(selectedBoardId);
    userService.invalidateUsers();
    userService.getUsers().then((users) => {
      setTakenColors(new Set(users.map((u) => u.color)));
    }).catch(() => {});
  }, [selectedBoardId]);

  const isColorTaken = (c: string) => takenColors.has(c);
  const boardSelected = selectedBoardId !== null && selectedBoardId !== 'new';
  // Only check color exhaustion when an existing board is selected.
  // When creating a new board (or none selected), no users exist yet, so all colors are available.
  const noColorsAvailable = boardSelected && USER_COLORS.every((c) => isColorTaken(c));

  // When the entered name matches an existing user, select that user's color.
  useEffect(() => {
    const boardSelected = selectedBoardId !== null && selectedBoardId !== 'new';
    if (!boardSelected) {
      setMatchedUserColor(null);
      return;
    }
    const trimmed = name.trim();
    if (trimmed.length <= 2) {
      setMatchedUserColor(null);
      return;
    }
    let cancelled = false;
    UserService.getInstance()
      .getUsers()
      .then((users) => {
        if (cancelled) return;
        const existing = users.find((u) => u.name === trimmed);
        if (existing) {
          setMatchedUserColor(existing.color);
          setColor(existing.color);
        } else {
          setMatchedUserColor(null);
        }
      })
      .catch(() => {
        setMatchedUserColor(null);
      });
    return () => {
      cancelled = true;
    };
  }, [name, selectedBoardId]);

  const selectedBoard = boards.find((b) => b.id === selectedBoardId);
  const isCreatingNew = selectedBoardId === 'new';

    const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    let finalBoardId = selectedBoardId ?? '';
    const finalBoardName =
      selectedBoard?.title ??
      (isCreatingNew ? newBoardName.trim() : '');
    const finalPackageName = isCreatingNew
      ? (packageName.trim() || derivePackageNameFromTitle(newBoardName.trim()))
      : undefined;

    if (!finalBoardId) {
      setError('Please select or create a board.');
      return;
    }
    if (isCreatingNew && !newBoardName.trim()) {
      setError('Please enter a board name.');
      return;
    }
    if (isCreatingNew && packageName.trim() !== '' && !isValidPackageName(packageName.trim())) {
      setError('Package name must be a valid JavaScript identifier.');
      return;
    }
    if (!name || name.trim() === '') {
      setError('Please enter a name.');
      return;
    }
    if (!color) {
      setError('Please select a color.');
      return;
    }

    setSubmitting(true);
    try {
      // Tell WebSocketService the target board id before registering the user,
      // so registerUser() writes to the correct board's users file.
      WebSocketService.getInstance().setBoardId(finalBoardId);

      // If creating a new board, create it on the server first.
      if (isCreatingNew) {
        const createResp = await fetch('/api/boards', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: newBoardName.trim(),
            creatorId: '', // will be filled by user registration below
            creatorName: name.trim(),
            packageName: finalPackageName,
          }),
        });
        if (!createResp.ok) {
          const errData = await createResp.json().catch(() => ({}));
          throw new Error(errData.error || 'Failed to create board.');
        }
        const created = await createResp.json();
        finalBoardId = created.id;
        setSelectedBoardId(created.id);
        // Refresh the board id after board creation
        WebSocketService.getInstance().setBoardId(created.id);
      }

      const result = await UserService.getInstance().registerUser(
        name.trim(),
        color,
      );
      UserService.getInstance().setStoredUser(result.user);
      UserService.getInstance().setStoredBoardId(finalBoardId);
      onConfirm(finalBoardId, finalBoardName, finalPackageName, result.user);
    } catch (err) {
      setError((err as Error).message || 'Failed to join board.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white rounded-lg shadow-xl p-6 w-full max-w-lg">
        <h2 className="text-lg font-semibold mb-4">Join a board</h2>
        <p className="text-sm text-gray-600 mb-4">
          Select an existing board or create a new one, then enter your name
          and pick a color. Board and user name are stored in this browser.<br></br>
          There is no password protection: you can jon with any existing 
          username on any board if you know it.
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Board selection */}
          <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Select or create Board
              </label>
              <select
                className="board-picker w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:outline-none"
                value={selectedBoardId ?? ''}
                onChange={(e) => setSelectedBoardId(e.target.value || null)}
                required
                autoFocus={!isCreatingNew}
              >
                <option value="" disabled>Select or create Board</option>
                {boards.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
              <option value="new">Create new board</option>
            </select>
            {isCreatingNew && (
              <div className="mt-2">
                <input
                  type="text"
                  value={newBoardName}
                  onChange={(e) => setNewBoardName(e.target.value)}
                  placeholder="New board name"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  autoFocus
                />
                <input
                  type="text"
                  value={packageName}
                  onChange={(e) => setPackageName(e.target.value)}
                  placeholder="Package name (JS identifier, optional)"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:outline-none mt-2"
                />
              </div>
            )}
          </div>

          <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                User Name
              </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>

          <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                User Color
              </label>
            <div className="flex flex-wrap gap-2">
              {USER_COLORS.map((c) => {
                const taken = isColorTaken(c);
                const visuallyTaken = taken;
                const matched = matchedUserColor !== null && matchedUserColor === c;
                const selected = color === c;
                let swatchClass = 'w-8 h-8 rounded-full border-2 relative';
                if (selected && matched) {
                  swatchClass += ` border-white ring-2 ring-${c}`;
                } else if (matched) {
                  swatchClass += ' border-gray-300';
                } else if (visuallyTaken) {
                  swatchClass += ' border-gray-300 cursor-not-allowed';
                } else if (selected) {
                  swatchClass += ` border-white ring-2 ring-${c}`;
                } else {
                  swatchClass += ' border-white';
                }
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    disabled={!matched && (taken || noColorsAvailable)}
                    className={swatchClass}
                    style={{ backgroundColor: c }}
                    title={matched && selected ? 'Your current selection' : taken ? 'Color already taken' : undefined}
                    aria-pressed={selected}
                  >
                    {matched && (
                      <svg
                        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6 pointer-events-none"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="white"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                        <circle cx="12" cy="7" r="4" />
                      </svg>
                    )}
                    {visuallyTaken && !matched && <div className="color-cross" />}
                  </button>
                );
              })}
            </div>
            {boardSelected && noColorsAvailable && (
              <p className="text-xs text-red-500 mt-1">
                No colors available right now.
              </p>
            )}
          </div>

          {error && <p className="text-sm text-red-500">{error}</p>}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={
                submitting ||
                !selectedBoardId ||
                (isCreatingNew && !newBoardName.trim()) ||
                (isCreatingNew && packageName.trim() !== '' && !isValidPackageName(packageName.trim())) ||
                !name ||
                !color ||
                noColorsAvailable
              }
              className="px-4 py-2 bg-blue-500 text-white rounded-md hover:bg-blue-600 disabled:bg-gray-300 disabled:cursor-not-allowed"
            >
              {submitting ? 'Joining...' : 'Join board'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default BoardUserPicker;
