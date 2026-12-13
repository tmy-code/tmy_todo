import { describe, expect, it } from 'vitest';
import { comparePriority, daysLeft, dueLabel, formatDueDate, isPriority, todayKey } from './priority.ts';

const today = '2030-03-10';

describe('todayKey', () => {
  it('uses the local date', () => {
    expect(todayKey(new Date(2030, 0, 5, 23, 30))).toBe('2030-01-05');
  });
});

describe('daysLeft', () => {
  it('counts whole days, negative when overdue, null without a date', () => {
    expect(daysLeft({ dueDate: '2030-03-12' }, today)).toBe(2);
    expect(daysLeft({ dueDate: '2030-03-09' }, today)).toBe(-1);
    expect(daysLeft({ dueDate: null }, today)).toBeNull();
    expect(daysLeft({ dueDate: 'pas une date' }, today)).toBeNull();
  });
});

describe('isPriority', () => {
  it('is true when urgent, overdue or due within two days', () => {
    expect(isPriority({ urgent: true, dueDate: null }, today)).toBe(true);
    expect(isPriority({ urgent: false, dueDate: '2030-03-12' }, today)).toBe(true);
    expect(isPriority({ urgent: false, dueDate: '2030-03-01' }, today)).toBe(true);
    expect(isPriority({ urgent: false, dueDate: '2030-03-13' }, today)).toBe(false);
    expect(isPriority({ urgent: false, dueDate: null }, today)).toBe(false);
  });
});

describe('comparePriority', () => {
  it('puts urgent first, then the nearest due date, then the rest', () => {
    const rows = [
      { id: 'plain', urgent: false, dueDate: null },
      { id: 'later', urgent: false, dueDate: '2030-04-01' },
      { id: 'soon', urgent: false, dueDate: '2030-03-11' },
      { id: 'urgent', urgent: true, dueDate: null },
      { id: 'late', urgent: false, dueDate: '2030-03-08' },
    ];
    const sorted = [...rows].sort((a, b) => comparePriority(a, b, today)).map((r) => r.id);
    expect(sorted).toEqual(['urgent', 'late', 'soon', 'later', 'plain']);
  });
});

describe('dueLabel', () => {
  it('says how close the date is', () => {
    expect(dueLabel({ dueDate: null }, today)).toBeNull();
    expect(dueLabel({ dueDate: '2030-03-09' }, today)).toEqual({ text: 'En retard', tone: 'late' });
    expect(dueLabel({ dueDate: today }, today)).toEqual({ text: 'Aujourd’hui', tone: 'soon' });
    expect(dueLabel({ dueDate: '2030-03-11' }, today)).toEqual({ text: 'Demain', tone: 'soon' });
    expect(dueLabel({ dueDate: '2030-03-12' }, today)?.tone).toBe('soon');
    expect(dueLabel({ dueDate: '2030-03-18' }, today)).toEqual({ text: 'Avant le 18 mars', tone: 'later' });
  });
});

describe('formatDueDate', () => {
  it('writes the day in full', () => {
    expect(formatDueDate('2030-03-18')).toBe('lundi 18 mars');
  });
});
