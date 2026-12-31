/** Shape of a board id, as it appears in board URLs. */
export const BOARD_ID_PATTERN = "[\\w-]{1,100}";

const BOARD_ID = new RegExp(`^${BOARD_ID_PATTERN}$`);

export const isBoardId = (value: string): boolean => BOARD_ID.test(value);
