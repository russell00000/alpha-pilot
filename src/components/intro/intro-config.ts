/**
 * Intro film: door at night → through it into a city street → up to the skyline → homepage.
 * Swap footage by editing this file only. Clips play in order after "Step inside"; `headlineAt` is the shot
 * (0-based) during which the closing headline fades in, `headlineDelayMs` after that shot starts.
 *
 * Footage: generated for Vantage in GetLayers Studio (GPT Image 2.5 key frames → Veo 3.1 Lite clips, 720p),
 * each clip starting on the previous clip's last frame so the cuts are invisible. Masters live in the Studio.
 */
export const INTRO = {
  /** Loops behind the welcome screen (first seconds of shot 1, forward then reversed). */
  idle: { src: "/intro/door-idle.mp4", poster: "/intro/door-poster.webp" },
  /** Played in sequence after the click. */
  shots: [
    { src: "/intro/shot-1.mp4", label: "through the door into the street" },
    { src: "/intro/shot-2.mp4", label: "down the street, crane up to the rooftops" },
    { src: "/intro/shot-3.mp4", label: "over the rooftops to the skyline" },
  ],
  /** Final frame of the film; also the homepage hero background (slow loop of the closing seconds). */
  skyline: { image: "/intro/skyline.webp", video: "/intro/skyline-loop.mp4" as string | null },
  headlineAt: 2 as number,
  headlineDelayMs: 3600,
  /** localStorage key: returning visitors skip straight to the homepage. */
  seenKey: "vantage:intro-seen:v1",
} as const;
