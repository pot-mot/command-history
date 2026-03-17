import {describe, beforeEach, it, expect, vitest} from 'vitest';
import {
    CommandChangeInput,
    CommandData,
    type CommandDefinition,
    ErrorHandler,
    useCommandHistory,
} from '../commandHistory';

type TodoItem = {
    id: number;
    text: string;
};

type TodoItemInput = {
    id?: number;
    text: string;
    index?: number;
};

type TodoItemWithIndex = {
    item: TodoItem;
    index: number;
};

type TodoListCommandMap = {
    add: CommandDefinition<TodoItemInput, {id: number}>;
    remove: CommandDefinition<{id: number}, TodoItemWithIndex>;
    update: CommandDefinition<TodoItem, TodoItem>;
};

// 自定义错误处理函数
const errorHandler: ErrorHandler<TodoListCommandMap> = (error, context) => {
    console.error('发生错误:', error);
    console.error('错误上下文:', context);

    // 根据错误类型进行不同处理
    switch (context.type) {
        case 'execute':
            console.error(`执行命令 ${String(context.key)} 时出错，操作类型：${context.operation}`);
            break;
        case 'register':
            console.error(`注册命令 ${String(context.key)} 时出错`);
            break;
        case 'unregister':
            console.error(`注销命令 ${String(context.key)} 时出错`);
            break;
        case 'batch':
            console.error(`批量操作出错，操作类型：${context.operation}`);
            break;
        case 'undo':
            console.error('撤销操作出错');
            break;
        case 'redo':
            console.error('重做操作出错');
            break;
        case 'clean':
            console.error('清空历史记录时出错');
            break;
    }

    // 返回 stillThrow: false 可以阻止错误继续抛出
    // 返回 undefined 或 stillThrow: true 会让错误继续抛出
    return { stillThrow: false };
};

const history = useCommandHistory<TodoListCommandMap>({
    onError: errorHandler
});

const todoList: TodoItem[] = [];
let nextId = 1;

const addTodoItem = (
    text: string,
    id: number = nextId++,
    index: number = todoList.length,
): TodoItem => {
    const newTodo: TodoItem = {id, text};
    todoList.splice(index, 0, newTodo);
    return newTodo;
};

const removeTodoItem = (id: number): TodoItemWithIndex => {
    for (let i = 0; i < todoList.length; i++) {
        if (todoList[i].id === id) {
            const todoItem = todoList[i];
            todoList.splice(i, 1);
            return {item: todoItem, index: i};
        }
    }
    throw new Error('Todo item not found');
};

const updateTodoItem = (todoItem: TodoItem): TodoItem => {
    const index = todoList.findIndex((item) => item.id === todoItem.id);
    if (index === -1) {
        throw new Error('Todo item not found');
    }
    const oldTodoItem = todoList[index];
    if (!oldTodoItem) {
        throw new Error('Todo item not found');
    }
    todoList[index] = todoItem;
    return oldTodoItem;
};

history.registerCommand('add', {
    applyAction: ({text, id, index}) => {
        const item = addTodoItem(text, id, index);
        return {id: item.id};
    },
    revertAction: ({id}) => {
        const {item, index} = removeTodoItem(id);
        return {text: item.text, id: item.id, index};
    },
});

history.registerCommand('remove', {
    applyAction: ({id}) => {
        return removeTodoItem(id);
    },
    revertAction: ({item, index}) => {
        const newItem = addTodoItem(item.text, item.id, index);
        return {id: newItem.id};
    },
});

history.registerCommand('update', {
    applyAction: (newItem) => {
        const oldItem = updateTodoItem(newItem);
        return {id: oldItem.id, text: oldItem.text};
    },
    revertAction: (oldItem) => {
        const newItem = updateTodoItem(oldItem);
        return {id: newItem.id, text: newItem.text};
    },
});

describe('todoExample', () => {
    beforeEach(() => {
        todoList.splice(0, todoList.length);
        nextId = 1;
        history.clean();
    });

    it('init state', () => {
        expect(history.getUndoStack()).toHaveLength(0);
        expect(history.getRedoStack()).toHaveLength(0);
        expect(history.canUndo()).toBe(false);
        expect(history.canRedo()).toBe(false);
        history.undo();
        history.redo();
        expect(history.getUndoStack()).toHaveLength(0);
        expect(history.getRedoStack()).toHaveLength(0);
        expect(history.canUndo()).toBe(false);
        expect(history.canRedo()).toBe(false);
    })

    it('add and undo/redo', () => {
        // 执行添加操作
        const result = history.executeCommand('add', {text: 'Learn TypeScript'});

        expect(result).toStrictEqual({id: 1});
        expect(todoList).toHaveLength(1);
        expect(todoList[0]).toStrictEqual({id: 1, text: 'Learn TypeScript'});
        expect(history.getUndoStack()).toHaveLength(1);
        expect(history.canUndo()).toBe(true);
        expect(history.canRedo()).toBe(false);

        // 撤销添加操作
        history.undo();
        expect(todoList).toHaveLength(0);
        expect(history.getUndoStack()).toHaveLength(0);
        expect(history.getRedoStack()).toHaveLength(1);
        expect(history.canUndo()).toBe(false);
        expect(history.canRedo()).toBe(true);

        // 重做添加操作
        history.redo();
        expect(todoList).toHaveLength(1);
        expect(todoList[0]).toStrictEqual({id: 1, text: 'Learn TypeScript'});
        expect(history.getUndoStack()).toHaveLength(1);
        expect(history.getRedoStack()).toHaveLength(0);
    });

    it('remove and undo/redo', () => {
        // 先添加一个
        history.executeCommand('add', {text: 'Learn Vue'});
        expect(todoList).toHaveLength(1);

        // 删除该
        const result = history.executeCommand('remove', {id: 1});
        expect(result?.item).toStrictEqual({id: 1, text: 'Learn Vue'});
        expect(todoList).toHaveLength(0);
        expect(history.getUndoStack()).toHaveLength(2);

        // 撤销删除操作
        history.undo();
        expect(todoList).toHaveLength(1);
        expect(todoList[0]).toStrictEqual({id: 1, text: 'Learn Vue'});

        // 撤销添加操作
        history.undo();
        expect(todoList).toHaveLength(0);

        // 重做添加操作
        history.redo();
        expect(todoList).toHaveLength(1);

        // 重做删除操作
        history.redo();
        expect(todoList).toHaveLength(0);
    });

    it('update and undo/redo', () => {
        // 添加
        history.executeCommand('add', {text: 'Original Text'});
        expect(todoList[0].text).toBe('Original Text');

        // 更新
        history.executeCommand('update', {id: 1, text: 'Updated Text'});
        expect(todoList[0].text).toBe('Updated Text');

        // 撤销更新
        history.undo();
        expect(todoList[0].text).toBe('Original Text');

        // 重做更新
        history.redo();
        expect(todoList[0].text).toBe('Updated Text');
    });

    it('multiple add and undo/redo', () => {
        // 添加多个
        history.executeCommand('add', {text: 'Task 1'});
        history.executeCommand('add', {text: 'Task 2'});
        history.executeCommand('add', {text: 'Task 3'});

        expect(todoList).toHaveLength(3);
        expect(todoList[0]).toStrictEqual({id: 1, text: 'Task 1'});
        expect(todoList[1]).toStrictEqual({id: 2, text: 'Task 2'});
        expect(todoList[2]).toStrictEqual({id: 3, text: 'Task 3'});

        // 连续撤销
        history.undo();
        expect(todoList).toHaveLength(2);

        history.undo();
        expect(todoList).toHaveLength(1);

        history.undo();
        expect(todoList).toHaveLength(0);

        // 连续重做
        history.redo();
        history.redo();
        history.redo();
        expect(todoList).toHaveLength(3);
    });

    it('batch add and undo/redo', () => {
        const batchKey = Symbol('batch');

        // 批量添加多个
        history.startBatch(batchKey);
        history.executeCommand('add', {text: 'Batch Task 1'});
        history.executeCommand('add', {text: 'Batch Task 2'});
        history.executeCommand('add', {text: 'Batch Task 3'});
        history.stopBatch(batchKey);

        expect(todoList).toHaveLength(3);
        expect(history.getUndoStack()).toHaveLength(1); // 批量操作只占一个栈位
        expect(history.getUndoStack()[0] as any[]).toHaveLength(3);

        // 撤销批量操作
        history.undo();
        expect(todoList).toHaveLength(0);
        expect(history.getUndoStack()).toHaveLength(0);
        expect(history.getRedoStack()).toHaveLength(1);

        // 重做批量操作
        history.redo();
        expect(todoList).toHaveLength(3);
    });

    it('use executeBatch helper', () => {
        const batchKey = Symbol('batch');

        history.executeBatch(batchKey, () => {
            history.executeCommand('add', {text: 'ExecuteBatch Task 1'});
            history.executeCommand('add', {text: 'ExecuteBatch Task 2'});
        });

        expect(todoList).toHaveLength(2);
        expect(history.getUndoStack()).toHaveLength(1);

        // 撤销
        history.undo();
        expect(todoList).toHaveLength(0);
    });

    it('emit events during operations', () => {
        const changeEvents: CommandChangeInput<TodoListCommandMap>[] = [];
        const undoEvents: CommandData<TodoListCommandMap>[] = [];
        const redoEvents: CommandData<TodoListCommandMap>[] = [];

        history.eventBus.on('change', (event) => changeEvents.push(event));
        history.eventBus.on('undo', (event) => undoEvents.push(event));
        history.eventBus.on('redo', (event) => redoEvents.push(event));

        // 添加
        history.executeCommand('add', {text: 'Event Test'});
        expect(changeEvents).toHaveLength(1);
        expect(changeEvents[0].type).toBe('apply');
        expect(changeEvents[0].key).toBe('add');

        // 撤销
        history.undo();
        expect(changeEvents).toHaveLength(2);
        expect(changeEvents[1].type).toBe('revert');
        expect(undoEvents).toHaveLength(1);

        // 重做
        history.redo();
        expect(changeEvents).toHaveLength(3);
        expect(changeEvents[2].type).toBe('apply');
        expect(redoEvents).toHaveLength(1);
    });

    it('clean history', () => {
        history.executeCommand('add', {text: 'Task 1'});
        history.executeCommand('add', {text: 'Task 2'});
        history.undo();

        expect(history.getUndoStack()).toHaveLength(1);
        expect(history.getRedoStack()).toHaveLength(1);

        const beforeCleanCalled = vitest.fn();
        const cleanCalled = vitest.fn();
        history.eventBus.on('beforeClean', beforeCleanCalled);
        history.eventBus.on('clean', cleanCalled);

        history.clean();

        expect(history.getUndoStack()).toHaveLength(0);
        expect(history.getRedoStack()).toHaveLength(0);
        expect(beforeCleanCalled).toHaveBeenCalled();
        expect(cleanCalled).toHaveBeenCalled();
        expect(history.canUndo()).toBe(false);
        expect(history.canRedo()).toBe(false);
    });

    it('handle complex with mixed operations', () => {
        // 添加多个任务
        history.executeCommand('add', {text: 'Task A'});
        history.executeCommand('add', {text: 'Task B'});

        // 更新第一个任务
        history.executeCommand('update', {id: 1, text: 'Task A Updated'});

        // 删除第二个任务
        history.executeCommand('remove', {id: 2});

        expect(todoList).toHaveLength(1);
        expect(todoList[0]).toStrictEqual({id: 1, text: 'Task A Updated'});

        // 撤销所有操作
        history.undo(); // 撤销删除
        expect(todoList).toHaveLength(2);

        history.undo(); // 撤销更新
        expect(todoList[0].text).toBe('Task A');

        history.undo(); // 撤销添加 B
        expect(todoList).toHaveLength(1);

        history.undo(); // 撤销添加 A
        expect(todoList).toHaveLength(0);

        // 重做所有操作
        history.redo();
        history.redo();
        history.redo();
        history.redo();

        expect(todoList).toHaveLength(1);
        expect(todoList[0]).toStrictEqual({id: 1, text: 'Task A Updated'});
    });
});
