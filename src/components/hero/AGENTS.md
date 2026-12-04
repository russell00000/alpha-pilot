# Hero rules
- Homepage hero is the lazy GlassCity scene (src/components/hero): scroll progress lives in a ref and only a threshold toggles React state, so the film never re-renders per frame; poster webp in public/hero is the loading and reduced-motion fallback.
- Never use reversed smoothstep edges (edge0 > edge1) in scene shaders; GLSL leaves it undefined and some GPUs return NaN, which bloom spreads into a black canvas. Write 1.0 - smoothstep(a, b, x).
- Glass crispness comes from graded strip softboxes in the Environment, placed behind the camera so camera-facing faces mirror them; windows light by whole floors (~18%) at low intensity so bloom halos stay tight.
