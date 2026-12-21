export {
  DashboardShell,
  type DashboardNavItem,
  type DashboardShellProps,
} from "./shell";

export {
  DataTable,
  type DataTableColumn,
  type DataTableProps,
} from "./table";

export {
  FilterBar,
  FilterField,
  type FilterBarProps,
  type FilterFieldProps,
} from "./filters";

export {
  DetailGrid,
  LtrValue,
  Money,
  StatusBadge,
  type DetailGridProps,
  type DetailItem,
  type LtrValueProps,
  type MoneyProps,
  type StatusBadgeProps,
  type StatusTone,
} from "./detail";

export {
  FormCard,
  FormField,
  type FormCardProps,
  type FormFieldControlProps,
  type FormFieldProps,
} from "./form";

export {
  ConfirmDialog,
  type ConfirmDialogProps,
} from "./dialog";

export {
  AccessDeniedState,
  ConflictBanner,
  EmptyState,
  ErrorRetryState,
  LoadingState,
  NoticeBanner,
  type AccessDeniedStateProps,
  type ConflictBannerProps,
  type EmptyStateProps,
  type ErrorRetryStateProps,
  type LoadingStateProps,
  type NoticeBannerProps,
  type NoticeTone,
} from "./feedback";

export {
  AdminShell,
  useAdminShell,
  type AdminShellContextValue,
} from "./admin-shell";

export { AdminOverview } from "./admin-overview";

export {
  WorkspaceOverview,
  WorkspaceShell,
  useWorkspaceShell,
  type WorkspaceShellContextValue,
} from "./workspace-shell";

export {
  PlatformMfaCard,
  WorkspaceSwitcher,
  memberRoleText,
  workspaceGrantLabel,
} from "./workspace-controls";

export {
  buildDashboardSectionHref,
  dashboardPathFromLocation,
  isDashboardRoute,
  resolveDashboardReturnTo,
} from "./paths";

export {
  broadcastWorkspaceSwitch,
  enrollDashboardMfa,
  logoutDashboardSession,
  readAdminOverview,
  readDashboardSession,
  readDashboardWorkspace,
  readStaffRestaurant,
  readStaffRestaurants,
  selectDashboardWorkspace,
  verifyDashboardMfa,
  type AdminCapabilities,
  type AdminOverview as AdminOverviewData,
  type AdminSection,
  type DashboardGrant,
  type DashboardSession,
  type DashboardWorkspaceScope,
  type StaffRestaurantDetail,
  type StaffRestaurantOwner,
  type StaffRestaurantQueue,
  type StaffRestaurantQueueItem,
  type StaffRestaurantState,
  type StaffRestaurantWarning,
} from "./api";

export { RestaurantsQueue } from "./restaurants-queue";
export { RestaurantDetail } from "./restaurant-detail";
