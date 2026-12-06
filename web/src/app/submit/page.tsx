import type { Metadata } from "next";
import { PageSuspense } from "@/components/page-suspense";
import { SubmitForm } from "./submit-form";

export const metadata: Metadata = { title: "Submit Complaint" };

export default function SubmitPage() {
  return (
    <PageSuspense label="Loading form">
      <SubmitForm />
    </PageSuspense>
  );
}
