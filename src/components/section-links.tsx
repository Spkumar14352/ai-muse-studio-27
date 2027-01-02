import { Link } from "@tanstack/react-router";

/** Links between pages that share one menu item. */
export function SectionLinks({ items }: { items: { to: string; label: string }[] }) {
  return (
    <nav aria-label="Related tools" className="flex flex-wrap gap-2">
      {items.map((i) => (
        <Link
          key={i.to}
          to={i.to}
          activeOptions={{ exact: true }}
          activeProps={{ className: "gradient-primary text-white border-transparent" }}
          inactiveProps={{ className: "text-muted-foreground hover:text-foreground border-border" }}
          className="rounded-full border px-4 py-2 text-sm font-medium"
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

export const TEXT_TOOLS = [
  { to: "/captions", label: "Captions" },
  { to: "/seo", label: "SEO Package" },
  { to: "/repurpose", label: "Repurpose" },
];
export const VIDEO_TOOLS = [
  { to: "/videos", label: "Projects" },
  { to: "/create", label: "AI Studio" },
];
