import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, Spinner } from "@/components/ui";
import { ComplaintDetail } from "./complaint-detail";

export const metadata: Metadata = { title: "Complaint" };

export default function ComplaintPage() {
  return (
    <Suspense
      fallback={
        <Card>
          <Spinner label="Loading complaint" />
        </Card>
      }
    >
      <ComplaintDetail />
    </Suspense>
  );
}
