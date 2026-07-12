export const ERROR_MESSAGES = Object.freeze({
    COMMAND_ALREADY_REGISTERED: (key: string | number | symbol) =>
        `command ${String(key)} is already registered`,
    COMMAND_NOT_REGISTERED: (key: string | number | symbol) =>
        `command ${String(key)} is not registered`,
    EXECUTION_NESTING: 'Execution does not allow nesting',
    CLEAN_DURING_BATCH: 'Cannot clean during batch',
    UNDO_DURING_BATCH: 'Cannot undo during batch',
    REDO_DURING_BATCH: 'Cannot redo during batch',
    STOP_BATCH_KEY_MISMATCH: 'stopBatch key is not match',
} as const);
