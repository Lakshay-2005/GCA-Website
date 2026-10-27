import { RoleShell } from "@/components/layout/RoleShell";

export default function ElderLayout({ children }: { children: React.ReactNode }) {
  return <RoleShell role="ELDER">{children}</RoleShell>;
}
