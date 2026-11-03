import { NotificationCenter } from "@/components/domain/NotificationCenter";

export default function ContactNotificationsPage() {
  return <NotificationCenter alertPath="/contact/alerts/:id" />;
}
