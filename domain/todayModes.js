import { shouldCountTaskTowardsCompletion } from '../utils/taskUtils';

// Only change the displayed subset. The day score and the saved order stay intact.
export function selectTodayRows(rows, mode, priorityId) {
  if (mode === 'all') return rows;
  const pending = rows.filter(row => !row.completed && shouldCountTaskTowardsCompletion(row));
  if (mode !== 'focus' || !pending.length) return pending;
  return [pending.find(row => row.id === priorityId) ?? pending[0]];
}

export function focusPriorityForDate(priority, key) {
  return priority && priority.start <= key && key <= priority.end ? priority.id : null;
}
