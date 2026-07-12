import {describe, beforeEach, it, expect, vitest} from 'vitest';
import {
    type BatchCommandData,
    type CommandDefinition,
    type CommandHistory,
    useCommandHistory,
} from '../commandHistory';

describe('useCommandHistory', () => {
    type TestCommandMap = {
        testCommand: CommandDefinition<{value: number}>;
    };

    let history: CommandHistory<TestCommandMap>;

    beforeEach(() => {
        history = useCommandHistory<TestCommandMap>();
    });

    describe('registerCommand', () => {
        it('registers a command with apply and revert actions', () => {
            const applyMock = vitest.fn();
            const revertMock = vitest.fn();
            history.registerCommand('testCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            expect(history.getCommandMap().size).toEqual(1);
            expect(history.getCommandMap().get('testCommand')?.key).toEqual(
                'testCommand',
            );
        });
    });

    describe('executeCommand', () => {
        it('executes command and pushes to undo stack', () => {
            const applyMock = vitest.fn();
            const revertMock = vitest.fn();
            history.registerCommand('testCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            history.executeCommand('testCommand', {value: 10});

            expect(applyMock).toHaveBeenCalled();
            expect(history.getUndoStack()).toHaveLength(1);
        });
    });

    describe('undo and redo', () => {
        it('undoes command and moves to redo stack', () => {
            const applyMock = vitest.fn();
            const revertMock = vitest.fn();
            history.registerCommand('testCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            history.executeCommand('testCommand', {value: 20});
            history.undo();

            expect(revertMock).toHaveBeenCalled();
            expect(history.getUndoStack()).toHaveLength(0);
            expect(history.getRedoStack()).toHaveLength(1);

            history.redo();
            expect(applyMock).toHaveBeenCalledTimes(2);
            expect(history.getRedoStack()).toHaveLength(0);
        });
    });

    describe('batch operations', () => {
        it('executes commands in batch', () => {
            const applyMock = vitest.fn();
            const revertMock = vitest.fn();
            history.registerCommand('testCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            const batchKey = Symbol('batch');

            history.startBatch(batchKey);
            history.executeCommand('testCommand', {value: 30});
            history.executeCommand('testCommand', {value: 40});
            history.stopBatch(batchKey);

            expect(history.getUndoStack()[0]).toBeInstanceOf(Array); // 验证批量命令类型
            expect(history.getUndoStack()[0]).toHaveLength(2);

            history.undo();

            expect(revertMock).toHaveBeenCalled();
            expect(history.getRedoStack()[0]).toBeInstanceOf(Array);
            expect(history.getRedoStack()[0]).toHaveLength(2);
        });

        it('throws error on mismatched batch key', () => {
            const batchKey1 = Symbol('batch1');
            history.startBatch(batchKey1);

            expect(() => history.stopBatch(Symbol('invalid'))).toThrow(
                'stopBatch key is not match',
            );
        });

        it('prevents undo between startBatch and stopBatch', () => {
            const batchKey = Symbol('batch');
            history.startBatch(batchKey);

            expect(() => history.undo()).toThrow('Cannot undo during batch');

            history.stopBatch(batchKey);
        });

        it('prevents redo between startBatch and stopBatch', () => {
            const batchKey = Symbol('batch');
            history.startBatch(batchKey);

            expect(() => history.redo()).toThrow('Cannot redo during batch');

            history.stopBatch(batchKey);
        });

        it('prevents clean between startBatch and stopBatch', () => {
            const batchKey = Symbol('batch');
            history.startBatch(batchKey);

            expect(() => history.clean()).toThrow('Cannot clean during batch');

            // state preserved
            expect(history.getBatchStack()).toHaveLength(1);

            history.stopBatch(batchKey);
        });

        it('canUndo returns false during batch', () => {
            const batchKey = Symbol('batch');
            history.startBatch(batchKey);

            expect(history.canUndo()).toBe(false);

            history.stopBatch(batchKey);
        });

        it('canRedo returns false during batch', () => {
            const batchKey = Symbol('batch');
            history.startBatch(batchKey);

            expect(history.canRedo()).toBe(false);

            history.stopBatch(batchKey);
        });

        it('prevents undo in executeBatch action', () => {
            const applyMock = vitest.fn();
            const revertMock = vitest.fn();
            history.registerCommand('testCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            history.executeCommand('testCommand', {value: 1});

            const batchKey = Symbol('batch');

            expect(() =>
                history.executeBatch(batchKey, () => {
                    history.undo();
                }),
            ).toThrow('Cannot undo during batch');
        });

        it('prevents redo in nested batch outer window', () => {
            const applyMock = vitest.fn();
            const revertMock = vitest.fn();
            history.registerCommand('testCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            history.executeCommand('testCommand', {value: 1});
            history.undo();

            const outerBatch = Symbol('outer');
            const innerBatch = Symbol('inner');

            history.startBatch(outerBatch);
            history.startBatch(innerBatch);
            history.stopBatch(innerBatch);

            // outer batch still open, redo should throw
            expect(() => history.redo()).toThrow('Cannot redo during batch');

            history.stopBatch(outerBatch);
        });

        it('prevents undo in executeAsyncBatch action', async () => {
            const applyMock = vitest.fn();
            const revertMock = vitest.fn();
            history.registerCommand('testCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            history.executeCommand('testCommand', {value: 1});

            const batchKey = Symbol('batch');

            await expect(async () =>
                history.executeAsyncBatch(batchKey, async () => {
                    await Promise.resolve();
                    history.undo();
                }),
            ).rejects.toThrow('Cannot undo during batch');
        });
    });

    describe('nested batches', () => {
        it('handles nested batch operations', () => {
            const applyMock = vitest.fn();
            const revertMock = vitest.fn();
            history.registerCommand('testCommand', {
                applyAction: applyMock,
                revertAction: revertMock,
            });

            const outerBatch = Symbol('outer');
            const innerBatch = Symbol('inner');

            history.executeBatch(outerBatch, () => {
                history.executeCommand('testCommand', {value: 1});

                history.executeBatch(innerBatch, () => {
                    history.executeCommand('testCommand', {value: 2});

                    expect(history.getBatchStack()).toHaveLength(2);
                });

                history.executeCommand('testCommand', {value: 1});

                expect(history.getBatchStack()).toHaveLength(1);
            });

            expect(history.getUndoStack()[0]).toHaveLength(3);
            expect(
                (history.getUndoStack()[0] as BatchCommandData<TestCommandMap>)[1],
            ).toHaveLength(1);

            history.undo();

            expect(history.getRedoStack()[0]).toHaveLength(3);
            expect(
                (history.getRedoStack()[0] as BatchCommandData<TestCommandMap>)[1],
            ).toHaveLength(1);

            history.redo();

            expect(history.getUndoStack()[0]).toHaveLength(3);
            expect(
                (history.getUndoStack()[0] as BatchCommandData<TestCommandMap>)[1],
            ).toHaveLength(1);
        });
    });

    it('execute nested apply and revert', () => {
        const history = useCommandHistory<{
            testCommand1: CommandDefinition<string>;
            testCommand2: CommandDefinition<string>;
        }>();

        history.registerCommand('testCommand1', {
            applyAction: (value) => {
                return value;
            },
            revertAction: (_) => {},
        });

        history.registerCommand('testCommand2', {
            applyAction: (value) => {
                history.executeCommand('testCommand1', value);
                return value;
            },
            revertAction: (value) => {
                history.executeCommand('testCommand1', value);
            },
        });

        expect(() => history.executeCommand('testCommand2', 'test')).toThrow(
            'Execution does not allow nesting',
        );
    });

    it('execute nested undo and redo', () => {
        const history = useCommandHistory<{
            testCommand1: CommandDefinition<string>;
            testCommand2: CommandDefinition<string>;
        }>();

        history.registerCommand('testCommand1', {
            applyAction: (value) => {
                return value;
            },
            revertAction: (_) => {},
        });

        history.registerCommand('testCommand2', {
            applyAction: (value) => {
                history.undo();
                return value;
            },
            revertAction: (_) => {
                history.redo();
            },
        });

        expect(() => history.executeCommand('testCommand2', 'test')).toThrow(
            'Execution does not allow nesting',
        );
    });
});
