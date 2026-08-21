import { RoleShell } from "@/components/layout/RoleShell";

export default function CaregiverLayout({ children }: { children: React.ReactNode }) {
  return <RoleShell role="CAREGIVER">{children}</RoleShell>;
}
