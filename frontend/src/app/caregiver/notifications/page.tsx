import { NotificationCenter } from "@/components/domain/NotificationCenter";

export default function CaregiverNotificationsPage() {
  return <NotificationCenter alertPath="/caregiver/alerts/:id" />;
}
