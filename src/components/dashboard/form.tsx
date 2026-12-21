import type { FormEventHandler, ReactNode } from "react";
import { Icon } from "@/components/ui/icon";
import styles from "./dashboard.module.css";

export type FormCardProps = {
  title: string;
  description?: string;
  notice?: ReactNode;
  actions?: ReactNode;
  onSubmit?: FormEventHandler<HTMLFormElement>;
  noValidate?: boolean;
  busy?: boolean;
  className?: string;
  children: ReactNode;
};

export function FormCard({
  title,
  description,
  notice,
  actions,
  onSubmit,
  noValidate = true,
  busy = false,
  className,
  children,
}: FormCardProps) {
  return (
    <form
      noValidate={noValidate}
      aria-busy={busy || undefined}
      className={[styles.surfaceCard, className].filter(Boolean).join(" ")}
      onSubmit={onSubmit}
    >
      <div className={styles.cardHeader}>
        <h2 className={styles.cardTitle}>{title}</h2>
        {description && <p className={styles.cardDescription}>{description}</p>}
      </div>
      {notice}
      <fieldset className={styles.formFieldset} disabled={busy}>
        <div className={styles.formGrid}>{children}</div>
        {actions && <div className={styles.formActions}>{actions}</div>}
      </fieldset>
    </form>
  );
}

export type FormFieldControlProps = {
  id: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
  required?: boolean;
};

export type FormFieldProps = {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  span?: "default" | "full";
  className?: string;
  children: (controlProps: FormFieldControlProps) => ReactNode;
};

export function FormField({
  id,
  label,
  hint,
  error,
  required = false,
  span = "default",
  className,
  children,
}: FormFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div
      className={[
        styles.formField,
        span === "full" && styles.detailItemFull,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <label htmlFor={id} className={styles.formLabel}>
        {label}
        {required && (
          <span className={styles.requiredMark} aria-hidden="true">
            *
          </span>
        )}
      </label>
      <div className={styles.formControl}>
        {children({
          id,
          "aria-invalid": error ? true : undefined,
          "aria-describedby": describedBy,
          required: required || undefined,
        })}
      </div>
      {hint && (
        <p id={hintId} className={styles.fieldHint}>
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className={styles.fieldError}>
          <Icon name="Alert" size="sm" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
