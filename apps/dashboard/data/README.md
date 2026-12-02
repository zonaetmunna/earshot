# Dashboard data

The dashboard reads JSON files from this folder when you build it.

- `*.json`: report files (`run.json`, schema `earshot.report/v1`) written by `earshot run`.
- `bench/*.json`: leaderboard files (schema `earshot.bench-summary/v1`). `earshot bench`
  writes one as `leaderboard.json` in its output folder.

## Real data from the baseline agent

These files are real output, made on 2026-12-02 against the local fixture site
(`apps/fixtures`). They were made by the **baseline-rules** agent: simple rules, no LLM,
0 requests. It drives the real browser and the virtual screen reader. These are not
results of an LLM agent.

- `baseline-fixtures-2026-12-02.json`: `earshot run --agent baseline` on 5 fixture tasks
  (2 clean flows, 3 with a seeded barrier).
- `bench/baseline-2026-12-02.json`: the leaderboard from
  `earshot bench --agent baseline --axe --repeats 1` (60 cases). The full output is in
  `benchmarks/2026-12-02-baseline/` at the repo root.

## Sample data

Every file whose name starts with `sample-` is **SAMPLE data**. It is made up to show
what the dashboard looks like. It is not a real run and not a real benchmark result.
The dashboard shows a "Sample data" label on these files.

To show your own runs, copy a `run.json` here with a new name, for example:

```sh
cp .earshot/runs/2026-12-02T10-30-00-000Z/run.json apps/dashboard/data/my-site-2026-12-02.json
```

You can also point the build at another folder with `EARSHOT_DATA_DIR=/path/to/folder`.
