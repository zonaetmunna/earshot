# Earshot dashboard

A static website (Next.js `output: 'export'`) that shows Earshot reports. There is no
server: the pages are built from the JSON files in `data/`.

## What it shows

- **Runs**: every report, with one row per journey and its result.
- **Journey page**: the goal, where the agent got stuck, the likely barrier, the WCAG 2.2
  criteria (linked to the W3C pages) and how to fix it.
- **Transcript and audio replay**: every step and what the screen reader said. The replay
  reads it aloud with your browser's speech (Web Speech API, free). You can change the
  speed and jump to the stuck step.
- **Benchmark leaderboard**: recall, precision and false positive rate per model, and
  axe-core as a baseline.

The files in `data/` that start with `sample-` are **made-up SAMPLE data**. See
`data/README.md`.

## Run it

```sh
pnpm --filter @earshot/dashboard dev     # http://localhost:3000
pnpm --filter @earshot/dashboard build   # static site in apps/dashboard/out/
```

For GitHub Pages, set `EARSHOT_BASE_PATH=/<repo-name>` when you build.

## Accessibility

The dashboard is for an accessibility tool, so it must be accessible itself: skip link,
landmarks, one `h1` per page, real tables with headers, visible focus, text next to every
colour, light and dark themes, and reduced motion. axe-core found 0 problems on all page
types in light and dark mode. Testing with a real screen reader is still needed.
