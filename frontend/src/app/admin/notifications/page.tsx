import { NotificationCenter } from "@/components/domain/NotificationCenter";

export default function AdminNotificationsPage() {
  return <NotificationCenter alertHrefPrefix="/admin" />;
}
