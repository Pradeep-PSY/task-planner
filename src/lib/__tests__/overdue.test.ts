import { describe, expect, it } from 'vitest';
import { getOverdueCounts, getOverdueWindow, formatOverdueBanner } from '../overdue';
import { dateToDayNum } from '../dates';
import type { Task } from '../types';

describe('overdue window', () => {
  it('uses four complete weeks and excludes the current week', () => {
    const today = dateToDayNum(new Date(2026, 0, 7));
    const monday = getOverdueWindow(today, true);
    expect(monday.start).toBe(monday.currentStart - 28);
    expect(monday.end).toBe(monday.currentStart - 1);

    const sunday = getOverdueWindow(today, false);
    expect(sunday.start).toBe(sunday.currentStart - 28);
  });

  it('counts tasks and sub-tasks separately and omits done/skipped', () => {
    const today = dateToDayNum(new Date(2026, 0, 7));
    const window = getOverdueWindow(today, true);
    const tasks: Task[] = [
      {
        id: '1', title: 'One', notes: '', categoryId: 1, done: false,
        startDay: window.start, endDay: window.end, priority: 1,
        subtasks: [{ title: 'Sub', done: false, day: window.start }],
      },
      {
        id: '2', title: 'Skipped', notes: '', categoryId: 1, done: false, skipped: true,
        startDay: window.start, endDay: window.end, priority: 1, subtasks: [],
      },
      {
        id: '3', title: 'Done', notes: '', categoryId: 1, done: true,
        startDay: window.start, endDay: window.end, priority: 1,
        subtasks: [{ title: 'Sub done parent', done: false, day: window.start }],
      },
    ];
    const counts = getOverdueCounts(tasks, today, true);
    expect(counts).toEqual({ tasks: 1, subtasks: 1, total: 2 });
  });

  it('formats singular and plural banner text', () => {
    expect(formatOverdueBanner({ tasks: 1, subtasks: 0, total: 1 }))
      .toBe('You have 1 task overdue from the last 4 weeks.');
    expect(formatOverdueBanner({ tasks: 3, subtasks: 0, total: 3 }))
      .toBe('You have 3 tasks overdue from the last 4 weeks.');
    expect(formatOverdueBanner({ tasks: 1, subtasks: 2, total: 3 }))
      .toBe('You have 1 task and 2 sub-tasks overdue from the last 4 weeks.');
  });
});
