import { useEffect, useRef, useState, type ReactNode } from "react";

/** A button that opens a panel below it; closes on outside click and Escape. */
export function Dropdown({
  label,
  className,
  disabled,
  children,
}: {
  label: ReactNode;
  className?: string;
  disabled?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("pointerdown", outside, true);
    addEventListener("keydown", escape);
    return () => {
      removeEventListener("pointerdown", outside, true);
      removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div className="dropdown" ref={root}>
      <button className={className} disabled={disabled} aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
      </button>
      {open && !disabled && <div className="panel">{children(() => setOpen(false))}</div>}
    </div>
  );
}

export type Item =
  | { label: string; run: () => void; keys?: string; disabled?: boolean; checked?: boolean }
  | { heading: string }
  | "line";

export function Menu({ label, items }: { label: string; items: Item[] }) {
  return (
    <Dropdown label={label} className="menu-button">
      {(close) => (
        <div className="menu" role="menu">
          {items.map((item, i) => {
            if (item === "line") return <hr key={i} />;
            if ("heading" in item) return <div className="heading" key={i}>{item.heading}</div>;
            return (
              <button
                key={i}
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  close();
                  item.run();
                }}
              >
                <span className="check">{item.checked ? "✓" : ""}</span>
                <span className="text">{item.label}</span>
                {item.keys && <span className="keys">{item.keys}</span>}
              </button>
            );
          })}
        </div>
      )}
    </Dropdown>
  );
}
