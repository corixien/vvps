/** Asks where imported files should live. */
import { useState } from "react";
import { Toggle } from "./controls";
import { Dialog } from "./Popups";

export type ImportMode = "keep" | "copy" | "move";

export const IMPORT_MODES: { value: ImportMode; label: string; text: string }[] = [
  { value: "keep", label: "Am Ursprungsort lassen", text: "Das Projekt verweist auf die Datei, wo sie liegt." },
  { value: "copy", label: "In den Projektordner kopieren", text: "Der Ordner ist vollständig, die Datei bleibt auch am alten Platz." },
  { value: "move", label: "In den Projektordner verschieben", text: "Die Ursprungsdatei wird dort gelöscht." },
];

export function ImportDialog({ count, close, run }: { count: number; close: () => void; run: (mode: ImportMode, remember: boolean) => void }) {
  const [remember, setRemember] = useState(false);
  return (
    <Dialog title={count === 1 ? "1 Datei importieren" : `${count} Dateien importieren`} close={close}>
      <div className="choices">
        {IMPORT_MODES.map((m) => (
          <button type="button" key={m.value} onClick={() => run(m.value, remember)}>
            <b>{m.label}</b>
            <span>{m.text}</span>
          </button>
        ))}
      </div>
      <Toggle on={remember} onChange={setRemember} label="Merken und nicht mehr fragen" />
      <div className="row end">
        <button type="button" onClick={close}>Abbrechen</button>
      </div>
    </Dialog>
  );
}
