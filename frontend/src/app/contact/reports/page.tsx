"use client";

import { ReportsWorkspace } from "@/components/domain/ReportsWorkspace";

/** Trusted-contact reports: only the categories the elder has shared (enforced by the backend). */
export default function ContactReportsPage() {
  return <ReportsWorkspace audience="contact" />;
}
