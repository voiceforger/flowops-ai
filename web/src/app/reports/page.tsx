import type { Metadata } from "next";
import { PageSuspense } from "@/components/page-suspense";
import { ReportsView } from "./reports-view";

export const metadata: Metadata = { title: "Reports" };

export default function ReportsPage() {
  return (
    <PageSuspense label="Loading reports">
      <ReportsView />
    </PageSuspense>
  );
}
