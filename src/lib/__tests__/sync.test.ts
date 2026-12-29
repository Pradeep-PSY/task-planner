import { describe, expect, it } from 'vitest';
import { syncParent, toggleMainTask } from '../sync';
import type { Task } from '../types';

const task = (overrides: Partial<Task> = {}): Task => ({
  id: '1',
  title: 'Task',
  notes: '',
  categoryId: 1,
  done: false,
  startDay: 20000,
  endDay: 20005,
  priority: 1,
  subtasks: [
    { title: 'A', done: true, day: 20001 },
    { title: 'B', done: true, day: 20002 },
  ],
  ...overrides,
});

describe('syncParent', () => {
  it('completes and reopens from sub-task changes', () => {
    expect(syncParent(task()).done).toBe(true);
    expect(syncParent(task({ subtasks: [{ title: 'A', done: false, day: 20001 }] })).done).toBe(false);
  });

  it('ignores skipped sub-tasks and requires one active done sub-task', () => {
    expect(syncParent(task({
      subtasks: [
        { title: 'A', done: true, skipped: false, day: 20001 },
        { title: 'B', done: false, skipped: true, day: 20002 },
      ],
    })).done).toBe(true);
    expect(syncParent(task({ subtasks: [{ title: 'A', done: false, skipped: true, day: 20001 }] })).done).toBe(false);
  });

  it('ticks all sub-tasks and unticks only the parent', () => {
    const ticked = toggleMainTask(task({ done: false, subtasks: [{ title: 'A', done: false, day: 20001 }] }));
    expect(ticked.done).toBe(true);
    expect(ticked.subtasks[0].done).toBe(true);
    expect(toggleMainTask(ticked).done).toBe(false);
    expect(toggleMainTask(ticked).subtasks[0].done).toBe(true);
  });
});
