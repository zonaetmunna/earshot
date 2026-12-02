#!/usr/bin/env node
/** Entry point the composite action calls: `node action/src/main.ts`. */
import { run } from './index.ts';

run()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
