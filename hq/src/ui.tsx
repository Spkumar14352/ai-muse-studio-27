import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";

export type Tone = "good" | "warn" | "bad" | "idle";

export function Card({ icon, title, sub, right, className, children }: { icon: IconName; title: string; sub?: ReactNode; right?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`card ${className ?? ""}`}>
      <header><div><h2><Icon name={icon} size={16} />{title}</h2>{sub && <span className="muted small">{sub}</span>}</div>{right}</header>
      {children}
    </section>
  );
}

/** Coloured square with a white icon, used for products and platforms. */
export function Mark({ icon, color, size = 38 }: { icon: IconName; color: string; size?: number }) {
  return <span className="mark" style={{ background: color, width: size, height: size }}><Icon name={icon} size={Math.round(size * .48)} /></span>;
}

const TONE_ICON: Record<Tone, IconName> = { good: "check", warn: "warning", bad: "warning", idle: "clock" };
/** Status is never colour alone: icon and words carry it too. */
export function Status({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`badge ${tone === "idle" ? "" : tone}`}><Icon name={TONE_ICON[tone]} size={12} />{children}</span>;
}

export function Skeleton() {
  return (
    <div className="grid" role="status" aria-label="Loading">
      <div className="skel" /><div className="lead"><div className="skel tall" /><div className="skel tall" /></div>
    </div>
  );
}
