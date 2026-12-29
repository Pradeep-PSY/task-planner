import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../../store';
import type { Task } from '../../lib/types';
import {
  dayNumToDate,
  formatShortDate,
  todayDayNum,
  getWeekStart,
} from '../../lib/dates';
import { getOverdueWindow } from '../../lib/overdue';
import { syncParent } from '../../lib/sync';
import { useToast, type ToastVariant } from '../../components/Toast';
import './OverdueModal.css';

interface Props {
  onClose: () => void;
  onEditTask: (taskId: string) => void;
}

type Row = {
  kind: 'task' | 'subtask';
  task: Task;
  subtaskIndex?: number;
  title: string;
  day: number;
  counted: boolean;
};

export default function OverdueModal({ onClose, onEditTask }: Props) {
  const { state, dispatch } = useStore();
  const panelRef = useRef<HTMLDivElement>(null);
  const categoryListRef = useRef<HTMLDivElement>(null);
  const cleanupButtonRef = useRef<HTMLButtonElement>(null);
  const skipOptionRef = useRef<HTMLInputElement>(null);
  const deleteOptionRef = useRef<HTMLInputElement>(null);
  const { addToast } = useToast();
  const [tab, setTab] = useState<'window' | 'older'>('window');
  const [categoryIds, setCategoryIds] = useState<Set<number>>(new Set(state.categories.map((c) => c.id)));
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [cleanupMode, setCleanupMode] = useState<'skip' | 'delete'>('skip');
  const cleanupOpenRef = useRef(cleanupOpen);
  cleanupOpenRef.current = cleanupOpen;
  const today = todayDayNum();
  const overdueWindow = getOverdueWindow(today, state.weekStartMonday);

  const [categoriesScrollable, setCategoriesScrollable] = useState(false);

  useEffect(() => {
    const list = categoryListRef.current;
    if (!list) return;
    const updateScrollFade = () => setCategoriesScrollable(list.scrollWidth > list.clientWidth + 1);
    updateScrollFade();
    window.addEventListener('resize', updateScrollFade);
    return () => window.removeEventListener('resize', updateScrollFade);
  }, [state.categories.length]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (cleanupOpenRef.current) {
          event.preventDefault();
          event.stopImmediatePropagation();
          closeCleanupPanel();
          return;
        }
        onClose();
      }
      if (event.key === 'Tab' && panelRef.current) {
        const focusable = panelRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      previous?.focus();
    };
  }, [onClose]);

  const rows = useMemo<Row[]>(() => {
    const result: Row[] = [];
    for (const task of state.tasks) {
      if (task.done || task.skipped || !categoryIds.has(task.categoryId)) continue;
      const taskIsWindow = task.endDay >= overdueWindow.start && task.endDay <= overdueWindow.end;
      if (taskIsWindow) {
        result.push({ kind: 'task', task, title: task.title, day: task.endDay, counted: true });
      } else if (task.endDay < overdueWindow.start) {
        // Main tasks older than the window are represented by the Older tab.
        result.push({ kind: 'task', task, title: task.title, day: task.endDay, counted: true });
      }
      task.subtasks.forEach((subtask, subtaskIndex) => {
        if (subtask.done || subtask.skipped || !categoryIds.has(task.categoryId)) return;
        const inWindow = subtask.day >= overdueWindow.start && subtask.day <= overdueWindow.end;
        const older = subtask.day < overdueWindow.start;
        if (inWindow || older) {
          result.push({
            kind: 'subtask',
            task,
            subtaskIndex,
            title: subtask.title,
            day: subtask.day,
            counted: true,
          });
        }
      });
    }
    return result;
  }, [state.tasks, categoryIds, overdueWindow.start, overdueWindow.end]);

  const windowRows = rows.filter((row) => row.day >= overdueWindow.start && row.day <= overdueWindow.end);
  const olderRows = rows.filter((row) => row.day < overdueWindow.start);
  const visibleRows = tab === 'window' ? windowRows : olderRows;
  const olderTaskCount = olderRows.filter((row) => row.kind === 'task').length;
  const olderSubtaskCount = olderRows.filter((row) => row.kind === 'subtask').length;
  const olderItemCount = olderTaskCount + olderSubtaskCount;
  const olderDescription = [
    olderTaskCount > 0
      ? `${olderTaskCount} ${olderTaskCount === 1 ? 'task' : 'tasks'}`
      : '',
    olderSubtaskCount > 0
      ? `${olderSubtaskCount} ${olderSubtaskCount === 1 ? 'sub-task' : 'sub-tasks'}`
      : '',
  ]
    .filter(Boolean)
    .join(' and ');
  const olderItemText = `${olderItemCount} ${olderItemCount === 1 ? 'item' : 'items'}`;

  function currentWeekGroup(day: number): string {
    const start = getOverdueWindow(today, state.weekStartMonday).currentStart;
    const diff = Math.floor((start - day - 1) / 7) + 1;
    const labels = ['Last week', '2 weeks ago', '3 weeks ago', '4 weeks ago'];
    return labels[Math.max(0, Math.min(3, diff - 1))] ?? '4 weeks ago';
  }

  function monthGroup(day: number): string {
    return dayNumToDate(day).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }

  function groupedRows() {
    const groups = new Map<string, Row[]>();
    for (const row of [...visibleRows].sort((a, b) => a.day - b.day)) {
      const name = tab === 'window' ? currentWeekGroup(row.day) : monthGroup(row.day);
      const list = groups.get(name) ?? [];
      list.push(row);
      groups.set(name, list);
    }
    return groups;
  }

  function showUndo(text: string, undo: () => void) {
    const [message] = text.split(' · ');
    const variant: ToastVariant = message === 'Deleted' ? 'neutral' : 'success';
    addToast({ message, variant, undo });
  }

  function closeCleanupPanel() {
    setCleanupOpen(false);
    window.requestAnimationFrame(() => cleanupButtonRef.current?.focus());
  }

  function handleCleanupKeys(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeCleanupPanel();
      return;
    }

    if (!['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(event.key)) return;
    event.preventDefault();
    const nextMode = cleanupMode === 'skip' ? 'delete' : 'skip';
    setCleanupMode(nextMode);
    (nextMode === 'skip' ? skipOptionRef : deleteOptionRef).current?.focus();
  }

  function reschedule(row: Row) {
    if (row.kind === 'subtask' && row.subtaskIndex !== undefined) {
      const previous = structuredClone(row.task);
      const subtasks = row.task.subtasks.map((subtask, index) =>
        index === row.subtaskIndex ? { ...subtask, day: today } : subtask
      );
      const task: Task = {
        ...row.task,
        endDay: Math.max(row.task.endDay, today),
        startDay: Math.min(row.task.startDay, today),
        subtasks,
      };
      dispatch({ type: 'UPDATE_TASK', task });
      showUndo('Rescheduled to today · Undo', () =>
        dispatch({ type: 'UPDATE_TASK', task: previous })
      );
    } else {
      const previous = structuredClone(row.task);
      const task: Task = {
        ...row.task,
        endDay: today,
        subtasks: row.task.subtasks.map((subtask) =>
          !subtask.done && !subtask.skipped && subtask.day < today
            ? { ...subtask, day: today }
            : subtask
        ),
      };
      dispatch({ type: 'UPDATE_TASK', task: syncParent(task) });
      showUndo('Rescheduled to today · Undo', () =>
        dispatch({ type: 'UPDATE_TASK', task: previous })
      );
    }
  }

  function toggleDone(row: Row) {
    const previous = structuredClone(row.task);
    if (row.kind === 'subtask' && row.subtaskIndex !== undefined) {
      const subtasks = row.task.subtasks.map((subtask, index) =>
        index === row.subtaskIndex ? { ...subtask, done: true } : subtask
      );
      dispatch({ type: 'UPDATE_TASK', task: syncParent({ ...row.task, subtasks }) });
    } else {
      dispatch({
        type: 'UPDATE_TASK',
        task: {
          ...row.task,
          done: true,
          subtasks: row.task.subtasks.map((subtask) =>
            subtask.skipped ? subtask : { ...subtask, done: true }
          ),
        },
      });
    }
    showUndo('Task completed · Undo', () =>
      dispatch({ type: 'UPDATE_TASK', task: previous })
    );
  }

  function deleteRow(row: Row) {
    if (!window.confirm(`Delete "${row.title}"?`)) return;
    if (row.kind === 'task') {
      dispatch({ type: 'DELETE_TASK', taskId: row.task.id });
    } else if (row.subtaskIndex !== undefined) {
      const previous = structuredClone(row.task);
      dispatch({
        type: 'UPDATE_TASK',
        task: { ...row.task, subtasks: row.task.subtasks.filter((_, i) => i !== row.subtaskIndex) },
      });
      showUndo('Deleted · Undo', () =>
        dispatch({ type: 'UPDATE_TASK', task: previous })
      );
    }
  }

  function applyCleanup() {
    const previousTasks = Array.from(
      new Map(olderRows.map((row) => [row.task.id, structuredClone(row.task)])).values()
    );
    for (const row of olderRows) {
      if (cleanupMode === 'delete') {
        if (row.kind === 'task') dispatch({ type: 'DELETE_TASK', taskId: row.task.id });
        else if (row.subtaskIndex !== undefined) {
          dispatch({
            type: 'UPDATE_TASK',
            task: {
              ...row.task,
              subtasks: row.task.subtasks.filter((_, i) => i !== row.subtaskIndex),
            },
          });
        }
      } else if (row.kind === 'task') {
        dispatch({ type: 'UPDATE_TASK', task: { ...row.task, skipped: true, done: false } });
      } else if (row.subtaskIndex !== undefined) {
        const subtasks = row.task.subtasks.map((subtask, i) =>
          i === row.subtaskIndex ? { ...subtask, skipped: true } : subtask
        );
        dispatch({ type: 'UPDATE_TASK', task: { ...row.task, subtasks } });
      }
    }
    setCleanupOpen(false);
    window.requestAnimationFrame(() => cleanupButtonRef.current?.focus());
    if (olderItemCount > 0) {
      const deleted = cleanupMode === 'delete';
      addToast({
        message: deleted
          ? `${olderItemText} deleted`
          : `${olderItemText} marked as skipped`,
        variant: deleted ? 'neutral' : 'success',
        undo: deleted
          ? undefined
          : () => {
              for (const task of previousTasks) {
                dispatch({ type: 'UPDATE_TASK', task });
              }
            },
      });
    }
  }

  return (
    <div className="overdue-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="overdue-modal"
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="overdue-title"
      >
        <header className="overdue-header">
          <h2 id="overdue-title" className="heading-serif">Overdue</h2>
          <button className="overdue-close" onClick={onClose} aria-label="Close overdue">×</button>
        </header>

        <div className="overdue-tabs" role="tablist">
          <button
            role="tab"
            aria-selected={tab === 'window'}
            onClick={() => {
              setTab('window');
              setCleanupOpen(false);
            }}
          >
            Last 4 weeks ({windowRows.length})
          </button>
          <button role="tab" aria-selected={tab === 'older'} onClick={() => setTab('older')}>
            Older ({olderRows.length})
          </button>
        </div>

        <div className={`overdue-category-viewport ${categoriesScrollable ? 'is-scrollable' : ''}`}>
          <div className="overdue-categories" ref={categoryListRef} aria-label="Category filter">
            <button
              className={categoryIds.size === state.categories.length ? 'active' : ''}
              onClick={() => setCategoryIds(new Set(state.categories.map((c) => c.id)))}
            >
              All
            </button>
            {state.categories.map((category) => (
              <button
                key={category.id}
                className={categoryIds.has(category.id) ? 'active' : ''}
                onClick={() => {
                  const next = new Set(categoryIds);
                  next.has(category.id) ? next.delete(category.id) : next.add(category.id);
                  setCategoryIds(next);
                }}
              >
                <span style={{ background: category.color }} />
                {category.name}
              </button>
            ))}
          </div>
        </div>

        {tab === 'older' && (
          <div className="overdue-cleanup-wrap">
            <span className="overdue-cleanup-count">{olderRows.length} older items</span>
            <button
              ref={cleanupButtonRef}
              className="overdue-cleanup"
              onClick={() => setCleanupOpen((open) => !open)}
              aria-expanded={cleanupOpen}
              aria-controls="overdue-cleanup-panel"
              disabled={olderItemCount === 0}
            >
              Clean up
            </button>
          </div>
        )}

        {tab === 'older' && cleanupOpen && (
          <section
            className="overdue-cleanup-panel"
            id="overdue-cleanup-panel"
            aria-labelledby="overdue-cleanup-title"
            data-escape-boundary
            onKeyDown={handleCleanupKeys}
            onAnimationEnd={() =>
              (cleanupMode === 'skip' ? skipOptionRef : deleteOptionRef).current?.focus()
            }
          >
            <h3 id="overdue-cleanup-title">
              Clean up {olderDescription}
            </h3>
            <p>These are older than 4 weeks and still pending.</p>
            <div className="cleanup-options" role="radiogroup" aria-label="Cleanup action">
              <label className={`cleanup-option ${cleanupMode === 'skip' ? 'is-selected' : ''}`}>
                <input
                  ref={skipOptionRef}
                  className="cleanup-option-radio"
                  type="radio"
                  name="overdue-cleanup-mode"
                  value="skip"
                  checked={cleanupMode === 'skip'}
                  onChange={() => setCleanupMode('skip')}
                />
                <span className="cleanup-option-copy">
                  <strong>Mark as skipped</strong>
                  <span>Hidden from pending and overdue. You can restore them later from the edit form.</span>
                </span>
              </label>
              <label className={`cleanup-option ${cleanupMode === 'delete' ? 'is-selected' : ''}`}>
                <input
                  ref={deleteOptionRef}
                  className="cleanup-option-radio"
                  type="radio"
                  name="overdue-cleanup-mode"
                  value="delete"
                  checked={cleanupMode === 'delete'}
                  onChange={() => setCleanupMode('delete')}
                />
                <span className="cleanup-option-copy">
                  <strong>Delete permanently</strong>
                  <span>Removes them for good. This cannot be undone.</span>
                </span>
              </label>
            </div>
            <div className="cleanup-footer">
              <button className="cleanup-cancel" onClick={closeCleanupPanel}>Cancel</button>
              <button
                className={`cleanup-apply ${cleanupMode === 'delete' ? 'is-danger' : ''}`}
                onClick={applyCleanup}
                disabled={olderItemCount === 0}
              >
                {cleanupMode === 'delete' ? `Delete ${olderItemText}` : 'Apply'}
              </button>
            </div>
          </section>
        )}

        <div className="overdue-content">
          {visibleRows.length === 0 ? (
            <div className="overdue-empty">
              <h3 className="heading-serif">Nothing overdue. Nice work.</h3>
              <p>Everything in this view is up to date.</p>
            </div>
          ) : (
            Array.from(groupedRows()).map(([heading, group]) => (
              <section key={heading}>
                <h3>{heading}</h3>
                {group.map((row) => {
                  const category = state.categories.find((c) => c.id === row.task.categoryId);
                  const overdueDays = today - row.day;
                  return (
                    <div
                      className={`overdue-row ${row.kind === 'subtask' ? 'overdue-row--subtask' : ''}`}
                      key={`${row.kind}-${row.task.id}-${row.subtaskIndex ?? ''}`}
                    >
                      <input
                        className="overdue-row-check"
                        type="checkbox"
                        checked={false}
                        onChange={() => toggleDone(row)}
                        aria-label={`Mark ${row.title} done`}
                      />
                      <div className="overdue-row-main">
                        <strong className="overdue-row-title">{row.title}</strong>
                        {row.kind === 'task' && row.task.notes && (
                          <span className="overdue-row-notes" title={row.task.notes}>
                            {row.task.notes}
                          </span>
                        )}
                        {row.kind === 'subtask' && <span className="overdue-parent">in {row.task.title}</span>}
                        <span className="overdue-meta">
                          {category && <i style={{ background: category.color }} />}
                          {category?.name} · {formatShortDate(dayNumToDate(row.day), true)}
                        </span>
                        <span className="overdue-age">{overdueDays} {overdueDays === 1 ? 'day' : 'days'} overdue</span>
                      </div>
                      <div className="overdue-actions">
                        <button className="overdue-action-reschedule" onClick={() => reschedule(row)} title="Reschedule to today">
                          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2v2m10-2v2M2 6h12M3 4h10a1 1 0 0 1 1 1v8H2V5a1 1 0 0 1 1-1Z"/><path d="M6 9h4m-2-2v4"/></svg>
                          Reschedule to today
                        </button>
                        <button onClick={() => toggleDone(row)} title="Done">
                          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8 3 3 7-7"/></svg>
                          Done
                        </button>
                        <button onClick={() => onEditTask(row.task.id)} title="Edit">
                          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 11-.7 3 3-.7L13 5.6 10.4 3 3 11Z"/><path d="m9.5 3.9 2.6 2.6"/></svg>
                          Edit
                        </button>
                        <button className="overdue-action-delete" onClick={() => deleteRow(row)} title="Delete">
                          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4h11m-9.5 0 .6 10h6.8L12 4M6 4V2.5h4V4m-3 2v5m2-5v5"/></svg>
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                })}
              </section>
            ))
          )}
        </div>

      </div>
    </div>
  );
}
