// Shared element size constants used across client and server.
// All card references in testdata/board.json have height 45, so CARD_MIN_HEIGHT
// is unified at 45 on both client (resize floor) and server (text-height calc).

export const CARD_DEFAULT_WIDTH = 200;
export const CARD_DEFAULT_HEIGHT = 45;
export const CARD_MIN_WIDTH = 90;
export const CARD_MIN_HEIGHT = 45;

export const GROUP_DEFAULT_WIDTH = 440;
export const GROUP_DEFAULT_HEIGHT = 300;
export const GROUP_MIN_WIDTH = 220;
export const GROUP_MIN_HEIGHT = 220;
