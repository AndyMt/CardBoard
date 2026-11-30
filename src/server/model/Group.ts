import { Group } from '../../types/Group.js';
import {
  GROUP_DEFAULT_WIDTH,
  GROUP_DEFAULT_HEIGHT,
  GROUP_MIN_WIDTH,
  GROUP_MIN_HEIGHT,
} from '../../shared/element-sizes.js';

export class GroupModel {
  static createDefault(_x: number, _y: number, createdBy?: string, createdColor?: string): Group {
    return {
      id: `group-${Date.now()}`,
      elementType: 'group',
      label: '',
      createdBy,
      createdColor,
    };
  }

  static createFromData(data: Partial<Group>): Group {
    return {
      id: data.id || `group-${Date.now()}`,
      elementType: 'group',
      label: data.label || '',
      createdBy: data.createdBy,
      createdColor: data.createdColor,
    };
  }

  static getMinSize(): { width: number; height: number } {
    return { width: GROUP_MIN_WIDTH, height: GROUP_MIN_HEIGHT };
  }
}
