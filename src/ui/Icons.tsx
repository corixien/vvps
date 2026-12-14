/** Small line icons, drawn here so no icon pack is needed. */
import type { ReactNode } from "react";

const icon = (body: ReactNode) =>
  function Icon({ size = 16 }: { size?: number }) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {body}
      </svg>
    );
  };

const solid = { fill: "currentColor" };

export const Play = icon(<path d="M5 3.5v9l7.5-4.5z" {...solid} />);
export const Pause = icon(<path d="M5.5 3.5v9M10.5 3.5v9" strokeWidth="2.5" />);
export const ToStart = icon(<><path d="M3.5 3.5v9" /><path d="M12.5 3.5 6 8l6.5 4.5z" {...solid} /></>);
export const ToEnd = icon(<><path d="M12.5 3.5v9" /><path d="M3.5 3.5 10 8l-6.5 4.5z" {...solid} /></>);
export const FrameBack = icon(<><path d="M11 3.5v9" /><path d="M7.5 4.5 3.5 8l4 3.5" /></>);
export const FrameNext = icon(<><path d="M5 3.5v9" /><path d="m8.5 4.5 4 3.5-4 3.5" /></>);
export const CutBack = icon(<path d="m8 4-4 4 4 4m4.5-8-4 4 4 4" />);
export const CutNext = icon(<path d="m3.5 4 4 4-4 4M8 4l4 4-4 4" />);
export const MarkIn = icon(<path d="M9.5 3H5v10h4.5" />);
export const MarkOut = icon(<path d="M6.5 3H11v10H6.5" />);
export const Loop = icon(<><path d="M3 8V6.5A2.5 2.5 0 0 1 5.500 4H12M13 8v1.5A2.500 2.500 0 0 1 10.500 12H4" /><path d="m10.500 2 2 2-2 2M5.500 10l-2 2 2 2" /></>);
export const Full = icon(<path d="M3 6V3h3m4 0h3v3m0 4v3h-3m-4 0H3v-3" />);
export const Eye = icon(<><path d="M1.500 8S4 3.500 8 3.500 14.500 8 14.500 8 12 12.500 8 12.500 1.500 8 1.500 8Z" /><circle cx="8" cy="8" r="2" /></>);
export const EyeOff = icon(<><path d="M2 2l12 12M6.500 3.700Q7.200 3.500 8 3.500c4 0 6.500 4.500 6.500 4.500a12 12 0 0 1-2 2.600M10 12q-1 .500-2 .500C4 12.500 1.500 8 1.500 8a12 12 0 0 1 2.700-3.200" /></>);
export const Sound = icon(<><path d="M2.500 6v4H5l3.500 3V3L5 6z" /><path d="M11 5.500q2 2.500 0 5M12.800 3.800q3.200 4.200 0 8.400" /></>);
export const Muted = icon(<><path d="M2.500 6v4H5l3.500 3V3L5 6z" /><path d="m11 6 3.500 4m0-4L11 10" /></>);
export const Lock = icon(<><rect x="3.500" y="7" width="9" height="6.500" rx="1.500" /><path d="M5.500 7V5a2.500 2.500 0 0 1 5 0v2" /></>);
export const Unlock = icon(<><rect x="3.500" y="7" width="9" height="6.500" rx="1.500" /><path d="M5.500 7V5a2.500 2.500 0 0 1 4.800-1" /></>);
export const More = icon(<path d="M3.500 8h.01M8 8h.01M12.500 8h.01" strokeWidth="2.500" />);
export const Plus = icon(<path d="M8 3.500v9M3.500 8h9" />);
export const Close = icon(<path d="m4 4 8 8m0-8-8 8" />);
export const Pointer = icon(<path d="m4 2.500 8.500 5.500-3.700.800-2 3.700z" />);
export const Blade = icon(<><circle cx="4" cy="4.500" r="1.800" /><circle cx="4" cy="11.500" r="1.800" /><path d="m5.500 5.500 8 6m-8-1 8-6" /></>);
export const Trash = icon(<path d="M3 4.500h10M6 4.500V3h4v1.500m-5.500 0 .5 8.500h6l.5-8.500" />);
export const Flag = icon(<path d="M4 14V2.500h8.500L10.500 5.500l2 3H4" />);
export const Diamond = ({ filled, size = 12 }: { filled?: boolean; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden>
    <path d="M6 1 11 6 6 11 1 6Z" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
  </svg>
);
export const Curve = icon(<path d="M2 13c5 0 4-10 12-10" />);
export const Up = icon(<path d="m4 10 4-4 4 4" />);
export const Down = icon(<path d="m4 6 4 4 4-4" />);
export const Chevron = Down;
export const Left = icon(<path d="m10 4-4 4 4 4" />);
export const Right = icon(<path d="m6 4 4 4-4 4" />);
export const Reset = icon(<><path d="M3 7.500A5 5 0 1 1 4.500 11" /><path d="M2.500 3.500v4h4" /></>);
export const Grid = icon(<><rect x="2.500" y="2.500" width="11" height="11" rx="1.500" /><path d="M6.200 2.500v11m3.600-11v11M2.500 6.200h11m-11 3.600h11" /></>);
export const Fit = icon(<><path d="M2.500 3.500v9m11-9v9" /><path d="M5 8h6M6.500 6 5 8l1.500 2m3-4L11 8l-1.500 2" /></>);
