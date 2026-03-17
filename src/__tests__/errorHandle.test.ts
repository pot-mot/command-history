import {describe, beforeEach, it, expect, vitest} from 'vitest';
import {
    type CommandDefinition,
    type CommandHistory,
    useCommandHistory,
    type ErrorHandler,
    type ErrorContext,
} from '../commandHistory';

describe('Error Handling', () => {
    type TestCommandMap = {
        testCommand: CommandDefinition<{value: number}>;
        errorCommand: CommandDefinition<{value: number}>;
    };

    let history: CommandHistory<TestCommandMap>;
    let errorHandler: ErrorHandler<TestCommandMap>;
    let errorContexts: ErrorContext<TestCommandMap>[];

    beforeEach(() => {
        errorContexts = [];
        errorHandler = vitest.fn((_, context) => {
            errorContexts.push(context);
            return {stillThrow: true}; // 默认抛出错误以便测试捕获
        });
        history = useCommandHistory<TestCommandMap>({
            onError: errorHandler,
        });
    });

    describe('executeCommand error handling', () => {
        it('handles apply action error', () => {
            const applyMock = vitest.fn(() => {
                throw new Error('Apply failed');
            });
            const revertMock = vitest.fn();

            history.registerCommand('errorCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            expect(() => {
                history.executeCommand('errorCommand', {value: 10});
            }).toThrow('Apply failed');

            expect(errorHandler).toHaveBeenCalled();
            expect(errorContexts[0]).toEqual({
                type: 'execute',
                key: 'errorCommand',
                operation: 'apply',
            });
        });

        it('handles revert action error during undo', () => {
            const applyMock = vitest.fn((options) => options);
            const revertMock = vitest.fn(() => {
                throw new Error('Revert failed');
            });

            history.registerCommand('errorCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            history.executeCommand('errorCommand', {value: 10});

            expect(() => {
                history.undo();
            }).toThrow('Revert failed');

            expect(errorHandler).toHaveBeenCalled();
            expect(errorContexts[0]).toEqual({
                type: 'execute',
                key: 'errorCommand',
                operation: 'revert',
            });
        });

        it('handles unregistered command error', () => {
            expect(() => {
                history.executeCommand('testCommand' as any, {value: 10});
            }).toThrow('command testCommand is not registered');

            expect(errorHandler).toHaveBeenCalled();
            expect(errorContexts[0]).toEqual({
                type: 'execute',
                key: 'testCommand',
                operation: 'apply',
            });
        });
    });

    describe('registerCommand error handling', () => {
        it('handles duplicate registration error', () => {
            const applyMock = vitest.fn();
            const revertMock = vitest.fn();

            history.registerCommand('testCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            expect(() => {
                history.registerCommand('testCommand', {
                    applyAction: applyMock,
                    revertAction: revertMock,
                });
            }).toThrow('command testCommand is already registered');

            expect(errorHandler).toHaveBeenCalled();
            expect(errorContexts[0]).toEqual({
                type: 'register',
                key: 'testCommand',
            });
        });
    });

    describe('unregisterCommand error handling', () => {
        it('handles unregistration of non-registered command', () => {
            expect(() => {
                history.unregisterCommand('testCommand' as any);
            }).toThrow('command testCommand is not registered');

            expect(errorHandler).toHaveBeenCalled();
            expect(errorContexts[0]).toEqual({
                type: 'unregister',
                key: 'testCommand',
            });
        });

        it('successfully unregisters a command', () => {
            const applyMock = vitest.fn();
            const revertMock = vitest.fn();

            history.registerCommand('testCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            const result = history.unregisterCommand('testCommand');

            expect(result).toBeDefined();
            expect(history.getCommandMap().size).toEqual(0);
        });
    });

    describe('undo/redo error handling', () => {
        it('handles undo error', () => {
            const applyMock = vitest.fn((options) => options);
            const revertMock = vitest.fn(() => {
                throw new Error('Undo failed');
            });

            history.registerCommand('errorCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            history.executeCommand('errorCommand', {value: 10});

            expect(() => {
                history.undo();
            }).toThrow('Undo failed');

            expect(errorHandler).toHaveBeenCalled();
            // undo 时的 revert 错误会被标记为 execute + revert
            expect(errorContexts.some(ctx => 
                ctx.type === 'execute' && 
                ctx.key === 'errorCommand' && 
                (ctx as any).operation === 'revert'
            )).toBe(true);
        });

        it('updates options when revert returns new value', () => {
            let capturedRevertOptions: any;
            const applyMock = vitest.fn((options) => {
                return {value: options.value * 2};
            });
            const revertMock = vitest.fn((options) => {
                capturedRevertOptions = options;
                return {value: options.value / 2};
            });

            history.registerCommand('testCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            history.executeCommand('testCommand', {value: 10});
            
            // 在 undo 之前检查数据
            expect(history.getUndoStack()).toHaveLength(1);
            const commandDataBefore = history.getUndoStack()[0] as any;
            expect(commandDataBefore.revertOptions.value).toBe(20); // 10 * 2
            
            history.undo();

            // 验证 revert 被调用并返回了新值
            expect(revertMock).toHaveBeenCalledWith({value: 20});
            expect(capturedRevertOptions.value).toBe(20);
            
            // undo 后，命令移动到 redo stack，options 应该被更新为 revert 的返回值
            const redoCommandData = history.getRedoStack()[0] as any;
            // 由于 revert 返回了 {value: 10}（20 / 2），所以 options 应该是这个新值
            expect(redoCommandData.options.value).toBe(10);
        });

        it('handles redo with batch array iteration', () => {
            const applyMock = vitest.fn((options) => options);
            const revertMock = vitest.fn();

            history.registerCommand('testCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            const batchKey = Symbol('batch');
            history.executeBatch(batchKey, () => {
                history.executeCommand('testCommand', {value: 1});
                history.executeCommand('testCommand', {value: 2});
            });

            history.undo();

            // redo 会遍历批次数组
            expect(() => {
                history.redo();
            }).not.toThrow();

            expect(applyMock).toHaveBeenCalledTimes(4); // 初始 2 次 + undo 后 redo 2 次
        });

        it('handles redo error', () => {
            let shouldThrow = false;
            const applyMock = vitest.fn((options) => {
                if (shouldThrow) {
                    throw new Error('Redo failed');
                }
                return options;
            });
            const revertMock = vitest.fn();

            history.registerCommand('errorCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            // 第一次执行，不抛出
            history.executeCommand('errorCommand', {value: 10});
            history.undo();

            // 设置标志，让 redo 时抛出错误
            shouldThrow = true;

            expect(() => {
                history.redo();
            }).toThrow('Redo failed');

            expect(errorHandler).toHaveBeenCalled();
            // redo 时的错误首先会被标记为 execute + apply（内部）
            // 然后会被标记为 redo（外部 catch）
            expect(errorContexts.some(ctx => ctx.type === 'redo')).toBe(true);
        });

        it('handles undo error with nested batch', () => {
            const applyMock = vitest.fn((options) => options);
            const revertMock = vitest.fn(() => {
                throw new Error('Undo in batch failed');
            });

            history.registerCommand('errorCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            const batchKey = Symbol('batch');
            history.executeBatch(batchKey, () => {
                history.executeCommand('errorCommand', {value: 10});
            });

            expect(() => {
                history.undo();
            }).toThrow('Undo in batch failed');

            expect(errorHandler).toHaveBeenCalled();
        });
    });

    describe('pushCommand and event handling', () => {
        it('pushes command without executing', () => {
            const applyMock = vitest.fn();
            const revertMock = vitest.fn();

            history.registerCommand('testCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            history.pushCommand('testCommand', {value: 10}, {value: 20});

            expect(applyMock).not.toHaveBeenCalled();
            expect(history.getUndoStack()).toHaveLength(1);
            expect(history.getUndoStack()[0]).toMatchObject({
                options: {value: 10},
                revertOptions: {value: 20},
            });
        });

        it('does not push command if not registered', () => {
            history.pushCommand('testCommand' as any, {value: 10}, {value: 20});

            expect(history.getUndoStack()).toHaveLength(0);
        });

        it('emits beforeChange and change events', () => {
            const beforeChangeSpy = vitest.fn();
            const changeSpy = vitest.fn();

            history.eventBus.on('beforeChange', beforeChangeSpy);
            history.eventBus.on('change', changeSpy);

            const applyMock = vitest.fn();
            const revertMock = vitest.fn();

            history.registerCommand('testCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            history.pushCommand('testCommand', {value: 10}, {value: 20});

            expect(beforeChangeSpy).toHaveBeenCalled();
            expect(changeSpy).toHaveBeenCalled();
        });
    });

    describe('batch operations error handling', () => {
        it('handles batch start error', () => {
            // 这里测试正常的 batch start 不会出错
            const batchKey = Symbol('batch');
            expect(() => {
                history.startBatch(batchKey);
            }).not.toThrow();
        });

        it('handles batch start internal error', () => {
            // 创建一个特殊的场景来触发 startBatch 内部错误
            // 由于 startBatch 很简单，我们需要模拟 eventBus.emit 抛出错误
            const originalEmit = history.eventBus.emit;
            history.eventBus.emit = vitest.fn(() => {
                throw new Error('Event emit failed');
            }) as any;

            const batchKey = Symbol('batch');
            
            expect(() => {
                history.startBatch(batchKey);
            }).toThrow('Event emit failed');

            expect(errorHandler).toHaveBeenCalled();
            expect(errorContexts[0]).toEqual({
                type: 'batch',
                operation: 'start',
            });

            // 恢复原始方法
            history.eventBus.emit = originalEmit;
        });

        it('handles batch stop with mismatched key', () => {
            const batchKey1 = Symbol('batch1');
            history.startBatch(batchKey1);

            expect(() => {
                history.stopBatch(Symbol('invalid'));
            }).toThrow('stopBatch key is not match');

            expect(errorHandler).toHaveBeenCalled();
            expect(errorContexts[0]).toEqual({
                type: 'batch',
                operation: 'stop',
            });
        });

        it('handles batch execute error', () => {
            const applyMock = vitest.fn(() => {
                throw new Error('Batch execute failed');
            });
            const revertMock = vitest.fn();

            history.registerCommand('errorCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            const batchKey = Symbol('batch');

            expect(() => {
                history.executeBatch(batchKey, () => {
                    history.executeCommand('errorCommand', {value: 10});
                });
            }).toThrow('Batch execute failed');

            expect(errorHandler).toHaveBeenCalled();
            // batch 中的执行错误会被标记为 execute + apply
            expect(errorContexts.some(ctx => 
                ctx.type === 'execute' && 
                ctx.key === 'errorCommand' && 
                (ctx as any).operation === 'apply'
            )).toBe(true);
        });

        it('handles async batch operations', async () => {
            const applyMock = vitest.fn();
            const revertMock = vitest.fn();

            history.registerCommand('testCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            const batchKey = Symbol('asyncBatch');

            await history.executeAsyncBatch(batchKey, async () => {
                await Promise.resolve();
                history.executeCommand('testCommand', {value: 10});
                history.executeCommand('testCommand', {value: 20});
            });

            expect(applyMock).toHaveBeenCalledTimes(2);
            expect(history.getUndoStack()[0]).toBeInstanceOf(Array);
            expect(history.getUndoStack()[0]).toHaveLength(2);
        });

        it('handles async batch error', async () => {
            const applyMock = vitest.fn(() => {
                throw new Error('Async batch failed');
            });
            const revertMock = vitest.fn();

            history.registerCommand('errorCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            const batchKey = Symbol('asyncBatch');

            await expect(async () => {
                await history.executeAsyncBatch(batchKey, async () => {
                    await Promise.resolve();
                    history.executeCommand('errorCommand', {value: 10});
                });
            }).rejects.toThrow('Async batch failed');

            expect(errorHandler).toHaveBeenCalled();
        });

        it('stops batch even when action throws error', () => {
            const batchKey = Symbol('batch');
            history.startBatch(batchKey);

            try {
                throw new Error('Action error');
            } catch (error) {
                // 模拟错误处理
            }

            // 即使 action 出错，stopBatch 仍应该能正常调用
            expect(() => {
                history.stopBatch(batchKey);
            }).not.toThrow();
        });
    });

    describe('clean error handling', () => {
        it('handles clean operation', () => {
            const applyMock = vitest.fn();
            const revertMock = vitest.fn();

            history.registerCommand('testCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            history.executeCommand('testCommand', {value: 10});

            expect(() => {
                history.clean();
            }).not.toThrow();

            expect(history.getUndoStack()).toHaveLength(0);
            expect(history.getRedoStack()).toHaveLength(0);
        });
    });

    describe('onError callback behavior', () => {
        it('throws error when onError returns stillThrow: true', () => {
            const strictErrorHandler: ErrorHandler<TestCommandMap> = vitest.fn(() => {
                return {stillThrow: true};
            });

            const strictHistory = useCommandHistory<TestCommandMap>({
                onError: strictErrorHandler,
            });

            const applyMock = vitest.fn(() => {
                throw new Error('Should throw');
            });
            const revertMock = vitest.fn();

            strictHistory.registerCommand('errorCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            expect(() => {
                strictHistory.executeCommand('errorCommand', {value: 10});
            }).toThrow('Should throw');

            expect(strictErrorHandler).toHaveBeenCalled();
        });

        it('suppresses error when onError returns stillThrow: false', () => {
            const lenientErrorHandler: ErrorHandler<TestCommandMap> = vitest.fn(() => {
                return {stillThrow: false};
            });

            const lenientHistory = useCommandHistory<TestCommandMap>({
                onError: lenientErrorHandler,
            });

            const applyMock = vitest.fn(() => {
                throw new Error('Should not throw');
            });
            const revertMock = vitest.fn();

            lenientHistory.registerCommand('errorCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            expect(() => {
                lenientHistory.executeCommand('errorCommand', {value: 10});
            }).not.toThrow();

            expect(lenientErrorHandler).toHaveBeenCalled();
        });

        it('throws error by default when no onError handler', () => {
            const noHandlerHistory = useCommandHistory<TestCommandMap>();

            const applyMock = vitest.fn(() => {
                throw new Error('Default throw');
            });
            const revertMock = vitest.fn();

            noHandlerHistory.registerCommand('errorCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            expect(() => {
                noHandlerHistory.executeCommand('errorCommand', {value: 10});
            }).toThrow('Default throw');
        });
    });

    describe('nested execution prevention', () => {
        it('prevents nested execute in apply action', () => {
            history.registerCommand('testCommand', {
                applyAction: (value) => {
                    history.executeCommand('testCommand', value);
                    return value;
                },
                revertAction: (_) => {},
            });

            expect(() => {
                history.executeCommand('testCommand', {value: 10});
            }).toThrow('Execution does not allow nesting');
        });

        it('prevents nested execute in revert action', () => {
            history.registerCommand('testCommand', {
                applyAction: (value) => value,
                revertAction: (value) => {
                    history.executeCommand('testCommand', value);
                },
            });

            history.executeCommand('testCommand', {value: 10});

            expect(() => {
                history.undo();
            }).toThrow('Execution does not allow nesting');
        });

        it('prevents nested undo/redo in apply action', () => {
            history.registerCommand('testCommand', {
                applyAction: (value) => {
                    history.undo();
                    return value;
                },
                revertAction: (_) => {},
            });

            expect(() => {
                history.executeCommand('testCommand', {value: 10});
            }).toThrow('Execution does not allow nesting');
        });

        it('prevents nested undo/redo in revert action', () => {
            history.registerCommand('testCommand', {
                applyAction: (value) => value,
                revertAction: (_) => {
                    history.redo();
                },
            });

            history.executeCommand('testCommand', {value: 10});

            expect(() => {
                history.undo();
            }).toThrow('Execution does not allow nesting');
        });
    });
});