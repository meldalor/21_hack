import { ChevronRight, Folder, FolderOpen } from "lucide-react";
import type { ReactNode } from "react";

interface Props {
  title: string;
  initiallyOpen?: boolean;
  children: ReactNode;
}

export function QueueFolder({ title, initiallyOpen, children }: Props) {
  return (
    <details open={initiallyOpen} className="group/folder rounded-xl border border-[var(--kzn-border)] bg-white">
      <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-xl px-3 py-3 text-sm font-semibold text-[var(--kzn-navy)] hover:bg-[var(--kzn-secondary-bg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--kzn-blue)] group-open/folder:rounded-b-none group-open/folder:bg-[var(--kzn-secondary-bg)] sm:px-4 sm:text-base [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--kzn-blue)] group-open/folder:rotate-90" />
        <Folder aria-hidden="true" className="h-5 w-5 shrink-0 text-[var(--kzn-blue)] group-open/folder:hidden" />
        <FolderOpen aria-hidden="true" className="hidden h-5 w-5 shrink-0 text-[var(--kzn-blue)] group-open/folder:block" />
        <span className="min-w-0 wrap-break-word">{title}</span>
      </summary>
      <div className="space-y-3 rounded-b-xl border-t border-[var(--kzn-border)] bg-[var(--kzn-bg)] p-2.5 sm:p-4">
        {children}
      </div>
    </details>
  );
}
