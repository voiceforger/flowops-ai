import type { Metadata } from "next";
import { PageSuspense } from "@/components/page-suspense";
import { SettingsView } from "./settings-view";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <PageSuspense label="Loading settings">
      <SettingsView />
    </PageSuspense>
  );
}
