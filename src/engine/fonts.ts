/** The fonts that come with the app, for the designs. All are under the SIL Open Font License, see src/assets/fonts. */
import bebas from "../assets/fonts/BebasNeue/BebasNeue.ttf?url";
import caveat from "../assets/fonts/Caveat/Caveat.ttf?url";
import dmSerif from "../assets/fonts/DMSerifDisplay/DMSerifDisplay.ttf?url";
import inter from "../assets/fonts/Inter/Inter.ttf?url";
import jetbrains from "../assets/fonts/JetBrainsMono/JetBrainsMono.ttf?url";
import lora from "../assets/fonts/Lora/Lora.ttf?url";
import montserrat from "../assets/fonts/Montserrat/Montserrat.ttf?url";
import oswald from "../assets/fonts/Oswald/Oswald.ttf?url";
import playfair from "../assets/fonts/PlayfairDisplay/PlayfairDisplay.ttf?url";
import grotesk from "../assets/fonts/SpaceGrotesk/SpaceGrotesk.ttf?url";

export interface FontFile {
  family: string;
  /** What it looks like, for the list. */
  about: string;
  url: string;
  /** Weights the file covers, as in CSS `font-weight`. */
  weight: string;
}

/** The font every design starts from; it is part of Windows. */
export const SYSTEM_FONT = "Segoe UI Variable Display";

export const FONTS: FontFile[] = [
  { family: "Inter", about: "Klar und modern", url: inter, weight: "100 900" },
  { family: "Montserrat", about: "Breit, freundlich", url: montserrat, weight: "100 900" },
  { family: "Space Grotesk", about: "Technisch, eigenwillig", url: grotesk, weight: "300 700" },
  { family: "Oswald", about: "Schmal, kräftig", url: oswald, weight: "200 700" },
  { family: "Bebas Neue", about: "Plakativ, nur Großbuchstaben", url: bebas, weight: "400" },
  { family: "Playfair Display", about: "Klassische Serife", url: playfair, weight: "400 900" },
  { family: "DM Serif Display", about: "Weiche Serife", url: dmSerif, weight: "400" },
  { family: "Lora", about: "Lesbare Serife", url: lora, weight: "400 700" },
  { family: "JetBrains Mono", about: "Programmierschrift", url: jetbrains, weight: "100 800" },
  { family: "Caveat", about: "Handschrift", url: caveat, weight: "400 700" },
];

const files = new Map<string, Promise<ArrayBuffer>>();

/** The bytes of a bundled font, loaded once. */
export function fontData(family: string): Promise<ArrayBuffer> | null {
  const font = FONTS.find((f) => f.family === family);
  if (!font) return null;
  let data = files.get(family);
  if (!data) {
    data = fetch(font.url).then((r) => r.arrayBuffer());
    data.catch(() => files.delete(family));
    files.set(family, data);
  }
  return data;
}

let windowFonts: Promise<unknown> | null = null;

/** Makes the fonts usable in the window itself (the design editor draws with them). */
export function loadWindowFonts(): Promise<unknown> {
  windowFonts ??= Promise.all(
    FONTS.map(async (f) => {
      const face = new FontFace(f.family, (await fontData(f.family))!, { weight: f.weight });
      await face.load();
      document.fonts.add(face);
    }),
  ).catch(() => {});
  return windowFonts;
}
