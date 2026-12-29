import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ListView } from '../ListView';
import type { Task } from '../../../lib/types';

describe('ListView long notes', () => {
  it('keeps long plain text and unbroken URLs inside the truncatable notes cell', () => {
    const longText = 'n'.repeat(500);
    const longUrl = `https://example.test/${'x'.repeat(280)}`;
    const tasks: Task[] = [longText, longUrl].map((notes, index) => ({
      id: `long-note-${index}`,
      title: `Task ${index}`,
      notes,
      categoryId: 1,
      done: false,
      startDay: 20000,
      endDay: 20000,
      priority: 1 as const,
      subtasks: [],
    }));

    const markup = renderToStaticMarkup(
      React.createElement(ListView, {
        tasks,
        categories: [{ id: 1, name: 'Work', color: 'var(--cat-blue)' }],
        onEditTask: () => undefined,
        dispatch: () => undefined,
      })
    );

    expect(markup.match(/class="list-task-notes"/g)).toHaveLength(2);
    expect(markup).toContain(`title="${longText}"`);
    expect(markup).toContain(`title="${longUrl}"`);
    expect(markup).toContain('class="list-col-meta"');
  });
});
