"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui/icon";
import styles from "./dashboard.module.css";

export type DashboardNavItem = {
  id: string;
  label: string;
  href: string;
  icon?: IconName;
  active?: boolean;
  badge?: string | number;
  onClick?: () => void;
};

export type DashboardShellProps = {
  brand?: string;
  brandHref?: string;
  workspaceLabel?: string;
  title: string;
  subtitle?: string;
  navItems?: readonly DashboardNavItem[];
  navLabel?: string;
  openMenuLabel?: string;
  closeMenuLabel?: string;
  skipLinkLabel?: string;
  headerActions?: ReactNode;
  pageActions?: ReactNode;
  lang?: "ar" | "en";
  dir?: "rtl" | "ltr";
  theme?: "light" | "dark";
  className?: string;
  children: ReactNode;
};

function NavList({
  items,
  label,
  onNavigate,
}: {
  items: readonly DashboardNavItem[];
  label: string;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label={label}>
      <ul className={styles.navList}>
        {items.map(item => (
          <li key={item.id}>
            <a
              className={styles.navLink}
              href={item.href}
              aria-current={item.active ? "page" : undefined}
              onClick={event => {
                if (item.onClick) {
                  event.preventDefault();
                  item.onClick();
                }
                onNavigate?.();
              }}
            >
              <span className={styles.navLinkStart}>
                {item.icon && <Icon name={item.icon} size="md" />}
                <span>{item.label}</span>
              </span>
              {item.badge !== undefined && (
                <span className={styles.navBadge}>{item.badge}</span>
              )}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function DashboardShell({
  brand = "BloomBite",
  brandHref = "/",
  workspaceLabel,
  title,
  subtitle,
  navItems,
  navLabel = "Dashboard navigation",
  openMenuLabel = "Open navigation menu",
  closeMenuLabel = "Close navigation menu",
  skipLinkLabel = "Skip to main content",
  headerActions,
  pageActions,
  lang,
  dir,
  theme,
  className,
  children,
}: DashboardShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const drawerId = useId();
  const hasNav = Boolean(navItems && navItems.length > 0);

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    queueMicrotask(() => {
      menuButtonRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    closeButtonRef.current?.focus();
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeDrawer();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [drawerOpen, closeDrawer]);

  return (
    <div
      className={[styles.shell, className].filter(Boolean).join(" ")}
      lang={lang}
      dir={dir}
      data-theme={theme}
    >
      <a className={styles.skipLink} href="#bb-dashboard-main">
        {skipLinkLabel}
      </a>
      <header className={styles.topbar}>
        <div className={styles.topbarStart}>
          {hasNav && (
            <button
              ref={menuButtonRef}
              type="button"
              className={[styles.iconButton, styles.menuToggle].join(" ")}
              aria-label={openMenuLabel}
              aria-expanded={drawerOpen}
              aria-controls={drawerId}
              onClick={() => setDrawerOpen(true)}
            >
              <Icon name="Menu" size="md" />
            </button>
          )}
          <div className={styles.brandGroup}>
            <a className={styles.brandLink} href={brandHref}>
              {brand}
            </a>
            {workspaceLabel && (
              <span className={styles.workspaceTag}>{workspaceLabel}</span>
            )}
          </div>
        </div>
        {headerActions && <div className={styles.topbarActions}>{headerActions}</div>}
      </header>

      <div
        className={[styles.bodyFrame, hasNav && styles.bodyFrameWithSidebar]
          .filter(Boolean)
          .join(" ")}
      >
        {hasNav && navItems && (
          <aside className={styles.sidebarDesktop}>
            <NavList items={navItems} label={navLabel} />
          </aside>
        )}

        {hasNav && navItems && drawerOpen && (
          <div
            className={styles.drawerBackdrop}
            role="presentation"
            onClick={event => {
              if (event.target === event.currentTarget) closeDrawer();
            }}
          >
            <div
              id={drawerId}
              className={styles.drawerPanel}
              role="dialog"
              aria-modal="true"
              aria-label={navLabel}
            >
              <div className={styles.drawerHeader}>
                <span className={styles.brandLink}>{brand}</span>
                <button
                  ref={closeButtonRef}
                  type="button"
                  className={styles.iconButton}
                  aria-label={closeMenuLabel}
                  onClick={closeDrawer}
                >
                  <Icon name="X" size="md" />
                </button>
              </div>
              <NavList items={navItems} label={navLabel} onNavigate={closeDrawer} />
            </div>
          </div>
        )}

        <main
          id="bb-dashboard-main"
          className={[styles.main, hasNav && styles.mainWithSidebar]
            .filter(Boolean)
            .join(" ")}
          tabIndex={-1}
        >
          <div className={styles.pageHeader}>
            <div className={styles.pageHeaderCopy}>
              <h1 className={styles.pageTitle}>{title}</h1>
              {subtitle && <p className={styles.pageSubtitle}>{subtitle}</p>}
            </div>
            {pageActions && <div className={styles.pageActions}>{pageActions}</div>}
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
