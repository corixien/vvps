// Generates the synthetic clips used by the performance probe (1080p and 540p proxy).
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const dir = new URL("../public/testmedia/", import.meta.url);
mkdirSync(dir, { recursive: true });

const clips = {
  a: "testsrc2=size=1920x1080:rate=30",
  b: "mandelbrot=size=1920x1080:rate=30",
};

for (const [name, source] of Object.entries(clips)) {
  for (const [suffix, height] of [["1080", 1080], ["540", 540]]) {
    const out = new URL(`${name}-${suffix}.mp4`, dir);
    execFileSync(
      "ffmpeg",
      [
        "-hide_banner", "-loglevel", "error", "-y",
        "-f", "lavfi", "-i", source,
        "-t", "6",
        "-vf", `scale=-2:${height}`,
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
        "-pix_fmt", "yuv420p", "-g", "30", "-movflags", "+faststart",
        out.pathname.replace(/^\/([A-Za-z]:)/, "$1"),
      ],
      { stdio: "inherit" },
    );
    console.log(`testmedia/${name}-${suffix}.mp4`);
  }
}
