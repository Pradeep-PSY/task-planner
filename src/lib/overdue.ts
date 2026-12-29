import type { Task } from './types';
import { dateToDayNum, dayNumToDate, getWeekStart, todayDayNum } from './dates';

export interface OverdueWindow {
  start: number;
  end: number;
  currentStart: number;
}

export function getOverdueWindow(today = todayDayNum(), weekStartMonday = true): OverdueWindow {
  const currentStart = dateToDayNum(getWeekStart(dayNumToDate(today), weekStartMonday));
  return { start: currentStart - 28, end: currentStart - 1, currentStart };
}

export interface OverdueCounts {
  tasks: number;
  subtasks: number;
  total: number;
}

export function getOverdueCounts(
  tasks: Task[],
  today = todayDayNum(),
  weekStartMonday = true
): OverdueCounts {
  const window = getOverdueWindow(today, weekStartMonday);
  let taskCount = 0;
  let subtaskCount = 0;

  for (const task of tasks) {
    if (!task.done && !task.skipped && task.endDay >= window.start && task.endDay <= window.end) {
      taskCount++;
    }
    for (const subtask of task.subtasks) {
      if (
        !task.done &&
        !task.skipped &&
        !subtask.done &&
        !subtask.skipped &&
        subtask.day >= window.start &&
        subtask.day <= window.end
      ) {
        subtaskCount++;
      }
    }
  }
  return { tasks: taskCount, subtasks: subtaskCount, total: taskCount + subtaskCount };
}

export function formatOverdueBanner(counts: OverdueCounts): string {
  const taskText = counts.tasks === 1 ? '1 task' : counts.tasks > 1 ? `${counts.tasks} tasks` : '';
  const subtaskText =
    counts.subtasks === 1
      ? '1 sub-task'
      : counts.subtasks > 1
        ? `${counts.subtasks} sub-tasks`
        : '';
  const parts = [taskText, subtaskText].filter(Boolean);
  const items = parts.length === 2 ? `${parts[0]} and ${parts[1]}` : parts[0];
  return `You have ${items} overdue from the last 4 weeks.`;
}

export function truncateText(text: string): string {
  return text.length > 200 ? text.slice(0, 80) + '...' : text;
}
