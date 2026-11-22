/**
 * The only place icons are imported from (library: lucide-react).
 * Components use <Icon name="..." />, never lucide-react directly, so every
 * icon shares one size, stroke and naming scheme.
 * To add an icon: find it at https://lucide.dev/icons and add it to ICONS.
 */
import {
  Bell,
  ChartColumn,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsRight,
  CircleAlert,
  CircleCheck,
  CircleX,
  ClipboardList,
  GitCompareArrows,
  House,
  Info,
  LayoutDashboard,
  ListChecks,
  Package,
  PanelLeft,
  ScanLine,
  ScanQrCode,
  Search,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  UserRoundPlus,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";

export const ICONS = {
  // Brand
  brand: ListChecks,

  // Modules (match src/config/navigation.ts)
  dashboard: LayoutDashboard,
  households: UsersRound,
  duplicates: GitCompareArrows,
  rounds: Package,
  pickup: ScanLine,
  reports: ChartColumn,

  // Quick actions
  register: UserRoundPlus,
  scan: ScanQrCode,

  // App frame
  sidebar: PanelLeft,
  home: House,
  search: Search,
  notifications: Bell,
  chevronRight: ChevronRight,
  chevronDown: ChevronDown,
  close: X,

  // Actions
  chevronsRight: ChevronsRight,

  // Decoration
  sparkles: Sparkles,

  // Status and feedback
  check: Check,
  success: CircleCheck,
  warning: TriangleAlert,
  danger: CircleX,
  info: Info,
  alert: CircleAlert,
  secure: ShieldCheck,
  checklist: ClipboardList,
} as const satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

/** Shared sizes keep icons consistent across the app. */
const ICON_SIZES = {
  xs: 14,
  sm: 16,
  md: 20,
  lg: 24,
  xl: 32,
} as const;

export type IconSize = keyof typeof ICON_SIZES;

interface IconProps {
  name: IconName;
  size?: IconSize;
  className?: string;
  /** Give a label only when the icon carries meaning on its own. */
  label?: string;
}

export function Icon({ name, size = "md", className, label }: IconProps) {
  const Component = ICONS[name];
  const px = ICON_SIZES[size];
  return (
    <Component
      width={px}
      height={px}
      strokeWidth={1.75}
      className={className}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? "img" : undefined}
      focusable="false"
    />
  );
}
