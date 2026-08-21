import { RoleShell } from "@/components/layout/RoleShell";

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return <RoleShell role="TRUSTED_CONTACT">{children}</RoleShell>;
}
