/** The tools next to the timeline, as a column of icons. */
import { useKeymap } from "../shortcuts";
import { Blade, Clear, CloseGap, Curve, Fit, Flag, Group, MarkIn, MarkOut, Magnet, Pointer, SplitHere, TrackHeight, Trash, Ungroup } from "./Icons";

interface Props {
  blade: boolean;
  snapOn: boolean;
  hasSelection: boolean;
  canGroup: boolean;
  canUngroup: boolean;
  hasRange: boolean;
  hasProject: boolean;
  curvesOpen: boolean;
  trackSize: string;
  act: (id: string) => void;
}

export function Toolbar(p: Props) {
  const { tip } = useKeymap();
  const button = (id: string, label: string, icon: React.ReactNode, options: { on?: boolean; off?: boolean } = {}) => (
    <button type="button" className={options.on ? "icon on" : "icon"} data-tip={`${label}${tip(id)}`} aria-label={label} aria-pressed={options.on} disabled={options.off} onClick={() => p.act(id)}>
      {icon}
    </button>
  );
  return (
    <div className="toolbar" role="toolbar" aria-label="Werkzeuge" aria-orientation="vertical">
      {button("toolSelect", "Auswählen und verschieben", <Pointer size={15} />, { on: !p.blade })}
      {button("toolBlade", "Klinge: Clip an der Klickstelle teilen", <Blade size={15} />, { on: p.blade })}
      <hr />
      {button("split", "An der Abspielposition teilen", <SplitHere size={15} />, { off: !p.hasProject })}
      {button("delete", "Löschen", <Trash size={15} />, { off: !p.hasSelection })}
      {button("rippleDelete", "Löschen und Lücke schließen", <CloseGap size={15} />, { off: !p.hasSelection })}
      <hr />
      {button("snap", p.snapOn ? "Magnet ist an: Clips rasten ein. Alt beim Ziehen schaltet kurz um" : "Magnet ist aus: freies Verschieben", <Magnet size={15} />, { on: p.snapOn })}
      {button("group", "Gruppieren: Clips werden gemeinsam verschoben", <Group size={15} />, { off: !p.canGroup })}
      {button("ungroup", "Gruppe auflösen", <Ungroup size={15} />, { off: !p.canUngroup })}
      <hr />
      {button("marker", "Anmerkung für Claude setzen", <Flag size={15} />)}
      {button("markIn", "In-Punkt setzen", <MarkIn size={15} />)}
      {button("markOut", "Out-Punkt setzen", <MarkOut size={15} />)}
      {button("clearRange", "In/Out-Bereich entfernen", <Clear size={15} />, { off: !p.hasRange })}
      <hr />
      {button("zoomFit", "Ganze Timeline zeigen", <Fit size={15} />, { off: !p.hasProject })}
      {button("trackSize", `Spurhöhe: ${p.trackSize}`, <TrackHeight size={15} />)}
      {button("curves", "Kurven-Editor", <Curve size={15} />, { on: p.curvesOpen })}
    </div>
  );
}
