import React from "react";
import { Spot } from "./Art.jsx";
import { useGlide } from "../../hooks/useGlide.js";
import { swap } from "../../lib/swap.js";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  children,
}) {
  // Compact title row: the page name, its tabs, its actions. The old hero
  // (eyebrow + slogan + paragraph) took a third of the screen on every page;
  // the slogan now only shows as a tooltip on the name.
  return (
    <header className="page-title-row page-heading">
      <div className="page-heading-copy"><h1>{eyebrow || title}</h1>{description&&<p>{description}</p>}</div>
      <div className="page-heading-controls">{children}{actions && <div className="page-title-actions">{actions}</div>}</div>
    </header>
  );
}

// Intrinsic-width tabs wrap safely. Arrow, Home and End keys move focus. With `inPlace` the page does not fade as a whole,
// for a view that stays and moves its own parts.
export function SegmentedTabs({ items, value, onChange, label, className = "", inPlace }) {
  const change = inPlace ? (f) => f() : swap;
  const index = Math.max(0, items.findIndex((item) => item.key === value)), glide = useGlide(value);
  function onKey(event) {
    if (!["ArrowRight","ArrowLeft","Home","End"].includes(event.key)) return;
    event.preventDefault();
    const step = event.key === "ArrowRight" ? 1 : -1;
    const next = items[event.key==="Home"?0:event.key==="End"?items.length-1:(index + step + items.length) % items.length];
    change(()=>onChange(next.key));
    const control=event.currentTarget;
    requestAnimationFrame(() => control.querySelector('[aria-selected="true"]')?.focus());
  }
  return (
    <div
      {...glide}
      className={"product-tabs tab-strip " + className}
      role="tablist"
      aria-label={label}
      onKeyDown={onKey}
    >
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="tab"
          aria-selected={value === item.key}
          tabIndex={value === item.key ? 0 : -1}
          className={(value === item.key ? "active " : "") + (item.tone ? "tone-" + item.tone : "")}
          title={item.detail || undefined}
          onClick={() => { if (item.key !== value) change(() => onChange(item.key)); }}
        >
          {item.icon && <span className="seg-icon" aria-hidden>{item.icon}</span>}
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  );
}

export function MetricCard({ label, value, detail, tone = "neutral" }) {
  return (
    <article className={"product-metric tone-" + tone}>
      <span>{label}</span>
      <strong>{value}</strong>
      {detail && <small>{detail}</small>}
    </article>
  );
}

export function EmptyState({ title, detail, action }) {
  return (
    <Spot name="bars" title={title} action={action}>{detail}</Spot>
  );
}

export function SectionHeading({ title, detail, action }) {
  return (
    <div className="product-section-heading">
      <div>
        <h2>{title}</h2>
        {detail && <p>{detail}</p>}
      </div>
      {action}
    </div>
  );
}
