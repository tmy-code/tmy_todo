import { useSyncExternalStore } from 'react';

/** A button in a toast. */
export interface ToastButton {
  label: string;
  run: () => Promise<void> | void;
}

/** A short message after an action ("Service saved"), optionally with a way to take it back and one more thing to do. */
export interface Toast {
  id: number;
  text: string;
  undo?: ToastButton;
  action?: ToastButton;
}

/** A question asked before a destructive action, answered in the app's own dialog. */
export interface ConfirmRequest {
  message: string;
  confirmLabel: string;
  /** Red confirm button for destructive actions (the default); false for a plain primary button. */
  danger: boolean;
  cancelLabel: string;
  resolve: (ok: boolean) => void;
}

interface FeedbackState {
  toast: Toast | null;
  confirm: ConfirmRequest | null;
}

let state: FeedbackState = { toast: null, confirm: null };
const listeners = new Set<() => void>();
let nextId = 1;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Long enough to read and reach the Undo button. */
export const TOAST_MS = 6000;

function update(patch: Partial<FeedbackState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function useFeedback(): FeedbackState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

export function showToast(text: string, undo?: ToastButton, action?: ToastButton): void {
  clearTimeout(timer);
  update({ toast: { id: nextId++, text, undo, action } });
  timer = setTimeout(dismissToast, TOAST_MS);
}

export function dismissToast(): void {
  clearTimeout(timer);
  update({ toast: null });
}

/** Answers "no" to the open question, if any (the Android back button closes the dialog first). True if there was one. */
export function cancelConfirm(): boolean {
  if (!state.confirm) return false;
  state.confirm.resolve(false);
  return true;
}

/** Asks in the app's dialog; resolves true when the user confirms. */
export function confirmAction(message: string, labels: { confirm: string; cancel: string; danger?: boolean }): Promise<boolean> {
  state.confirm?.resolve(false);
  return new Promise((resolve) => {
    update({
      confirm: {
        message,
        confirmLabel: labels.confirm,
        cancelLabel: labels.cancel,
        danger: labels.danger ?? true,
        resolve: (ok) => {
          update({ confirm: null });
          resolve(ok);
        },
      },
    });
  });
}
