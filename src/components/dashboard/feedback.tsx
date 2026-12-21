import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Icon, type IconName } from "@/components/ui/icon";
import { LtrValue } from "./detail";
import styles from "./dashboard.module.css";

export type LoadingStateProps = {
  label?: string;
  rows?: number;
  className?: string;
};

export function LoadingState({
  label = "Loading…",
  rows = 3,
  className,
}: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={[styles.loadingState, className].filter(Boolean).join(" ")}
    >
      <div className={styles.loadingHeader}>
        <Icon name="Loader" size="md" className={styles.spinner} />
        <span>{label}</span>
      </div>
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          aria-hidden="true"
          className={[
            styles.skeletonRow,
            index === rows - 1 && styles.skeletonRowShort,
          ]
            .filter(Boolean)
            .join(" ")}
        />
      ))}
    </div>
  );
}

export type EmptyStateProps = {
  title: string;
  description?: string;
  icon?: IconName;
  action?: ReactNode;
  className?: string;
};

export function EmptyState({
  title,
  description,
  icon = "Search",
  action,
  className,
}: EmptyStateProps) {
  return (
    <section className={[styles.stateCard, className].filter(Boolean).join(" ")}>
      <div className={styles.stateIconCircle}>
        <Icon name={icon} size="lg" />
      </div>
      <h2 className={styles.stateTitle}>{title}</h2>
      {description && <p className={styles.stateDescription}>{description}</p>}
      {action && <div className={styles.stateActions}>{action}</div>}
    </section>
  );
}

export type AccessDeniedStateProps = {
  title: string;
  description?: string;
  code?: string;
  action?: ReactNode;
  className?: string;
};

export function AccessDeniedState({
  title,
  description,
  code,
  action,
  className,
}: AccessDeniedStateProps) {
  return (
    <section
      role="alert"
      className={[styles.stateCard, className].filter(Boolean).join(" ")}
    >
      <div className={styles.stateIconCircle} data-tone="error">
        <Icon name="Lock" size="lg" />
      </div>
      <h2 className={styles.stateTitle}>{title}</h2>
      {code && (
        <p className={styles.stateDescription}>
          <LtrValue mono>{code}</LtrValue>
        </p>
      )}
      {description && <p className={styles.stateDescription}>{description}</p>}
      {action && <div className={styles.stateActions}>{action}</div>}
    </section>
  );
}

export type ErrorRetryStateProps = {
  title: string;
  description?: string;
  errorCode?: string;
  retryLabel?: string;
  retrying?: boolean;
  onRetry?: () => void;
  secondaryAction?: ReactNode;
  className?: string;
};

export function ErrorRetryState({
  title,
  description,
  errorCode,
  retryLabel = "Retry",
  retrying = false,
  onRetry,
  secondaryAction,
  className,
}: ErrorRetryStateProps) {
  return (
    <section
      role="alert"
      className={[styles.stateCard, className].filter(Boolean).join(" ")}
    >
      <div className={styles.stateIconCircle} data-tone="error">
        <Icon name="Alert" size="lg" />
      </div>
      <h2 className={styles.stateTitle}>{title}</h2>
      {errorCode && (
        <p className={styles.stateDescription}>
          <LtrValue mono>{errorCode}</LtrValue>
        </p>
      )}
      {description && <p className={styles.stateDescription}>{description}</p>}
      {(onRetry || secondaryAction) && (
        <div className={styles.stateActions}>
          {onRetry && (
            <Button
              variant="secondary"
              size="md"
              width="content"
              type="button"
              loading={retrying}
              onClick={onRetry}
            >
              {retryLabel}
            </Button>
          )}
          {secondaryAction}
        </div>
      )}
    </section>
  );
}

export type NoticeTone = "info" | "success" | "warning" | "error";

const bannerIcons: Record<NoticeTone, IconName> = {
  info: "Info",
  success: "CircleCheck",
  warning: "Alert",
  error: "Alert",
};

export type NoticeBannerProps = {
  tone?: NoticeTone;
  title?: string;
  role?: "status" | "alert";
  action?: ReactNode;
  className?: string;
  children: ReactNode;
};

export function NoticeBanner({
  tone = "info",
  title,
  role,
  action,
  className,
  children,
}: NoticeBannerProps) {
  const effectiveRole = role ?? (tone === "error" ? "alert" : "status");
  return (
    <div
      role={effectiveRole}
      data-tone={tone}
      className={[styles.banner, className].filter(Boolean).join(" ")}
    >
      <div className={styles.bannerBody}>
        <Icon name={bannerIcons[tone]} size="md" />
        <div className={styles.bannerCopy}>
          {title && <p className={styles.bannerTitle}>{title}</p>}
          <div className={styles.bannerDescription}>{children}</div>
        </div>
      </div>
      {action && <div className={styles.bannerAction}>{action}</div>}
    </div>
  );
}

export type ConflictBannerProps = {
  title: string;
  description?: string;
  actionLabel?: string;
  busy?: boolean;
  onAction?: () => void;
  className?: string;
};

export function ConflictBanner({
  title,
  description,
  actionLabel,
  busy = false,
  onAction,
  className,
}: ConflictBannerProps) {
  return (
    <NoticeBanner
      tone="warning"
      role="alert"
      title={title}
      className={className}
      action={
        onAction && actionLabel ? (
          <Button
            variant="outline"
            size="md"
            width="content"
            type="button"
            loading={busy}
            onClick={onAction}
          >
            {actionLabel}
          </Button>
        ) : undefined
      }
    >
      {description}
    </NoticeBanner>
  );
}
