import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui/icon";
import styles from "./dashboard.module.css";

export type StatusTone = "neutral" | "brand" | "success" | "warning" | "error" | "info";

export type StatusBadgeProps = {
  tone?: StatusTone;
  icon?: IconName;
  className?: string;
  children: ReactNode;
};

export function StatusBadge({
  tone = "neutral",
  icon,
  className,
  children,
}: StatusBadgeProps) {
  return (
    <span
      className={[styles.badge, className].filter(Boolean).join(" ")}
      data-tone={tone}
    >
      {icon && <Icon name={icon} size="xs" />}
      {children}
    </span>
  );
}

export type MoneyProps = {
  value: string | null | undefined;
  currency?: string;
  fallback?: ReactNode;
  size?: "sm" | "md" | "lg";
  className?: string;
};

export function Money({
  value,
  currency,
  fallback = null,
  size = "sm",
  className,
}: MoneyProps) {
  if (value === null || value === undefined || value === "") {
    return <>{fallback}</>;
  }
  return (
    <span
      dir="ltr"
      data-size={size}
      className={[styles.money, className].filter(Boolean).join(" ")}
    >
      {currency ? `${value} ${currency}` : value}
    </span>
  );
}

export type LtrValueProps = {
  mono?: boolean;
  className?: string;
  children: ReactNode;
};

export function LtrValue({ mono = false, className, children }: LtrValueProps) {
  return (
    <span
      dir="ltr"
      className={[styles.ltrValue, mono && styles.mono, className]
        .filter(Boolean)
        .join(" ")}
    >
      {children}
    </span>
  );
}

export type DetailItem = {
  key: string;
  label: ReactNode;
  value: ReactNode;
  span?: "default" | "full";
};

export type DetailGridProps = {
  title?: string;
  description?: string;
  items: readonly DetailItem[];
  columns?: 2 | 3;
  className?: string;
};

export function DetailGrid({
  title,
  description,
  items,
  columns = 3,
  className,
}: DetailGridProps) {
  return (
    <section className={[styles.surfaceCard, className].filter(Boolean).join(" ")}>
      {(title || description) && (
        <div className={styles.cardHeader}>
          {title && <h2 className={styles.cardTitle}>{title}</h2>}
          {description && <p className={styles.cardDescription}>{description}</p>}
        </div>
      )}
      <dl
        className={[styles.detailGrid, columns === 3 && styles.detailGridThree]
          .filter(Boolean)
          .join(" ")}
      >
        {items.map(item => (
          <div
            key={item.key}
            className={[
              styles.detailItem,
              item.span === "full" && styles.detailItemFull,
            ]
              .filter(Boolean)
              .join(" ")}
          >
            <dt className={styles.detailTerm}>{item.label}</dt>
            <dd className={styles.detailValue}>{item.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
