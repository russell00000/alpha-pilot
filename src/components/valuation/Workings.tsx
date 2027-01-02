import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Collapsed-by-default container for the evidence behind a number.
 *
 * The valuation page used to present its reasoning at the same weight as its
 * conclusion: leave-one-out peer trials, the screened peer list, fiscal
 * alignment notes and four separate pictures of the same range, all expanded,
 * above the plain-English summary. That is the shape of a research note, not
 * of a product, and it buried the answer the reader came for.
 *
 * Nothing here is removed -- the rigour is the reason to trust the number, and
 * a reader who wants it should find all of it. It is ranked instead: the
 * conclusion leads, the workings are one click away.
 *
 * Rendered as a real <button> with aria-expanded and a labelled region, so it
 * is operable from the keyboard and announced as a disclosure.
 */
export default function Workings({
  title,
  subtitle,
  children,
  defaultOpen = false,
  id,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  defaultOpen?: boolean;
  id: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = `workings-${id}`;
  return (
    <section className="rounded-xl border border-border/60 bg-card/40">
      <h3>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={panelId}
          className="flex w-full items-center justify-between gap-4 rounded-xl px-5 py-4 text-left transition-colors hover:bg-surface-hover/40"
        >
          <span>
            <span className="text-sm font-semibold text-foreground">{title}</span>
            {subtitle && <span className="mt-0.5 block text-xs text-muted-foreground">{subtitle}</span>}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200", open && "rotate-180")}
          />
        </button>
      </h3>
      {open && (
        <div id={panelId} className="space-y-5 border-t border-border/60 px-5 py-5">
          {children}
        </div>
      )}
    </section>
  );
}
