/**
 * CLI program (owner: builder D). `main.ts` is the bin entry; this file builds the program
 * so it can be tested without spawning a process.
 */
import { Command } from 'commander';

export const VERSION = '0.0.0';

export function buildProgram(): Command {
  const program = new Command()
    .name('earshot')
    .description('Screen-reader journey agent. Triage, not certification.')
    .version(VERSION);

  program
    .command('run')
    .description('Run task YAML files with the screen-reader agent')
    .argument('<tasks...>', 'task YAML files')
    .option('--base-url <url>', 'value for ${BASE_URL} in task files')
    .option('--provider <kind>', 'ollama | gemini | github-models | groq | openai-compatible')
    .option('--model <id>', 'model id for the provider')
    .option('--replay', 'answer only from the response cache (no network)')
    .action(() => {
      throw new Error('cli: run is not implemented yet');
    });

  return program;
}
