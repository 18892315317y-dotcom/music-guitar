# Design System Specification: Neon Kineticism

## 1. Overview & Creative North Star: "The Sonic Pulse"
This design system is built to capture the raw energy of digital rhythm. Moving beyond static interfaces, it adopts a **Creative North Star of "The Sonic Pulse."** The experience should feel like a live equalizer—vibrant, high-contrast, and deeply immersive. 

To break the "template" look, we abandon rigid, boxed grids in favor of **Intentional Asymmetry**. Larger-than-life typography scales are paired with overlapping elements to create a sense of forward motion. We treat the screen not as a flat surface, but as a dark stage where the neon green elements act as the spotlight, guiding the user’s eye through pure light and tonal depth.

---

## 2. Colors: High-Voltage Contrast
The palette is rooted in a "Deep Black" philosophy, using high-saturation neon accents to create a visual "vibration" against the darkness.

### Core Palette
*   **Primary (`#2df163`):** The "High-Voltage" green. Use for mission-critical actions, active states, and progress indicators.
*   **Secondary (`#75efa6`):** A softened mint used to support the primary without competing for dominance.
*   **Tertiary (`#8ceeff`):** An electric cyan used for "high-frequency" accents or specialized data types (e.g., secondary metrics or metadata).
*   **Surface/Background (`#0e0e0e`):** The "Void." A nearly pure black that allows neon colors to achieve maximum perceived luminance.

### The "No-Line" Rule
**Borders are prohibited for sectioning.** To separate content, designers must use background color shifts. A `surface-container-low` (`#131313`) section sitting on a `surface` (`#0e0e0e`) background provides a sophisticated, organic boundary that 1px lines destroy.

### The "Glass & Gradient" Rule
Standard flat buttons are insufficient for a premium feel. 
*   **Signature Gradients:** For primary CTAs, use a linear gradient from `primary` (`#2df163`) to `primary-container` (`#01e256`) at a 135° angle.
*   **Glassmorphism:** Floating players or navigation bars should use `surface-container-high` at 60% opacity with a `20px` backdrop-blur. This ensures the vibrant album art or background energy "bleeds" through the UI.

---

## 3. Typography: Editorial Energy
We use **Plus Jakarta Sans** for its geometric clarity and modern "ink traps" that feel high-tech yet approachable.

*   **Display (L/M/S):** Set at `3.5rem` to `2.25rem`. Use these for hero headers and track titles. Tighten letter-spacing by `-0.02em` to create a compact, "poster" aesthetic.
*   **Headline (L/M/S):** `2rem` to `1.5rem`. Used for section headers. These should often be paired with asymmetrical layouts (e.g., left-aligned with a large right-side gutter).
*   **Title & Body:** `1.375rem` down to `0.875rem`. Use `on-surface-variant` (`#ababab`) for secondary body text to maintain the hierarchy against the "pure white" (`#ffffff`) of primary titles.
*   **Labels:** `0.75rem`. Use all-caps with `+0.05em` tracking for a technical, metadata-heavy feel.

---

## 4. Elevation & Depth: Tonal Layering
In this system, "Up" does not mean "Shadow." It means "Lighter."

*   **The Layering Principle:** 
    *   **Level 0 (Floor):** `surface-container-lowest` (`#000000`).
    *   **Level 1 (Base):** `surface` (`#0e0e0e`).
    *   **Level 2 (Cards):** `surface-container` (`#191919`).
    *   **Level 3 (Pop-ups):** `surface-container-highest` (`#262626`).
*   **Ambient Shadows:** If a floating element requires a shadow, use a blur of `32px` with a 6% opacity tint of the `primary` color. This mimics the "glow" of a neon light reflecting on a dark surface.
*   **The "Ghost Border" Fallback:** If accessibility requires a stroke, use `outline-variant` (`#484848`) at 15% opacity. Never use solid white or high-contrast grey.

---

## 5. Components: Sleek & Kinetic
All components follow the `ROUND_EIGHT` (`0.5rem`) scale for a balanced, modern feel.

*   **Buttons:**
    *   **Primary:** High-saturation `primary` background with `on-primary` (`#00541a`) text. 
    *   **Secondary:** Ghost style. No background, `primary` 1.5px border (at 30% opacity), and white text.
*   **The "Kinetic" Slider:** The track should be `surface-variant`. The "filled" portion must be a gradient of `primary`. The "Thumb" should be a pure white circle that expands slightly on hover.
*   **Cards:** Forbid divider lines. Use `1.5rem` (`spacing-6`) of vertical white space to separate content chunks. Use `surface-container` as the card base against the `surface` background.
*   **Active Navigation:** Use a vertical "pulse" line (2px wide) in `primary` next to the active menu item, rather than changing the entire background of the tab.
*   **Checkboxes & Radios:** When selected, these should emit a subtle `3px` outer glow in `primary` to simulate a "lit" neon bulb.

---

## 6. Do’s and Don'ts

### Do:
*   **Use Intentional White Space:** Use `spacing-12` or `spacing-16` to let high-impact typography breathe.
*   **Embrace the Dark:** Keep 90% of the UI in the `surface` to `surface-container-low` range to ensure the `primary` green truly "pops."
*   **Layer Surfaces:** Place `surface-container-high` elements over `surface-dim` to create hierarchy without lines.

### Don't:
*   **No Pure Grey:** Avoid neutral greys. Every "grey" in this system is a desaturated version of the deep background or a tinted `outline-variant`.
*   **No Sharp Corners:** Never use `0px` radius. Even "sharp" elements should have at least a `sm` (`0.25rem`) roundness to maintain the "sleek" brand identity.
*   **Don't Over-Glow:** Neon is an accent. If more than 15% of the screen is `primary` green, the visual impact is lost. Use it for the "pulse," not the "blood."

---

## 7. Signature Interaction: The "Haptic" Feedback
When a user interacts with a primary element, the `primary` color should briefly transition to `primary-fixed-dim` (`#01e256`) before returning to its state. This "flicker" mimics the physics of a gas-filled neon tube, adding a layer of tactile delight unique to this system.