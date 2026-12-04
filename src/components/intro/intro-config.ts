/**
 * Intro film: door at night → through it into a city street → up to the dusk rooftops → homepage.
 * Footage: generated for Vantage in GetLayers Studio (GPT Image 2.5 key frames → Veo 3.1 Lite clips, upscaled to
 * 1080p; masters in media-src/intro). scripts/build-intro-film.py evens the grade, retimes the clips to a steady
 * cruise (slower at the door, eased in and out) and synthesises in-between frames: 60 fps desktop, 30 fps phones.
 */
const SHADE = "radial-gradient(ellipse 75% 70% at 60% 45%, transparent 35%, rgba(0,0,0,0.72) 100%), linear-gradient(90deg, rgba(0,0,0,0.72) 0%, rgba(0,0,0,0.35) 40%, transparent 70%)";

export const INTRO = {
  film: {
    desktop: "/intro/film-1600.mp4",
    mobile: "/intro/film-960.mp4",
    idle: "/intro/door-idle.mp4",
    poster: "/intro/door-poster.webp",
    messageMs: 3200,               // the message rests on the final frame
    settleMs: 1500,                // edges darken before the homepage arrives
    fadeMs: 1400,                  // the intro overlay fades as the homepage blends in
    settleShade: SHADE,            // the homepage hero uses the same shading, so the hand-off is invisible
    focusX: 0.62,                  // horizontal crop focus when the frame is cropped (keeps the door in view on phones)
  },
  /** Final frame of the film; the homepage hero background (loop starts on that frame). */
  skyline: { image: "/intro/skyline-hd.webp", video: "/intro/skyline-loop.mp4" as string | null, shade: SHADE },
  /** localStorage key: returning visitors skip straight to the homepage. */
  seenKey: "vantage:intro-seen:v1",
} as const;
