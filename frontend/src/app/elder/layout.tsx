import { RoleShell } from "@/components/layout/RoleShell";
import { SageReminderAudio } from "@/components/domain/SageReminderAudio";

export default function ElderLayout({ children }: { children: React.ReactNode }) {
  return <RoleShell role="ELDER"><SageReminderAudio />{children}</RoleShell>;
}
