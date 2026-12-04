# Hero rules
- Homepage hero is the lazy GlassCity scene (src/components/hero): scroll progress lives in a ref and only a threshold toggles React state, so the film never re-renders per frame; poster webp in public/hero is the loading and reduced-motion fallback.
