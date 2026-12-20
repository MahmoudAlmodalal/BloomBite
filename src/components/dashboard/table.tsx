import type { ReactNode } from "react";
import styles from "./dashboard.module.css";

export type DataTableColumn<T> = {
  key: string;
  header: ReactNode;
  mobileLabel?: string;
  cell: (row: T) => ReactNode;
  footer?: ReactNode;
  align?: "start" | "center" | "end";
  priority?: "primary" | "secondary";
  rowHeader?: boolean;
  dir?: "ltr" | "rtl";
};

export type DataTableProps<T> = {
  caption: ReactNode;
  regionLabel?: string;
  hideCaptionVisually?: boolean;
  columns: readonly DataTableColumn<T>[];
  rows: readonly T[];
  getRowKey: (row: T) => string | number;
  showFooter?: boolean;
  wide?: boolean;
  mobileStacked?: boolean;
  scrollHint?: string;
  emptyState?: ReactNode;
  className?: string;
};

function alignClass(align?: "start" | "center" | "end") {
  if (align === "center") return styles.cellAlignCenter;
  if (align === "end") return styles.cellAlignEnd;
  return styles.cellAlignStart;
}

export function DataTable<T>({
  caption,
  regionLabel,
  hideCaptionVisually = false,
  columns,
  rows,
  getRowKey,
  showFooter = false,
  wide = false,
  mobileStacked = false,
  scrollHint,
  emptyState,
  className,
}: DataTableProps<T>) {
  if (rows.length === 0 && emptyState) {
    return <>{emptyState}</>;
  }

  const label = regionLabel ?? (typeof caption === "string" ? caption : undefined);
  const tableClassName = [
    styles.table,
    wide && styles.tableWide,
    mobileStacked && !wide && styles.tableMobileStacked,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={[styles.tableContainer, className].filter(Boolean).join(" ")}>
      {wide && scrollHint && (
        <p className={styles.tableScrollHint}>{scrollHint}</p>
      )}
      <div
        className={styles.tableScroll}
        role="region"
        aria-label={label}
        tabIndex={0}
      >
        <table className={tableClassName}>
          <caption className={hideCaptionVisually ? styles.srOnly : styles.tableCaption}>
            {caption}
          </caption>
          <thead>
            <tr>
              {columns.map(col => (
                <th
                  key={col.key}
                  scope="col"
                  data-priority={col.priority ?? "primary"}
                  className={alignClass(col.align)}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={getRowKey(row)}>
                {columns.map(col => {
                  const dataLabel =
                    col.mobileLabel ?? (typeof col.header === "string" ? col.header : undefined);
                  const content = col.cell(row);
                  if (col.rowHeader) {
                    return (
                      <th
                        key={col.key}
                        scope="row"
                        dir={col.dir}
                        data-label={dataLabel}
                        data-priority={col.priority ?? "primary"}
                        className={alignClass(col.align)}
                      >
                        {content}
                      </th>
                    );
                  }
                  return (
                    <td
                      key={col.key}
                      dir={col.dir}
                      data-label={dataLabel}
                      data-priority={col.priority ?? "primary"}
                      className={alignClass(col.align)}
                    >
                      {content}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          {showFooter && (
            <tfoot>
              <tr>
                {columns.map((col, index) => {
                  if (col.rowHeader || index === 0) {
                    return (
                      <th
                        key={col.key}
                        scope="row"
                        className={alignClass(col.align)}
                      >
                        {col.footer ?? null}
                      </th>
                    );
                  }
                  return (
                    <td key={col.key} className={alignClass(col.align)}>
                      {col.footer ?? null}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
