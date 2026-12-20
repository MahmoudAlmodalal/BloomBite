"use client";

import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import styles from "./dashboard.module.css";

export type ConfirmDialogProps = {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  closeAriaLabel?: string;
  variant?: "primary" | "destructive";
  busy?: boolean;
  role?: "dialog" | "alertdialog";
  returnFocusRef?: RefObject<HTMLElement | null>;
  onConfirm: () => void;
  onClose: () => void;
  children?: ReactNode;
};

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  closeAriaLabel = "Close dialog",
  variant = "primary",
  busy = false,
  role = "dialog",
  returnFocusRef,
  onConfirm,
  onClose,
  children,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !wasOpenRef.current) {
      wasOpenRef.current = true;
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (!dialog.open) dialog.showModal();
      const target =
        variant === "destructive" ? cancelButtonRef.current : confirmButtonRef.current;
      target?.focus();
    } else if (!open && wasOpenRef.current) {
      wasOpenRef.current = false;
      if (dialog.open) dialog.close();
      const restoreTarget = returnFocusRef?.current ?? previousFocusRef.current;
      previousFocusRef.current = null;
      queueMicrotask(() => {
        restoreTarget?.focus();
      });
    }
  }, [open, variant, returnFocusRef]);

  useEffect(() => {
    const explicitReturn = returnFocusRef;
    return () => {
      if (wasOpenRef.current) {
        const restoreTarget = explicitReturn?.current ?? previousFocusRef.current;
        queueMicrotask(() => restoreTarget?.focus());
      }
    };
  }, [returnFocusRef]);

  function handleKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      if (!busy) onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const focusables = Array.from(
      dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
    ).filter(el => el.getClientRects().length > 0);
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !dialog.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      role={role}
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
      className={styles.dialog}
      onCancel={event => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onKeyDown={handleKeyDown}
      onClick={event => {
        if (!busy && event.target === dialogRef.current) onClose();
      }}
    >
      <div className={styles.dialogBody}>
        <div className={styles.dialogHeader}>
          <h2 id={titleId} className={styles.dialogTitle}>
            {title}
          </h2>
          <button
            type="button"
            className={styles.iconButton}
            aria-label={closeAriaLabel}
            disabled={busy}
            onClick={onClose}
          >
            <Icon name="X" size="md" />
          </button>
        </div>
        <p id={descId} className={styles.dialogDescription}>
          {description}
        </p>
        {children}
        <div className={styles.dialogActions}>
          <Button
            ref={cancelButtonRef}
            variant="outline"
            size="md"
            width="content"
            type="button"
            disabled={busy}
            onClick={onClose}
          >
            {cancelLabel}
          </Button>
          <Button
            ref={confirmButtonRef}
            variant={variant}
            size="md"
            width="content"
            type="button"
            loading={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
