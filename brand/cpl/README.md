# CPL logo (vector)

The CyPhy Life Lab "CPL" wordmark, rebuilt as vector geometry: three round-capped strokes of one
width (154.2 units), on a 2068.8 × 732.2 viewBox (aspect 2.825 : 1).

- **C:** two straight bars joined by a half-circle (r 288.1).
- **P:** a stem and a bowl made of three cubic Béziers. The bowl is not a circle: its tail ends higher.
- **L:** a stem and a foot with a round outer corner (round join).

| File | Use |
|---|---|
| `cpl-logo.svg` | Web and inline use. The stroke is `currentColor`, so it takes the CSS `color` of its parent. |
| `cpl-logo-black.svg`, `cpl-logo-white.svg` | Fixed colour, for tools that ignore `currentColor` |
| `cpl-logo.pdf` | Print / LaTeX / slides (vector, black) |
| `cpl-logo-{black,white}-{512,2048,4096}.png` | Raster at that width, transparent background |
| `verify-overlay.png` | Fit check against the source raster: grey = both, red = source only, blue = SVG only |

## Colours
- Light backgrounds: `#000` (the source logo is pure black).
- Dark backgrounds: `#fff`.
- No other colours; don't recolour, outline, stretch or add effects. Leave clear space of at least
  half the letter height (about the stroke width) on every side.

## Source and accuracy
Traced from the wordmark at the centre of `~/dev/lab_video_tv/CPL.png` (30000 × 30000; letters
731 px tall there). The stroke centrelines were least-squares fitted to the anti-aliased ink, and the
result was rendered at source scale and diffed against it: max edge deviation **4.0 px** (0.55% of
letter height), mean 0.54 px, IoU 0.987.

`build/` holds the fit (`fit.py` for C/L and the stroke width, `fitp.py` for the P bowl), the fitted
parameters, and `svg.py`, which writes the three SVGs and re-runs the diff. All three scripts read
`word.png` from the working directory: crop `CPL.png` to x 13930–16050, y 14680–15460, as greyscale.
Then run `rsvg-convert` for the PDF and PNGs:
`rsvg-convert -f pdf -o cpl-logo.pdf cpl-logo-black.svg`, `rsvg-convert -w 2048 -o cpl-logo-black-2048.png cpl-logo-black.svg`.

The site's header (`index.html`, `#brand`) inlines `cpl-logo.svg`. Its colour comes from CSS:
`#000` in light mode, `#fff` in dark.
