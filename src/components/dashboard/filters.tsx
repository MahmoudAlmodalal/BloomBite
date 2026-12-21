import type { FormEventHandler, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import styles from "./dashboard.module.css";

export type FilterFieldProps = {
  id: string;
  label: string;
  children: ReactNode;
};

export function FilterField({ id, label, children }: FilterFieldProps) {
  return (
    <div className={styles.filterField}>
      <label htmlFor={id} className={styles.filterLabel}>
        {label}
      </label>
      {children}
    </div>
  );
}

export type FilterBarProps = {
  ariaLabel?: string;
  onSubmit?: FormEventHandler<HTMLFormElement>;
  onReset?: () => void;
  applyLabel?: string;
  clearLabel?: string;
  summary?: ReactNode;
  showActions?: boolean;
  busy?: boolean;
  className?: string;
  children: ReactNode;
};

export function FilterBar({
  ariaLabel = "Filter results",
  onSubmit,
  onReset,
  applyLabel = "Apply",
  clearLabel = "Clear",
  summary,
  showActions = true,
  busy = false,
  className,
  children,
}: FilterBarProps) {
  return (
    <form
      role="search"
      aria-label={ariaLabel}
      className={[styles.filterBar, className].filter(Boolean).join(" ")}
      onSubmit={event => {
        event.preventDefault();
        onSubmit?.(event);
      }}
    >
      <div className={styles.filterFields}>{children}</div>
      {(showActions || summary) && (
        <div className={styles.filterFooter}>
          <div>{summary}</div>
          {showActions && (
            <div className={styles.filterActions}>
              {onReset && (
                <Button
                  variant="outline"
                  size="md"
                  width="content"
                  type="button"
                  disabled={busy}
                  onClick={onReset}
                >
                  {clearLabel}
                </Button>
              )}
              <Button
                variant="primary"
                size="md"
                width="content"
                type="submit"
                leadingIcon="Filter"
                loading={busy}
              >
                {applyLabel}
              </Button>
            </div>
          )}
        </div>
      )}
    </form>
  );
}
