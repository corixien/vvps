/** Dropdown panels and menu lists, used by the header, the toolbars and right clicks. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export type Item =
  | { label: string; run: () => void; keys?: string; disabled?: boolean; checked?: boolean; danger?: boolean; color?: string }
  | { heading: string }
  | "line";

export function MenuList({ items, close }: { items: Item[]; close: () => void }) {
  return (
    <div className="menu" role="menu">
      {items.map((item, i) => {
        if (item === "line") return <hr key={i} />;
        if ("heading" in item) return <div className="heading" key={i}>{item.heading}</div>;
        return (
          <button
            key={i}
            role="menuitem"
            className={item.danger ? "danger" : undefined}
            disabled={item.disabled}
            onClick={() => {
              close();
              item.run();
            }}
          >
            <span className="check">{item.checked ? "✓" : ""}</span>
            {item.color && <i className="dot" style={{ background: item.color }} />}
            <span className="text">{item.label}</span>
            {item.keys && <span className="keys">{item.keys}</span>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * A panel at a fixed place of the window that always stays inside it. It opens
 * below (or above) `anchor`, which may also be just a point.
 */
export function Floating({
  anchor,
  close,
  children,
  className = "",
  owner,
}: {
  anchor: DOMRect;
  close: () => void;
  children: ReactNode;
  className?: string;
  /** Clicks on it do not count as outside. */
  owner?: HTMLElement | null;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<React.CSSProperties>({ left: 0, top: 0, visibility: "hidden" });

  const arrange = useCallback(() => {
    const el = root.current;
    if (!el) return;
    // The full height of the content, also while the panel is already limited. The limit must not be
    // taken off here: React would not put an unchanged one back, and a long menu would hang out of the window.
    const height = el.scrollHeight + 2;
    const width = el.offsetWidth;
    const below = innerHeight - anchor.bottom - 14;
    const above = anchor.top - 14;
    const down = height <= below || below >= above;
    const room = Math.max(80, down ? below : above);
    const left = Math.max(8, Math.min(anchor.left, innerWidth - width - 8));
    const top = down ? anchor.bottom + 6 : anchor.top - 6 - Math.min(height, room);
    setPlace({ left, top, maxHeight: room });
  }, [anchor]);

  useLayoutEffect(() => {
    arrange();
    const observer = new ResizeObserver(arrange);
    for (const child of root.current!.children) observer.observe(child);
    return () => observer.disconnect();
  }, [arrange]);

  useEffect(() => {
    const outside = (e: PointerEvent) => {
      const target = e.target as Element;
      // Selects and pickers opened from inside the panel live elsewhere in the page.
      if (root.current?.contains(target) || owner?.contains(target) || target.closest(".floating .floating, .floating.nested")) return;
      close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    addEventListener("pointerdown", outside, true);
    addEventListener("keydown", escape, true);
    addEventListener("resize", close);
    return () => {
      removeEventListener("pointerdown", outside, true);
      removeEventListener("keydown", escape, true);
      removeEventListener("resize", close);
    };
  }, [close, owner]);

  return createPortal(
    <div className={`floating ${className}`} ref={root} style={place} onContextMenu={(e) => e.preventDefault()}>
      {children}
    </div>,
    document.body,
  );
}

/** A button that opens a panel; closes on outside click and Escape. */
export function Dropdown({
  label,
  className,
  disabled,
  tip,
  nested,
  children,
}: {
  label: ReactNode;
  className?: string;
  disabled?: boolean;
  tip?: string;
  /** Opened from inside another panel. */
  nested?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setAnchor(null), []);

  return (
    <>
      <button
        ref={button}
        type="button"
        className={className}
        disabled={disabled}
        data-tip={anchor ? undefined : tip}
        aria-label={tip}
        aria-expanded={!!anchor}
        onClick={() => setAnchor(anchor ? null : button.current!.getBoundingClientRect())}
      >
        {label}
      </button>
      {anchor && !disabled && (
        <Floating anchor={anchor} close={close} owner={button.current} className={nested ? "panel nested" : "panel"}>
          {children(close)}
        </Floating>
      )}
    </>
  );
}

export function Menu({ label, items }: { label: string; items: Item[] }) {
  return (
    <Dropdown label={label} className="menu-button">
      {(close) => <MenuList items={items} close={close} />}
    </Dropdown>
  );
}
