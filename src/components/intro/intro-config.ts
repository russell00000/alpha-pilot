/**
 * Intro film: door at night → through it into a city street → up to the skyline → homepage.
 * Swap footage by editing this file only. Clips are played in order after "Step inside"; a shot whose
 * file is missing is skipped. `headlineAt` is the shot (0-based) during which the closing headline fades in.
 *
 * Current footage: STAND-IN from the GetLayers "Night Door Meadow" clip (free, no attribution needed)
 * until the AI-generated door → street → skyline shots are made in GetLayers Studio.
 */
export const INTRO = {
  /** Loops behind the welcome screen. */
  idle: { src: "/intro/door-idle.mp4", poster: "/intro/door-poster.webp" },
  /** Played in sequence after the click. */
  shots: [
    { src: "/intro/shot-1.mp4", label: "through the door" },
    // { src: "/intro/shot-2.mp4", label: "down the street, crane up" },
    // { src: "/intro/shot-3.mp4", label: "rise to the skyline" },
  ],
  /** Final frame of the film; also the homepage hero background. */
  skyline: { image: "/hero/glass-city-poster.webp", video: null as string | null },
  headlineAt: 0,
  /** localStorage key: returning visitors skip straight to the homepage. */
  seenKey: "vantage:intro-seen:v1",
} as const;
