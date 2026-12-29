import type { Task } from './types';

/** Synchronize a parent after sub-task mutations. */
export function syncParent(task: Task): Task {
  if (task.subtasks.length === 0) return task;

  const active = task.subtasks.filter((subtask) => !subtask.skipped);
  const complete = active.length > 0 && active.every((subtask) => subtask.done);
  return { ...task, done: complete, skipped: complete ? false : task.skipped };
}

/** Toggle a parent manually, preserving sub-task state when unticking. */
export function toggleMainTask(task: Task): Task {
  if (task.done) return { ...task, done: false };
  return {
    ...task,
    done: true,
    subtasks: task.subtasks.map((subtask) =>
      subtask.skipped ? subtask : { ...subtask, done: true }
    ),
  };
}
