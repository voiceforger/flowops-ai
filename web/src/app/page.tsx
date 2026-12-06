import type { Metadata } from "next";
import { PageSuspense } from "@/components/page-suspense";
import { DashboardView } from "./dashboard-view";

export const metadata: Metadata = { title: "Dashboard" };

export default function DashboardPage() {
  return (
    <PageSuspense label="Loading dashboard">
      <DashboardView />
    </PageSuspense>
  );
}
