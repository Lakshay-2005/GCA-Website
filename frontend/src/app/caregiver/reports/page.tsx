"use client";

import { useSearchParams } from "next/navigation";
import { ReportsWorkspace } from "@/components/domain/ReportsWorkspace";

/** Caregiver reports: generate and open reports for linked elders. */
export default function CaregiverReportsPage() {
  const searchParams = useSearchParams();
  return <ReportsWorkspace initialElderId={searchParams.get("elderId") ?? ""} audience="caregiver" />;
}
