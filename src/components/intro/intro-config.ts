/**
 * Intro film: door at night → through it into a city street → up to the skyline → homepage.
 * The film is scroll-driven: clips are cut into stills by scripts/build-intro-sequence.sh and drawn by ScrollFilm.
 *
 * Footage: generated for Vantage in GetLayers Studio (GPT Image 2.5 key frames → Veo 3.1 Lite clips, upscaled to 1080p; masters in media-src/intro),
 * each clip starting on the previous clip's last frame so the cuts are invisible. Masters live in the Studio.
 */
export const INTRO = {
  /** Shown until the first frame has loaded. */
  idle: { poster: "/intro/door-poster.webp" },
  /** Final frame of the film; also the homepage hero background (slow loop of the closing seconds). */
  skyline: { image: "/intro/skyline-hd.webp", video: "/intro/skyline-loop.mp4" as string | null },   // dusk rooftop view, loop starts on the film's last frame
  /** Scroll-driven film: the clips cut into stills (scripts/build-intro-sequence.sh), drawn to a pinned canvas. */
  sequence: {
    desktop: "/intro/seq/d", mobile: "/intro/seq/m",
    motion: "/intro/seq/motion.json",  // cumulative camera motion per frame: scroll maps to motion, not frame number
    count: 384,                     // shots 1–2 + shot 3 up to the dissolve (3.4 s) × 20 fps (scripts/build-intro-sequence.py)
    scrollScreens: 6.2,             // section height in screens
    hold: 0.28,                     // last share of the scroll rests on the final frame: message, then arrival
    ease: 0.08,                     // how quickly the camera catches up with the scroll (0–1 per frame): the glide
    headlineFrom: 0.94,             // film progress where the message appears
    settleFrom: 0.88,               // page progress where the message fades and the edges begin to darken
    arriveFrom: 0.96,               // page progress where the homepage blends in over the final frame
    focusX: 0.62,                   // horizontal crop focus when the frame is cropped (0 left … 1 right): keeps the door in view on phones
  },

  /** localStorage key: returning visitors skip straight to the homepage. */
  seenKey: "vantage:intro-seen:v1",
} as const;
