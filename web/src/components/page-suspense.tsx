import { Suspense, type ReactNode } from "react";
import { Card, Spinner } from "./ui";

/** Client views read the clock and URL at runtime; this boundary lets the shell prerender around them. */
export function PageSuspense({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <Card>
          <Spinner label={label} />
        </Card>
      }
    >
      {children}
    </Suspense>
  );
}
