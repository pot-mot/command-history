import mitt, {type Emitter} from 'mitt';
import {ERROR_MESSAGES} from './errors';

export type CommandDefinition<ApplyOptions, RevertOptions = ApplyOptions> = {
    applyAction: (options: ApplyOptions) => RevertOptions;
    revertAction: (options: RevertOptions) => ApplyOptions | undefined | void;
};

export type CustomCommandMap = Record<string, CommandDefinition<any>>;

export type HistoryCommand<
    CommandMap extends CustomCommandMap,
    Key extends keyof CommandMap,
    ApplyOptions = Parameters<CommandMap[Key]['applyAction']>[0],
    RevertOptions = Parameters<CommandMap[Key]['revertAction']>[0],
> = {
    key: Key;
} & CommandDefinition<ApplyOptions, RevertOptions>;

export type HistoryCommandMap<CommandMap extends CustomCommandMap> = {
    get: <Key extends keyof CommandMap>(key: Key) => HistoryCommand<CommandMap, Key> | undefined;
    set: <Key extends keyof CommandMap>(key: Key, value: HistoryCommand<CommandMap, Key>) => void;
    delete: <Key extends keyof CommandMap>(key: Key) => void;
    has: <Key extends keyof CommandMap>(key: Key) => boolean;
    clear: () => void;
    size: number;
};

export type HistoryCommandOption<
    CommandMap extends CustomCommandMap,
    Key extends keyof CommandMap,
> = Omit<HistoryCommand<CommandMap, Key>, 'key'>;

export type SingleCommandData<
    CommandMap extends CustomCommandMap,
    Key extends keyof CommandMap = keyof CommandMap,
> = {
    command: HistoryCommand<CommandMap, Key>;
    options: Parameters<CommandMap[Key]['applyAction']>[0];
    revertOptions: Parameters<CommandMap[Key]['revertAction']>[0];
};

export type BatchCommandData<CommandMap extends CustomCommandMap> = CommandData<CommandMap>[];

export type CommandData<CommandMap extends CustomCommandMap> =
    | SingleCommandData<CommandMap>
    | BatchCommandData<CommandMap>;

export type BatchWithKey<CommandMap extends CustomCommandMap> = {
    key: symbol;
    batch: BatchCommandData<CommandMap>;
};

const applyType = 'apply';
const revertType = 'revert';
const pushType = 'push';
type CommandChangeInputType = typeof applyType | typeof revertType | typeof pushType;

export type CommandChangeInput<CommandMap extends CustomCommandMap> = {
    type: CommandChangeInputType;
} & {
    [K in keyof CommandMap]: {key: K} & SingleCommandData<CommandMap, K>;
}[keyof CommandMap];

export type CommandHistoryEvents<CommandMap extends CustomCommandMap> = {
    beforeChange: {key: keyof CommandMap; type: CommandChangeInputType};
    change: CommandChangeInput<CommandMap>;

    beforeUndo: undefined;
    undo: CommandData<CommandMap>;

    beforeRedo: undefined;
    redo: CommandData<CommandMap>;

    beforeClean: undefined;
    clean: undefined;

    registerCommand: {key: keyof CommandMap};
    unregisterCommand: {key: keyof CommandMap};

    batchStart: undefined;
    batchStop: undefined;
};

export type CommandHistory<CommandMap extends CustomCommandMap> = {
    readonly eventBus: Emitter<CommandHistoryEvents<CommandMap>>;

    readonly canUndo: () => boolean;
    readonly undo: () => void;

    readonly canRedo: () => boolean;
    readonly redo: () => void;

    readonly clean: () => void;

    // 命令注册方法
    readonly registerCommand: <Key extends keyof CommandMap>(
        key: Key,
        options: HistoryCommandOption<CommandMap, Key>,
    ) => void;

    readonly unregisterCommand: <Key extends keyof CommandMap>(
        key: Key,
    ) => HistoryCommand<CommandMap, Key> | undefined;

    // 执行单个命令
    readonly executeCommand: <Key extends keyof CommandMap>(
        key: Key,
        options: Parameters<CommandMap[Key]['applyAction']>[0],
    ) => ReturnType<CommandMap[Key]['applyAction']> | undefined;

    // 记录单个命令
    readonly pushCommand: <Key extends keyof CommandMap>(
        key: Key,
        options: Parameters<CommandMap[Key]['applyAction']>[0],
        revertOptions: Parameters<CommandMap[Key]['revertAction']>[0],
    ) => void;

    // 批次操作相关方法
    readonly startBatch: (key: symbol) => void;
    readonly stopBatch: (key: symbol) => void;
    readonly executeBatch: (key: symbol, action: () => void) => void;
    readonly executeAsyncBatch: (key: symbol, action: () => Promise<any>) => Promise<void>;

    readonly getCommandMap: () => HistoryCommandMap<CommandMap>;
    readonly getUndoStack: () => CommandData<CommandMap>[];
    readonly getRedoStack: () => CommandData<CommandMap>[];
    readonly getBatchStack: () => BatchWithKey<CommandMap>[];
};

export type ErrorContext<
    CommandMap extends CustomCommandMap,
    Key extends keyof CommandMap = keyof CommandMap,
> =
    | {type: 'execute', key: Key, operation: 'apply' | 'revert'}
    | {type: 'register', key: Key}
    | {type: 'unregister', key: Key}
    | {type: 'batch', operation: 'start' | 'stop' | 'execute'}
    | {type: 'undo' | 'redo'}
    | {type: 'clean'};

export type ErrorHandler<CommandMap extends CustomCommandMap> = (
    error: any,
    context: ErrorContext<CommandMap>,
) => {
    stillThrow: boolean;
} | undefined;

export type CommandHistoryOptions<CommandMap extends CustomCommandMap> = {
    onError?: ErrorHandler<CommandMap>;
};

export const useCommandHistory = <
    CommandMap extends CustomCommandMap,
>(options?: CommandHistoryOptions<CommandMap>): CommandHistory<CommandMap> => {
    const commandMap: HistoryCommandMap<CommandMap> = new Map<
        keyof CommandMap,
        HistoryCommand<CommandMap, keyof CommandMap>
    >() as HistoryCommandMap<CommandMap>;

    const eventBus = mitt<CommandHistoryEvents<CommandMap>>();
    
    // 统一的错误处理函数
    const handleError = (
        error: any,
        context: ErrorContext<CommandMap>
    ) => {
        if (options?.onError) {
            const result = options.onError(error, context);
            if (result === undefined || result.stillThrow) {
                throw error;
            }
        } else {
            console.error('CommandHistory Error:', error, context);
            throw error;
        }
    };

    let undoStack: CommandData<CommandMap>[] = [];
    let redoStack: CommandData<CommandMap>[] = [];

    let batchStack: BatchWithKey<CommandMap>[] = [];
    let currentBatch: BatchWithKey<CommandMap> | undefined;

    const clean = () => {
        try {
            if (batchStack.length > 0) {
                throw new Error(ERROR_MESSAGES.CLEAN_DURING_BATCH);
            }

            eventBus.emit('beforeClean');

            undoStack = [];
            redoStack = [];
            batchStack = [];
            currentBatch = undefined;

            eventBus.emit('clean');
        } catch (error) {
            handleError(error, {type: 'clean'});
        }
    };

    let __executeFlag__ = false;
    const ifIsExecuteThrow = () => {
        if (__executeFlag__) {
            throw new Error(ERROR_MESSAGES.EXECUTION_NESTING);
        }
    };
    const protectExecuteNest = <R>(action: () => R): R => {
        ifIsExecuteThrow();
        __executeFlag__ = true;
        try {
            return action();
        } finally {
            __executeFlag__ = false;
        }
    };

    const registerCommand = <Key extends keyof CommandMap>(
        key: Key,
        options: HistoryCommandOption<CommandMap, Key>,
    ) => {
        try {
            if (commandMap.has(key)) {
                throw new Error(ERROR_MESSAGES.COMMAND_ALREADY_REGISTERED(key));
            }

            const applyWrapper = new Proxy(options.applyAction, {
                apply(target, _thisArg, args) {
                    return protectExecuteNest(() => target(args[0]));
                },
            });
            const revertWrapper = new Proxy(options.revertAction, {
                apply(target, _thisArg, args) {
                    return protectExecuteNest(() => target(args[0]));
                },
            });
            commandMap.set(key, {
                key,
                applyAction: applyWrapper,
                revertAction: revertWrapper,
            });

            eventBus.emit('registerCommand', {key});
        } catch (error) {
            handleError(error, {type: 'register', key});
        }
    };

    const unregisterCommand = <Key extends keyof CommandMap>(key: Key) => {
        try {
            const command = commandMap.get(key);
            if (command === undefined) {
                throw new Error(ERROR_MESSAGES.COMMAND_NOT_REGISTERED(key));
            }

            commandMap.delete(key);

            eventBus.emit('unregisterCommand', {key});
            return command;
        } catch (error) {
            handleError(error, {type: 'unregister', key});
        }
    };

    const push = (commandData: CommandData<CommandMap>) => {
        if (currentBatch !== undefined) {
            currentBatch.batch.push(commandData);
        } else {
            undoStack.push(commandData);
            redoStack = [];
        }
    };

    const executeCommand = <Key extends keyof CommandMap>(
        key: Key,
        options: Parameters<CommandMap[Key]['applyAction']>[0],
    ): ReturnType<CommandMap[Key]['applyAction']> | undefined => {
        try {
            eventBus.emit('beforeChange', {key, type: applyType});

            const command = commandMap.get(key);
            if (command === undefined) {
                throw new Error(ERROR_MESSAGES.COMMAND_NOT_REGISTERED(key));
            }

            const revertOptions = command.applyAction(options);
            const commandData = {command, options, revertOptions};
            push(commandData);

            eventBus.emit('change', {type: applyType, key: command.key, ...commandData});

            return revertOptions;
        } catch (error) {
            handleError(error, {type: 'execute', key, operation: 'apply'});
        }
    };

    const pushCommand = <Key extends keyof CommandMap>(
        key: Key,
        options: Parameters<CommandMap[Key]['applyAction']>[0],
        revertOptions: Parameters<CommandMap[Key]['revertAction']>[0],
    ) => {
        eventBus.emit('beforeChange', {key, type: pushType});

        const command = commandMap.get(key);
        if (command !== undefined) {
            const commandData = {command, options, revertOptions};
            push(commandData);
            eventBus.emit('change', {type: pushType, key: command.key, ...commandData});
        }
    };

    const undoCommandData = (commandData: CommandData<CommandMap>) => {
        if (Array.isArray(commandData)) {
            for (const cmd of commandData.slice().reverse()) {
                undoCommandData(cmd);
            }
        } else {
            const {command, revertOptions} = commandData;

            try {
                eventBus.emit('beforeChange', {key: command.key, type: revertType});
                const newOptions = command.revertAction(revertOptions);
                if (newOptions !== undefined) {
                    commandData.options = newOptions;
                }
                eventBus.emit('change', {type: revertType, key: command.key, ...commandData});
            } catch (error) {
                handleError(error, {
                    type: 'execute',
                    key: String(command.key),
                    operation: 'revert'
                });
                throw error;
            }
        }
    };

    const redoCommandData = (commandData: CommandData<CommandMap>) => {
        if (Array.isArray(commandData)) {
            for (const cmd of commandData) {
                redoCommandData(cmd);
            }
        } else {
            const {command, options} = commandData;

            eventBus.emit('beforeChange', {key: command.key, type: applyType});
            command.applyAction(options);
            eventBus.emit('change', {type: applyType, key: command.key, ...commandData});
        }
    };

    const canUndo = () => {
        return !__executeFlag__ && batchStack.length === 0 && undoStack.length > 0;
    };

    const undo = () => {
        try {
            eventBus.emit('beforeUndo');

            ifIsExecuteThrow();
            if (batchStack.length > 0) {
                throw new Error(ERROR_MESSAGES.UNDO_DURING_BATCH);
            }
            if (!canUndo()) return;

            const commandData = undoStack.pop();
            if (commandData !== undefined) {
                redoStack.push(commandData);
                undoCommandData(commandData);

                eventBus.emit('undo', commandData);
            }
        } catch (error) {
            handleError(error, {type: 'undo'});
        }
    };

    const canRedo = () => {
        return !__executeFlag__ && batchStack.length === 0 && redoStack.length > 0;
    };

    const redo = () => {
        try {
            eventBus.emit('beforeRedo');

            ifIsExecuteThrow();
            if (batchStack.length > 0) {
                throw new Error(ERROR_MESSAGES.REDO_DURING_BATCH);
            }
            if (!canRedo()) return;

            const commandData = redoStack.pop();
            if (commandData !== undefined) {
                undoStack.push(commandData);
                redoCommandData(commandData);

                eventBus.emit('redo', commandData);
            }
        } catch (error) {
            handleError(error, {type: 'redo'});
        }
    };

    const startBatch = (key: symbol) => {
        try {
            eventBus.emit('batchStart');

            const newBatchKey: BatchWithKey<CommandMap> = {key, batch: []};
            batchStack.push(newBatchKey);
            currentBatch = newBatchKey;
        } catch (error) {
            handleError(error, {type: 'batch', operation: 'start'});
        }
    };

    const stopBatch = (key: symbol) => {
        try {
            if (currentBatch !== undefined && currentBatch.key === key) {
                const batch = currentBatch.batch;

                batchStack.pop();
                currentBatch =
                    batchStack.length > 0 ? batchStack[batchStack.length - 1] : undefined;

                if (batch.length > 0) {
                    push(batch);
                }

                eventBus.emit('batchStop');
            } else {
                throw new Error(ERROR_MESSAGES.STOP_BATCH_KEY_MISMATCH);
            }
        } catch (error) {
            handleError(error, {type: 'batch', operation: 'stop'});
        }
    };

    const executeBatch = (key: symbol, action: () => void) => {
        try {
            startBatch(key);
            try {
                action();
            } finally {
                stopBatch(key);
            }
        } catch (error) {
            handleError(error, {type: 'batch', operation: 'execute'});
        }
    };

    const executeAsyncBatch = async (key: symbol, action: () => Promise<any>) => {
        try {
            startBatch(key);
            try {
                await action();
            } finally {
                stopBatch(key);
            }
        } catch (error) {
            handleError(error, {type: 'batch', operation: 'execute'});
        }
    };

    return Object.freeze({
        eventBus,

        clean,

        canUndo,
        undo,
        canRedo,
        redo,

        registerCommand,
        unregisterCommand,
        executeCommand,
        pushCommand,

        startBatch,
        stopBatch,
        executeBatch,
        executeAsyncBatch,

        getCommandMap: () => commandMap,
        getUndoStack: () => undoStack,
        getRedoStack: () => redoStack,
        getBatchStack: () => batchStack,
    });
};
