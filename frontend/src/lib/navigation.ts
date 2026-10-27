import {
  Activity,
  Bell,
  Cpu,
  FileText,
  Fingerprint,
  Home,
  LayoutDashboard,
  Link2,
  Mic,
  Pill,
  ShieldAlert,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { UserRole } from "@/types/api";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

/** Role-based navigation (docs/12 §21, docs/11 §5-6). Users never see options unrelated to their role. */
export const NAV_ITEMS: Record<UserRole, NavItem[]> = {
  ELDER: [
    { href: "/elder", label: "Home", icon: Home },
    { href: "/elder/health", label: "Health", icon: Activity },
    { href: "/elder/medications", label: "Medicine", icon: Pill },
    { href: "/elder/voice", label: "Voice", icon: Mic },
    { href: "/elder/emergency", label: "Help", icon: ShieldAlert },
  ],
  CAREGIVER: [
    { href: "/caregiver", label: "Dashboard", icon: LayoutDashboard },
    { href: "/caregiver/elders", label: "Elders", icon: Users },
    { href: "/caregiver/alerts", label: "Alerts", icon: Bell },
    { href: "/caregiver/reports", label: "Reports", icon: FileText },
    { href: "/caregiver/devices", label: "Devices", icon: Cpu },
  ],
  TRUSTED_CONTACT: [
    { href: "/contact", label: "Dashboard", icon: LayoutDashboard },
    { href: "/contact/reports", label: "Reports", icon: FileText },
    { href: "/contact/notifications", label: "Notifications", icon: Bell },
  ],
  ADMIN: [
    { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
    { href: "/admin/users", label: "Users", icon: Users },
    { href: "/admin/relationships", label: "Relationships", icon: Link2 },
    { href: "/admin/devices", label: "Devices", icon: Cpu },
    { href: "/admin/audit-logs", label: "Audit Logs", icon: Fingerprint },
  ],
};

/** Root items (a role's home) match only exactly; other items also match their sub-pages. */
export function isNavActive(pathname: string, href: string, isRoot: boolean): boolean {
  return pathname === href || (!isRoot && pathname.startsWith(`${href}/`));
}
