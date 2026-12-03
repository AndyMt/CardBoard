import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server as SocketServer } from 'socket.io';
import fs from 'fs-extra';
import path from 'path';
import type { Card } from '../types/Card.js';
import type { Group } from '../types/Group.js';
import type { Element } from '../types/Element.js';
import type { User } from '../types/User.js';
import type { View } from '../types/View.js';
import type { Reference } from '../types/Reference.js';
import type { BoardModel } from './model/BoardModel.js';
import { getNewId, createDefaultBoard } from './model/BoardModel.js';
import { JSONPersistence } from './persistence/JSONPersistence.js';
import { UserPersistence } from './persistence/UserPersistence.js';
import { UserService } from './services/UserService.js';
import { WebSocketController } from './controller/WebSocketController.js';
import { CursorService } from './services/CursorService.js';
import { quantizeGeometry } from '../shared/geometry.js';
import { isValidPackageName } from '../shared/packageNameValidation.js';
import { buildBoardExportCsv, getExportFilename, type BoardExportType } from './utils/csvExport.js';
import { normalizeBoard } from './utils/boardNormalization.js';

class HttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    this.name = 'HttpError';
  }
}

const app = express();
const port = process.env.PORT || 8080;
const DEFAULT_BOARD_ID = '1000';

// Create HTTP server and Socket.IO server for real-time updates
const httpServer = createServer(app);
const io = new SocketServer(httpServer, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});
const wsController = new WebSocketController(io, DEFAULT_BOARD_ID);
const cursorService = new CursorService(io, DEFAULT_BOARD_ID);

function senderSocketId(req: express.Request): string | undefined {
  const id = req.headers['x-socket-id'];
  return typeof id === 'string' ? id : undefined;
}

function getBoardId(req: express.Request): string {
  const bid = req.query.boardId;
  return typeof bid === 'string' ? bid : DEFAULT_BOARD_ID;
}

async function getUserService(boardId: string): Promise<UserService> {
  return new UserService({
    persistence: new UserPersistence(boardId),
    boardId,
  });
}

async function getBoardView(boardId: string): Promise<BoardModel> {
  const persistence = new JSONPersistence(boardId);
  const board = await persistence.readBoard();
  const userService = await getUserService(boardId);
  return normalizeBoard(userService, board);
}

async function localMutation(
  mutate: (board: BoardModel) => BoardModel | void,
  excludeSocketId?: string,
  boardId?: string,
): Promise<BoardModel> {
  const targetBoardId = boardId ?? DEFAULT_BOARD_ID;
  const persistence = new JSONPersistence(targetBoardId);
  const userService = new UserService({
    persistence: new UserPersistence(targetBoardId),
    boardId: targetBoardId,
    onUsersChanged: async () => {
      try {
        const users = await userService.listUsers();
        wsController.broadcastUsersDirectory(users, targetBoardId);
      } catch (err) {
        console.error('Failed to handle user directory change:', err);
      }
    },
  });
  const saved = await persistence.mutateBoard(async (board) => {
    const draft = {
      elements: [...board.elements],
      views: [...board.views],
      references: [...board.references],
      lastUpdated: board.lastUpdated,
      title: board.title,
      creatorId: board.creatorId,
    };
    const result = mutate(draft);
    const next = result || draft;
    return normalizeBoard(userService, next);
  });
  wsController.broadcastBoardUpdate(saved, excludeSocketId, targetBoardId);
  return saved;
}

// Middleware
app.use(cors());
app.use(express.json());

// API Routes
app.get('/api/board/export', async (req, res) => {
  try {
    const type = req.query.type;
    if (type !== 'cards' && type !== 'groups' && type !== 'mapping') {
      return res.status(400).json({ error: 'Invalid export type. Expected cards, groups, or mapping.' });
    }
    const boardId = getBoardId(req);
    const board = await getBoardView(boardId);
    const csv = buildBoardExportCsv(type as BoardExportType, {
      elements: board.elements,
      references: board.references,
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${getExportFilename(type)}"`);
    res.send(csv);
  } catch (error) {
    console.error('Failed to export board:', error);
    res.status(500).json({ error: 'Failed to export board' });
  }
});

app.get('/api/board', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const board = await getBoardView(boardId);
    res.json(board);
  } catch (error) {
    console.error('Failed to load board:', error);
    res.status(500).json({ error: 'Failed to load board' });
  }
});

// Generate a globally unique id under the board file lock.
// The client obtains the id here and passes it to the creation route;
// the server never overrides client-provided ids.
app.get('/api/board/new-id', async (req, res) => {
  try {
    const prefix = req.query.prefix;
    if (typeof prefix !== 'string' || !prefix) {
      return res.status(400).json({ error: 'prefix is required' });
    }
    const boardId = getBoardId(req);
    const persistence = new JSONPersistence(boardId);
    let newId: string | undefined;
    await persistence.mutateBoard((b) => {
      newId = getNewId(b, prefix);
      return b;
    });
    if (!newId) {
      return res.status(500).json({ error: 'Failed to generate id' });
    }
    res.json({ id: newId });
  } catch (error) {
    console.error('Failed to get new id:', error);
    res.status(500).json({ error: 'Failed to get new id' });
  }
});

// Views
app.get('/api/board/views', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const persistence = new JSONPersistence(boardId);
    const board = await persistence.readBoard();
    res.json(board.views);
  } catch (error) {
    console.error('Failed to load views:', error);
    res.status(500).json({ error: 'Failed to load views' });
  }
});

app.post('/api/board/view', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const view: View = req.body;
    const board = await localMutation((b) => {
      b.views.push(view);
    }, senderSocketId(req), boardId);
    res.json({ success: true, board });
  } catch (error) {
    console.error('Failed to add view:', error);
    res.status(500).json({ error: 'Failed to add view' });
  }
});

app.post('/api/board', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const incoming = req.body as BoardModel;
    const board = await localMutation(() => ({
      elements: Array.isArray(incoming?.elements) ? incoming.elements : [],
      views: Array.isArray(incoming?.views) ? incoming.views : [],
      references: Array.isArray(incoming?.references) ? incoming.references : [],
      lastUpdated: incoming?.lastUpdated || new Date().toISOString(),
      title: incoming?.title || '',
      creatorId: incoming?.creatorId || undefined,
    }), senderSocketId(req), boardId);
    res.json({ success: true, board });
  } catch (error) {
    console.error('Failed to save board:', error);
    res.status(500).json({ error: 'Failed to save board' });
  }
});

app.post('/api/board/card', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const card: Card = req.body;
    const board = await localMutation((b) => {
      b.elements.push(card);
    }, senderSocketId(req), boardId);
    res.json(board);
  } catch (error) {
    console.error('Failed to add card:', error);
    res.status(500).json({ error: 'Failed to add card' });
  }
});

app.post('/api/board/group', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const group: Group = req.body;
    const board = await localMutation((b) => {
      b.elements.push(group);
    }, senderSocketId(req), boardId);
    res.json(board);
  } catch (error) {
    console.error('Failed to add group:', error);
    res.status(500).json({ error: 'Failed to add group' });
  }
});

// References (view-specific placement: position, size, group membership)
app.post('/api/board/reference', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const reference: Reference = req.body;
    const board = await localMutation((b) => {
      const existing = b.references.find(
        (r) => r.elementId === reference.elementId && r.viewId === reference.viewId,
      );
      if (existing) {
        Object.assign(existing, { ...reference, id: existing.id });
      } else {
        b.references.push(reference);
      }
    }, senderSocketId(req), boardId);
    res.json(board);
  } catch (error) {
    console.error('Failed to add reference:', error);
    res.status(500).json({ error: 'Failed to add reference' });
  }
});

app.put('/api/board/reference/:id', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const referenceId = req.params.id;
    const updates: Partial<Reference> = req.body || {};
    let found = false;
    const board = await localMutation((b) => {
      const idx = b.references.findIndex((r) => r.id === referenceId);
      if (idx === -1) return;
      found = true;
      b.references[idx] = { ...b.references[idx], ...updates };
    }, senderSocketId(req), boardId);
    if (!found) return res.status(404).json({ error: 'Reference not found' });
    res.json(board);
  } catch (error) {
    console.error('Failed to update reference:', error);
    res.status(500).json({ error: 'Failed to update reference' });
  }
});

app.delete('/api/board/reference/:id', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const referenceId = req.params.id;
    let found = false;
    const board = await localMutation((b) => {
      const idx = b.references.findIndex((r) => r.id === referenceId);
      if (idx === -1) return;
      found = true;
      b.references.splice(idx, 1);
    }, senderSocketId(req), boardId);
    if (!found) return res.status(404).json({ error: 'Reference not found' });
    res.json(board);
  } catch (error) {
    console.error('Failed to delete reference:', error);
    res.status(500).json({ error: 'Failed to delete reference' });
  }
});

function applyCardUpdate(board: BoardModel, cardId: string, updates: Partial<Card>): boolean {
  const idx = board.elements.findIndex((card) => card.id === cardId && card.elementType === 'card');
  if (idx === -1) return false;
  const next: Card = { ...(board.elements[idx] as Card) };
  if (updates.text !== undefined) next.text = updates.text;
  if (updates.createdBy !== undefined) next.createdBy = updates.createdBy;
  if (updates.createdColor !== undefined) next.createdColor = updates.createdColor;
  board.elements[idx] = next;
  return true;
}

function applyGroupUpdate(board: BoardModel, groupId: string, updates: Partial<Group>): boolean {
  const idx = board.elements.findIndex((group) => group.id === groupId && group.elementType === 'group');
  if (idx === -1) return false;
  board.elements[idx] = { ...board.elements[idx], ...updates };
  return true;
}

app.put('/api/board/card/:id', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const cardId = req.params.id;
    const updates: Partial<Card> = req.body || {};
    let found = false;
    const board = await localMutation((b) => {
      found = applyCardUpdate(b, cardId, updates);
    }, senderSocketId(req), boardId);
    if (!found) return res.status(404).json({ error: 'Card not found' });
    res.json(board);
  } catch (error) {
    console.error('Failed to update card:', error);
    res.status(500).json({ error: 'Failed to update card' });
  }
});

app.put('/api/board/card/:id/connections', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const cardId = req.params.id;
    const { targetCardId, connectionId }: { targetCardId?: string; connectionId?: string } = req.body || {};
    if (!targetCardId) {
      return res.status(400).json({ error: 'targetCardId is required' });
    }
    if (!connectionId) {
      return res.status(400).json({ error: 'connectionId is required' });
    }
    if (cardId === targetCardId) {
      return res.status(400).json({ error: 'Cannot connect a card to itself' });
    }
    const board = await localMutation((b) => {
      const sourceCard = b.elements.find((card) => card.id === cardId && card.elementType === 'card') as Card;
      const targetCard = b.elements.find((card) => card.id === targetCardId && card.elementType === 'card') as Card;
      if (!sourceCard || !targetCard) return;
      if (!sourceCard.connections) sourceCard.connections = [];
      sourceCard.connections.push({ id: connectionId, targetCardId });
    }, senderSocketId(req), boardId);
    res.json({ ...board, connectionId });
  } catch (error) {
    console.error('Failed to add connection:', error);
    res.status(500).json({ error: 'Failed to add connection' });
  }
});

app.delete('/api/board/card/:id/connections/:connectionId', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const cardId = req.params.id;
    const connectionId = req.params.connectionId;
    const board = await localMutation((b) => {
      const sourceCard = b.elements.find((card) => card.id === cardId && card.elementType === 'card') as Card;
      if (!sourceCard || !sourceCard.connections) return;
      sourceCard.connections = sourceCard.connections.filter((c) => c.id !== connectionId);
    }, senderSocketId(req), boardId);
    res.json(board);
  } catch (error) {
    console.error('Failed to remove connection:', error);
    res.status(500).json({ error: 'Failed to remove connection' });
  }
});

app.put('/api/board/card/:id/connections/:connectionId/name', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const cardId = req.params.id;
    const connectionId = req.params.connectionId;
    const { name }: { name?: string } = req.body || {};
    const board = await localMutation((b) => {
      const sourceCard = b.elements.find((card) => card.id === cardId && card.elementType === 'card') as Card;
      if (!sourceCard || !sourceCard.connections) return;
      const conn = sourceCard.connections.find((c: { id: string }) => c.id === connectionId);
      if (!conn) return;
      conn.name = name ?? '';
    }, senderSocketId(req), boardId);
    res.json(board);
  } catch (error) {
    console.error('Failed to update connection name:', error);
    res.status(500).json({ error: 'Failed to update connection name' });
  }
});

app.put('/api/board/group/:id', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const groupId = req.params.id;
    const updates: Partial<Group> = req.body || {};
    let found = false;
    const board = await localMutation((b) => {
      found = applyGroupUpdate(b, groupId, updates);
    }, senderSocketId(req), boardId);
    if (!found) return res.status(404).json({ error: 'Group not found' });
    res.json(board);
  } catch (error) {
    console.error('Failed to update group:', error);
    res.status(500).json({ error: 'Failed to update group' });
  }
});

app.put('/api/board/batch', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const referenceUpdates = Array.isArray(req.body?.references)
      ? req.body.references as Array<{ id: string } & Partial<Reference>>
      : [];
    const board = await localMutation((b) => {
      for (const item of referenceUpdates) {
        if (!item?.id) continue;
        const { id, ...updates } = item;
        const idx = b.references.findIndex((r) => r.id === id);
        if (idx === -1) continue;
        b.references[idx] = { ...b.references[idx], ...updates };
      }
    }, senderSocketId(req), boardId);
    res.json(board);
  } catch (error) {
    console.error('Failed to batch update board:', error);
    res.status(500).json({ error: 'Failed to batch update board' });
  }
});

app.delete('/api/board/card/:id', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const cardId = req.params.id;
    let found = false;
    const board = await localMutation((b) => {
      const idx = b.elements.findIndex((card) => card.id === cardId && card.elementType === 'card');
      if (idx === -1) return;
      found = true;
      b.elements.splice(idx, 1);
      // Remove all view references to this card
      b.references = b.references.filter(
        (r) => r.elementId !== cardId,
      );
      // Drop connections on other cards that target this card
      for (const card of b.elements.filter((e) => e.elementType === 'card') as Card[]) {
        if (card.connections) {
          card.connections = card.connections.filter((c) => c.targetCardId !== cardId);
        }
      }
    }, senderSocketId(req), boardId);
    if (!found) return res.status(404).json({ error: 'Card not found' });
    res.json(board);
  } catch (error) {
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
    console.error('Failed to delete card:', error);
    res.status(500).json({ error: 'Failed to delete card' });
  }
});

app.delete('/api/board/group/:id', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const groupId = req.params.id;
    let found = false;
    const board = await localMutation((b) => {
      const idx = b.elements.findIndex((group) => group.id === groupId && group.elementType === 'group');
      if (idx === -1) return;
      found = true;
      b.elements.splice(idx, 1);
      // Remove all view references to this group
      b.references = b.references.filter(
        (r) => r.elementId !== groupId,
      );
      // Clear groupId on references that belonged to this group
      b.references = b.references.map((r) => (r.groupId === groupId ? { ...r, groupId: undefined } : r));
    }, senderSocketId(req), boardId);
    if (!found) return res.status(404).json({ error: 'Group not found' });
    res.json(board);
  } catch (error) {
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
    console.error('Failed to delete group:', error);
    res.status(500).json({ error: 'Failed to delete group' });
  }
});

// Boards routes
app.get('/api/boards', async (req, res) => {
  try {
    const dataDir = path.resolve(process.cwd(), 'data');
    const files = await fs.readdir(dataDir);
    const boardFiles = files.filter((f) => f.endsWith('_board.json'));
    const boards = [];
    for (const file of boardFiles) {
      const boardId = file.replace('_board.json', '');
      try {
        const board = await new JSONPersistence(boardId).readBoard();
        boards.push({
          id: boardId,
          title: board.title,
          creatorId: board.creatorId,
        });
      } catch (err) {
        console.error(`Failed to read board ${boardId}:`, err);
      }
    }
    boards.sort((a, b) => (b.id || '').localeCompare(a.id || ''));
    res.json({ boards });
  } catch (error) {
    console.error('Failed to list boards:', error);
    res.status(500).json({ error: 'Failed to list boards' });
  }
});

app.post('/api/boards', async (req, res) => {
  try {
    const { title, creatorId, creatorName, packageName } = req.body || {};
    if (!title || typeof title !== 'string' || title.trim() === '') {
      return res.status(400).json({ error: 'Board title is required' });
    }
    if (packageName !== undefined && packageName !== null && packageName !== '') {
      if (typeof packageName !== 'string' || !isValidPackageName(packageName)) {
        return res.status(400).json({ error: 'packageName must be a valid JavaScript identifier' });
      }
    }
    const boardId = Date.now().toString();
    const persistence = new JSONPersistence(boardId);
    const userService = new UserService({
      persistence: new UserPersistence(boardId),
      boardId,
    });
    const defaultBoard = createDefaultBoard(title.trim(), creatorId || undefined, packageName ?? undefined);
    defaultBoard.lastUpdated = new Date().toISOString();
    defaultBoard.version = Date.now().toString();
    await persistence.mutateBoard(() => defaultBoard);
    // Ensure users file exists for the new board
    await new UserPersistence(boardId).saveUsers({ users: [] });
    if (creatorId && typeof creatorId === 'string') {
      const existing = await userService.findUserById(creatorId);
      if (!existing) {
        await userService.createUser(creatorName || `User ${creatorId}`, '#005599');
      }
    }
    res.status(201).json({ id: boardId, title: title.trim(), packageName: defaultBoard.packageName });
  } catch (error) {
    console.error('Failed to create board:', error);
    res.status(500).json({ error: 'Failed to create board' });
  }
});

app.put('/api/boards/:boardId', async (req, res) => {
  try {
    const boardId = req.params.boardId;
    const { title, packageName } = req.body || {};
    if (packageName !== undefined && packageName !== null && packageName !== '') {
      if (typeof packageName !== 'string' || !isValidPackageName(packageName)) {
        return res.status(400).json({ error: 'packageName must be a valid JavaScript identifier' });
      }
    }
    const persistence = new JSONPersistence(boardId);
    const board = await persistence.readBoard();
    if (title !== undefined && title !== null) {
      board.title = title.trim();
    }
    if (packageName !== undefined && packageName !== null && packageName !== '') {
      if (typeof packageName !== 'string' || !isValidPackageName(packageName)) {
        return res.status(400).json({ error: 'packageName must be a valid JavaScript identifier' });
      }
      board.packageName = packageName;
    } else if (packageName !== undefined && packageName !== null) {
      board.packageName = undefined;
    }
    const saved = await persistence.mutateBoard(() => board);
    wsController.broadcastBoardUpdate(saved, undefined, boardId);
    res.json({ id: boardId, title: saved.title, packageName: saved.packageName });
  } catch (error) {
    console.error('Failed to update board metadata:', error);
    res.status(500).json({ error: 'Failed to update board metadata' });
  }
});

// User routes
app.get('/api/users', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const userService = new UserService({
      persistence: new UserPersistence(boardId),
      boardId,
    });
    const users = await userService.listUsers();
    res.json({ users });
  } catch (error) {
    console.error('Failed to get users:', error);
    res.status(500).json({ error: 'Failed to get users' });
  }
});

app.get('/api/users/:name', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const userService = new UserService({
      persistence: new UserPersistence(boardId),
      boardId,
    });
    const name = req.params.name;
    const user = await userService.findUserByName(name);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json(user);
  } catch (error) {
    console.error('Failed to get user:', error);
    res.status(500).json({ error: 'Failed to get user' });
  }
});

app.post('/api/users', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const userService = new UserService({
      persistence: new UserPersistence(boardId),
      boardId,
    });
    const { name, color } = req.body;

    if (!name || typeof name !== 'string' || name.trim() === '') {
      return res.status(400).json({ error: 'Name is required' });
    }

    const existing = await userService.findUserByName(name.trim());
    if (existing) {
      return res.json({ user: existing, created: false });
    }

    const allUsers = await userService.listUsers();
    const colorTaken = allUsers.some((u) => u.color === color);
    if (colorTaken) {
      return res.status(409).json({ error: 'Color already taken' });
    }

    const result = await userService.createUser(name.trim(), color);
    res.status(201).json({ user: result.user, created: result.created });
  } catch (error) {
    console.error('Failed to create user:', error);
    res.status(500).json({ error: 'Failed to create user' });
  }
});

app.put('/api/users/:id', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const userService = new UserService({
      persistence: new UserPersistence(boardId),
      boardId,
    });
    const id = req.params.id;
    const updates: Partial<User> = req.body;
    const user = await userService.updateUser(id, updates);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json(user);
  } catch (error) {
    console.error('Failed to update user:', error);
    res.status(500).json({ error: 'Failed to update user' });
  }
});

app.delete('/api/users/:id', async (req, res) => {
  try {
    const boardId = getBoardId(req);
    const userService = new UserService({
      persistence: new UserPersistence(boardId),
      boardId,
    });
    const id = req.params.id;
    const removed = await userService.removeUser(id);
    if (!removed) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json({ success: true });
  } catch (error) {
    console.error('Failed to remove user:', error);
    res.status(500).json({ error: 'Failed to remove user' });
  }
});

// Serve frontend in production (single-image Docker setup)
if (process.env.NODE_ENV === 'production') {
  const buildDir = path.join(process.cwd(), 'build');
  app.use(express.static(buildDir));
  app.get(/.*/, (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(buildDir, 'index.html'));
  });
}

// Error handling middleware
app.use((err: Error, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Something went wrong!' });
});

// Start server (HTTP server is shared with Socket.IO for real-time updates)
httpServer.listen(port, () => {
  console.log(`Server running on http://localhost:${port}`);
});

export default app;
export { wsController };
