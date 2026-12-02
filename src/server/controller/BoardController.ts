import { JSONPersistence } from '../persistence/JSONPersistence.js';
import { BoardModelManager, BoardModel, createDefaultBoard } from '../model/BoardModel.js';
import type { Card } from '../../types/Card.js';
import type { Group } from '../../types/Group.js';
import { quantizeScalar } from '../../shared/geometry.js';
import { UserPersistence } from '../persistence/UserPersistence.js';
import { normalizeBoardModel } from '../../shared/userColorNormalization.js';

export class BoardController {
  private persistence: JSONPersistence;
  private userPersistence: UserPersistence;
  private boardManager: BoardModelManager;

  constructor(boardId: string = '1000') {
    this.persistence = new JSONPersistence(boardId);
    this.userPersistence = new UserPersistence(boardId);
    // Initialize with default board (will be loaded in initializeBoard)
    this.boardManager = new BoardModelManager();
    this.initializeBoard();
  }

  private async initializeBoard(): Promise<void> {
    try {
      const boardData = await this.persistence.loadBoard();
      const users = await this.userPersistence.loadUsers();
      const normalized = normalizeBoardModel(boardData, users.users || []);
      this.boardManager = new BoardModelManager(normalized.board);
      if (normalized.changed) {
        await this.persistence.saveBoard(normalized.board);
      }
    } catch (error) {
      console.error('Failed to load board:', error);
      // Keep using the default board if loading fails
    }
  }

  async getBoard(): Promise<BoardModel> {
    const users = await this.userPersistence.loadUsers();
    const normalized = normalizeBoardModel(this.boardManager.getBoard(), users.users || []);
    if (normalized.changed) {
      this.boardManager = new BoardModelManager(normalized.board);
      await this.saveBoard();
    }
    return this.boardManager.getBoard();
  }

  async addCard(card: Card): Promise<BoardModel> {
    this.boardManager.addCard(card);
    await this.saveBoard();
    return this.getBoard();
  }

  async addGroup(group: Group): Promise<BoardModel> {
    this.boardManager.addGroup(group);
    await this.saveBoard();
    return this.getBoard();
  }

  async updateCard(cardId: string, updates: Partial<Card>): Promise<BoardModel> {
    this.boardManager.updateCard(cardId, updates);
    await this.saveBoard();
    return this.getBoard();
  }

  async updateGroup(groupId: string, updates: Partial<Group>): Promise<BoardModel> {
    this.boardManager.updateGroup(groupId, updates);
    await this.saveBoard();
    return this.getBoard();
  }

  private async saveBoard(): Promise<void> {
    try {
      const users = await this.userPersistence.loadUsers();
      const normalized = normalizeBoardModel(this.boardManager.getBoard(), users.users || []);
      if (normalized.changed) {
        this.boardManager = new BoardModelManager(normalized.board);
      }
      await this.persistence.saveBoard(this.boardManager.getBoard());
      await this.persistence.createBackup();
    } catch (error) {
      console.error('Failed to save board:', error);
    }
  }
}