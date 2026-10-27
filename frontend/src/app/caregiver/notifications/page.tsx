import { NotificationCenter } from "@/components/domain/NotificationCenter";

export default function CaregiverNotificationsPage() {
  return <NotificationCenter alertHrefPrefix="/caregiver/alerts" />;
}
