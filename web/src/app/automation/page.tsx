import type { Metadata } from "next";
import { PageSuspense } from "@/components/page-suspense";
import { AutomationView } from "./automation-view";

export const metadata: Metadata = { title: "Automation Status" };

export default function AutomationPage() {
  return (
    <PageSuspense label="Loading automation status">
      <AutomationView />
    </PageSuspense>
  );
}
