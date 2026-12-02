import { quantizeNonNegative, quantizeScalar } from '../../shared/geometry.js';

/**
 * ElementResizeController is a stateless controller that computes the size of an
 * element being resized from its bottom-right handle. All resize sizing logic
 * lives here so BoardView stays thin.
 *
 * - computeDragSize: precise (no quantization), clamped to minWidth/minHeight.
 * - computeDropSize: quantized to the board grid (15px), clamped to minWidth/minHeight.
 */
export class ElementResizeController {
  computeDragSize(
    startWidth: number,
    startHeight: number,
    dx: number,
    dy: number,
    minWidth: number,
    minHeight: number,
  ): { width: number; height: number } {
    return {
      width: Math.max(minWidth, startWidth + dx),
      height: Math.max(minHeight, startHeight + dy),
    };
  }

  computeDropSize(
    startWidth: number,
    startHeight: number,
    dx: number,
    dy: number,
    minWidth: number,
    minHeight: number,
  ): { width: number; height: number } {
    return {
      width: Math.max(minWidth, quantizeNonNegative(startWidth + dx)),
      height: Math.max(minHeight, quantizeNonNegative(startHeight + dy)),
    };
  }
}
