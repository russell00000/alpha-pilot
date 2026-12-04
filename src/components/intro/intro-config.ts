/**
 * Intro film: door at night → through it into a city street → up to the skyline → homepage.
 * The film is scroll-driven: clips are cut into stills by scripts/build-intro-sequence.sh and drawn by ScrollFilm.
 *
 * Footage: generated for Vantage in GetLayers Studio (GPT Image 2.5 key frames → Veo 3.1 Lite clips, 720p),
 * each clip starting on the previous clip's last frame so the cuts are invisible. Masters live in the Studio.
 */
export const INTRO = {
  /** Shown until the first frame has loaded. */
  idle: { poster: "/intro/door-poster.webp" },
  /** Final frame of the film; also the homepage hero background (slow loop of the closing seconds). */
  skyline: { image: "/intro/skyline-hd.webp", video: null as string | null },   // 1080p loop returns once the upscaled clips are cut
  /** Scroll-driven film: the clips cut into stills (scripts/build-intro-sequence.sh), drawn to a pinned canvas. */
  sequence: {
    desktop: "/intro/seq/d", mobile: "/intro/seq/m",
    count: 240,                     // 3 clips × 8 s × 10 fps
    shares: [0.45, 0.3, 0.25],      // share of the scroll per clip: the door lingers
    scrollScreens: 7,               // section height in screens
    headlineFrom: 0.86,             // film progress where the closing headline appears
    focusX: 0.5,                    // horizontal crop focus on narrow screens (0 left … 1 right)
  },
  /** localStorage key: returning visitors skip straight to the homepage. */
  seenKey: "vantage:intro-seen:v1",
} as const;
