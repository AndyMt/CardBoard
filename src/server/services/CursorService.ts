import { Server, Socket } from 'socket.io';
import type { CursorPosition } from '../../types/Cursor.js';

export const CURSOR_MOVE_EVENT = 'cursor:move';
export const CURSOR_UPDATE_EVENT = 'cursor:update';

export interface CursorEntry {
  socketId: string;
  userId: string;
  userName: string;
  color: string;
  x: number;
  y: number;
  boardId: string;
}

export interface CursorServiceOptions {
  /** Broadcast interval in milliseconds. Defaults to 100ms. */
  intervalMs?: number;
}

export interface CursorUpdatePayload {
  boardId: string;
  cursors: CursorPosition[];
}

export class CursorService {
  private io: Server;
  private readonly boardId: string;
  private intervalMs: number;
  private cursors = new Map<string, CursorEntry>();
  private broadcastTimer: ReturnType<typeof setInterval> | null = null;

  constructor(io: Server, boardId: string, options: CursorServiceOptions = {}) {
    this.io = io;
    this.boardId = boardId;
    this.intervalMs = options.intervalMs ?? 100;
    this.io.on('connection', (socket) => this.handleConnection(socket));
    this.startBroadcastTimer();
  }

  private handleConnection(socket: Socket): void {
    socket.on(CURSOR_MOVE_EVENT, (payload: CursorPosition & { boardId?: string }) => {
      const entryBoardId = payload.boardId ?? this.boardId;
      this.cursors.set(socket.id, {
        socketId: socket.id,
        userId: payload.userId,
        userName: payload.userName,
        color: payload.color,
        x: payload.x,
        y: payload.y,
        boardId: entryBoardId,
      });
    });

    socket.on('disconnect', () => {
      this.cursors.delete(socket.id);
    });
  }

  private startBroadcastTimer(): void {
    this.broadcastTimer = setInterval(() => {
      const byBoard = new Map<string, CursorPosition[]>();
      for (const entry of this.cursors.values()) {
        const list = byBoard.get(entry.boardId) ?? [];
        list.push({ userId: entry.userId, userName: entry.userName, color: entry.color, x: entry.x, y: entry.y, boardId: entry.boardId });
        byBoard.set(entry.boardId, list);
      }
      for (const [boardId, cursors] of byBoard.entries()) {
        this.io.to(`board:${boardId}`).emit(CURSOR_UPDATE_EVENT, { boardId, cursors });
      }
    }, this.intervalMs);
  }

  /** Number of cursors currently tracked (optionally per board). */
  getCursorCount(boardId?: string): number {
    if (boardId === undefined) {
      return this.cursors.size;
    }
    return Array.from(this.cursors.values()).filter((entry) => entry.boardId === boardId).length;
  }

  /** Stop the broadcast timer (cleanup). */
  stop(): void {
    if (this.broadcastTimer) {
      clearInterval(this.broadcastTimer);
      this.broadcastTimer = null;
    }
  }
}

export default CursorService;
