import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, Spinner } from "@/components/ui";
import { ComplaintsList } from "./complaints-list";

export const metadata: Metadata = { title: "Complaints" };

export default function ComplaintsPage() {
  return (
    <Suspense
      fallback={
        <Card>
          <Spinner label="Loading complaints" />
        </Card>
      }
    >
      <ComplaintsList />
    </Suspense>
  );
}
