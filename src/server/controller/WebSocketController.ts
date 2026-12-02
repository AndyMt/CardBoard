import { Server, Socket } from 'socket.io';
import { BoardModel } from '../model/BoardModel.js';
import type { User } from '../../types/User.js';

/**
 * WebSocketController manages real-time synchronization of board state
 * between all connected clients using Socket.IO.
 *
 * Design:
 *  - A per-board room exists (board:<boardId>); every connected user joins
 *    the room for their board on identify.
 *  - After any mutation the server broadcasts the full board to the room.
 *  - Position updates during dragging are throttled to ~200ms so clients
 *    receive smooth live previews without flooding the network.
 *  - The emitting socket is excluded from the broadcast to avoid cursor
 *    jump / duplicate application on the originating client.
 *  - Broadcasts are scoped to a single board room; clients on other boards
 *    never receive updates for this board.
 */
export const BOARD_UPDATE_EVENT = 'board:update';
export const BOARD_LIVE_UPDATE_EVENT = 'board:live-update';
export const USERS_UPDATE_EVENT = 'users:update';
export const USERS_DIRECTORY_UPDATE_EVENT = 'users:directory';
export const LIVE_DRAG_EVENT = 'live:drag';

export interface LiveUpdatePayload {
  boardId: string;
  cards: { id: string; x: number; y: number; width?: number; height?: number }[];
  groups: { id: string; x: number; y: number; width?: number; height?: number }[];
}

export interface BoardUpdatePayload {
  boardId: string;
  board: BoardModel;
}

export interface UsersUpdatePayload {
  boardId: string;
  count: number;
  onlineUserIds: string[];
}

export interface UserDirectoryUpdatePayload {
  boardId: string;
  users: User[];
}

export interface LiveDragPayload {
  cards: { id: string; x: number; y: number; width?: number; height?: number }[];
  groups: { id: string; x: number; y: number; width?: number; height?: number }[];
}

export class WebSocketController {
  private io: Server;
  private readonly boardId: string;
  private connectedSockets = new Map<string, Socket>();
  private socketBoardMap = new Map<string, string>();
  private connectedUsersMap = new Map<string, { userId: string; userName: string; boardId: string }>();
  private liveUpdateTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingLiveUpdate: LiveUpdatePayload | null = null;

  constructor(io: Server, boardId: string) {
    this.io = io;
    this.boardId = boardId;
    this.io.on('connection', (socket) => this.handleConnection(socket));
  }

  private handleConnection(socket: Socket): void {
    this.connectedSockets.set(socket.id, socket);
    socket.join(`board:${this.boardId}`);
    this.broadcastUserCount(this.boardId);

    socket.on('user:identify', (payload: { userId: string; userName: string; boardId: string }) => {
      const identifiedBoardId = payload.boardId ?? this.boardId;
      this.socketBoardMap.set(socket.id, identifiedBoardId);
      this.connectedUsersMap.set(socket.id, { userId: payload.userId, userName: payload.userName, boardId: identifiedBoardId });
      socket.join(`board:${identifiedBoardId}`);
      this.broadcastUserCount(identifiedBoardId);
    });

    // Live drag position preview from a client (throttled broadcast)
    socket.on(LIVE_DRAG_EVENT, (payload: LiveDragPayload) => {
      this.scheduleLiveUpdate(
        {
          cards: (payload.cards || []).map((card) => ({ ...card })),
          groups: (payload.groups || []).map((group) => ({ ...group })),
        },
        socket.id
      );
    });

    socket.on('disconnect', () => {
      const identifiedBoardId = this.socketBoardMap.get(socket.id) ?? this.boardId;
      this.connectedSockets.delete(socket.id);
      this.socketBoardMap.delete(socket.id);
      this.connectedUsersMap.delete(socket.id);
      this.broadcastUserCount(identifiedBoardId);
    });
  }

  /** Board id this controller was constructed with. */
  getBoardId(): string {
    return this.boardId;
  }

  /** Broadcast the full board to all clients in the board room except the sender. */
  broadcastBoardUpdate(board: BoardModel, excludeSocketId?: string, boardId?: string): void {
    const targetBoardId = boardId ?? this.boardId;
    const payload: BoardUpdatePayload = { boardId: targetBoardId, board };
    console.log(`[WS] broadcasting board:update (cards=${board.elements.filter((e: any) => e.elementType === 'card').length}, groups=${board.elements.filter((e: any) => e.elementType === 'group').length}) exclude=${excludeSocketId ?? 'none'} board=${targetBoardId}`);
    if (excludeSocketId) {
      this.io.to(`board:${targetBoardId}`).except(excludeSocketId).emit(BOARD_UPDATE_EVENT, payload);
    } else {
      this.io.to(`board:${targetBoardId}`).emit(BOARD_UPDATE_EVENT, payload);
    }
  }

  /**
   * Schedule a throttled live update (drag position preview).
   * Updates are coalesced so that at most one event is emitted per 200ms
   * window, keeping the client-side rendering smooth.
   */
  scheduleLiveUpdate(payload: LiveDragPayload, excludeSocketId?: string, boardId?: string): void {
    const targetBoardId = boardId ?? this.boardId;
    const boardPayload: LiveUpdatePayload = { boardId: targetBoardId, ...payload };
    this.pendingLiveUpdate = boardPayload;
    if (this.liveUpdateTimer) return;

    this.liveUpdateTimer = setTimeout(() => {
      const data = this.pendingLiveUpdate;
      this.liveUpdateTimer = null;
      this.pendingLiveUpdate = null;
      if (!data) return;

      if (excludeSocketId) {
        this.io.to(`board:${targetBoardId}`).except(excludeSocketId).emit(BOARD_LIVE_UPDATE_EVENT, data);
      } else {
        this.io.to(`board:${targetBoardId}`).emit(BOARD_LIVE_UPDATE_EVENT, data);
      }
    }, 200);
  }

  /** Broadcast the number of currently connected users (identified users) for a board. */
  private broadcastUserCount(boardId: string): void {
    const onlineUsers = Array.from(this.connectedUsersMap.values()).filter((entry) => entry.boardId === boardId);
    const count = onlineUsers.length;
    const onlineUserIds = onlineUsers.map((entry) => entry.userId);
    const payload: UsersUpdatePayload = { boardId, count, onlineUserIds };
    this.io.to(`board:${boardId}`).emit(USERS_UPDATE_EVENT, payload);
  }

  /** Broadcast the full user directory to all clients in a board room. */
  broadcastUsersDirectory(users: User[], boardId?: string): void {
    const targetBoardId = boardId ?? this.boardId;
    const payload: UserDirectoryUpdatePayload = { boardId: targetBoardId, users };
    this.io.to(`board:${targetBoardId}`).emit(USERS_DIRECTORY_UPDATE_EVENT, payload);
  }

  /** Number of currently connected clients (optionally per board). */
  getConnectedCount(boardId?: string): number {
    if (boardId === undefined) {
      return this.connectedSockets.size;
    }
    return Array.from(this.connectedSockets.keys()).filter((sid) => (this.socketBoardMap.get(sid) ?? this.boardId) === boardId).length;
  }

  /** Number of currently identified users (optionally per board). */
  getOnlineUserCount(boardId?: string): number {
    const targetBoardId = boardId ?? this.boardId;
    return Array.from(this.connectedUsersMap.values()).filter((entry) => entry.boardId === targetBoardId).length;
  }

  /** Ids of currently identified (online) users (optionally per board). */
  getOnlineUserIds(boardId?: string): string[] {
    const targetBoardId = boardId ?? this.boardId;
    return Array.from(this.connectedUsersMap.values()).filter((entry) => entry.boardId === targetBoardId).map((entry) => entry.userId);
  }
}
