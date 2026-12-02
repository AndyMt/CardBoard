import { Server, Socket } from 'socket.io';
import { BoardModel } from '../model/BoardModel.js';
import type { User } from '../../types/User.js';

/**
 * WebSocketController manages real-time synchronization of board state
 * between all connected clients using Socket.IO.
 *
 * Design:
 *  - A single "board" room exists; every connected user joins it.
 *  - After any mutation the server broadcasts the full board to the room.
 *  - Position updates during dragging are throttled to ~200ms so clients
 *    receive smooth live previews without flooding the network.
 *  - The emitting socket is excluded from the broadcast to avoid cursor
 *    jump / duplicate application on the originating client.
 */
export const BOARD_UPDATE_EVENT = 'board:update';
export const BOARD_LIVE_UPDATE_EVENT = 'board:live-update';
export const USERS_UPDATE_EVENT = 'users:update';
export const USERS_DIRECTORY_UPDATE_EVENT = 'users:directory';
export const LIVE_DRAG_EVENT = 'live:drag';

export interface LiveUpdatePayload {
  cards: { id: string; x: number; y: number; width?: number; height?: number }[];
  groups: { id: string; x: number; y: number; width?: number; height?: number }[];
}

export interface BoardUpdatePayload {
  board: BoardModel;
}

export interface UsersUpdatePayload {
  count: number;
  onlineUserIds: string[];
}

export interface UserDirectoryUpdatePayload {
  users: User[];
}

export interface LiveDragPayload {
  cards: { id: string; x: number; y: number; width?: number; height?: number }[];
  groups: { id: string; x: number; y: number; width?: number; height?: number }[];
}

export class WebSocketController {
  private io: Server;
  private readonly boardRoom: string;
  private connectedSockets = new Map<string, Socket>();
  private connectedUsersMap = new Map<string, { userId: string; userName: string }>();
  private liveUpdateTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingLiveUpdate: LiveUpdatePayload | null = null;

  constructor(io: Server, boardId: string = '1000') {
    this.io = io;
    this.boardRoom = `board:${boardId}`;
    this.io.on('connection', (socket) => this.handleConnection(socket));
  }

  private handleConnection(socket: Socket): void {
    this.connectedSockets.set(socket.id, socket);
    socket.join(this.boardRoom);
    this.broadcastUserCount();

    socket.on('user:identify', (payload: { userId: string; userName: string }) => {
      this.connectedUsersMap.set(socket.id, { userId: payload.userId, userName: payload.userName });
      this.broadcastUserCount();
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
      this.connectedSockets.delete(socket.id);
      this.connectedUsersMap.delete(socket.id);
      this.broadcastUserCount();
    });
  }

  /** Broadcast the full board to all clients except the sender. */
  broadcastBoardUpdate(board: BoardModel, excludeSocketId?: string): void {
    const payload: BoardUpdatePayload = { board };
    console.log(`[WS] broadcasting board:update (cards=${board.elements.filter((e: any) => e.elementType === 'card').length}, groups=${board.elements.filter((e: any) => e.elementType === 'group').length}) exclude=${excludeSocketId ?? 'none'}`);
    if (excludeSocketId) {
      this.io.to(this.boardRoom).except(excludeSocketId).emit(BOARD_UPDATE_EVENT, payload);
    } else {
      this.io.to(this.boardRoom).emit(BOARD_UPDATE_EVENT, payload);
    }
  }

  /**
   * Schedule a throttled live update (drag position preview).
   * Updates are coalesced so that at most one event is emitted per 200ms
   * window, keeping the client-side rendering smooth.
   */
  scheduleLiveUpdate(payload: LiveUpdatePayload, excludeSocketId?: string): void {
    this.pendingLiveUpdate = payload;
    if (this.liveUpdateTimer) return;

    this.liveUpdateTimer = setTimeout(() => {
      const data = this.pendingLiveUpdate;
      this.liveUpdateTimer = null;
      this.pendingLiveUpdate = null;
      if (!data) return;

      if (excludeSocketId) {
        this.io.to(this.boardRoom).except(excludeSocketId).emit(BOARD_LIVE_UPDATE_EVENT, data);
      } else {
        this.io.to(this.boardRoom).emit(BOARD_LIVE_UPDATE_EVENT, data);
      }
    }, 200);
  }

  /** Broadcast the number of currently connected users (identified users). */
  private broadcastUserCount(): void {
    const count = this.connectedUsersMap.size;
    const onlineUserIds = Array.from(this.connectedUsersMap.values()).map((entry) => entry.userId);
    const payload: UsersUpdatePayload = { count, onlineUserIds };
    this.io.to(this.boardRoom).emit(USERS_UPDATE_EVENT, payload);
  }

  /** Broadcast the full user directory to all clients. */
  broadcastUsersDirectory(users: User[]): void {
    const payload: UserDirectoryUpdatePayload = { users };
    this.io.to(this.boardRoom).emit(USERS_DIRECTORY_UPDATE_EVENT, payload);
  }

  /** Number of currently connected clients. */
  getConnectedCount(): number {
    return this.connectedSockets.size;
  }

  /** Number of currently identified users. */
  getOnlineUserCount(): number {
    return this.connectedUsersMap.size;
  }

  /** Ids of currently identified (online) users. */
  getOnlineUserIds(): string[] {
    return Array.from(this.connectedUsersMap.values()).map((entry) => entry.userId);
  }
}