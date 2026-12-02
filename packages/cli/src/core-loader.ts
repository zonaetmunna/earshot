/**
 * Loads the core implementations with dynamic imports. The CLI then still loads and
 * type-checks while other builders' modules are stubs, and `earshot report` never pulls
 * in Playwright.
 */
import type { AgentPolicy } from '@earshot/core/agent';
import type {
  Diagnoser,
  JourneyReport,
  JourneyResult,
  JourneySession,
  JourneySessionFactory,
  JourneySessionOptions,
  LlmProvider,
  ProviderConfig,
  Report,
  TaskSpec,
} from '@earshot/core/types';

export interface RunnerModule {
  createJourneySession: JourneySessionFactory;
  /** Session plus the post-failure diagnoser. Used when present. */
  createDiagnosedSession?: (
    opts: JourneySessionOptions,
  ) => Promise<{ session: JourneySession; diagnoser: Diagnoser }>;
  loadTaskFile(path: string): Promise<TaskSpec>;
}

export interface CreateProviderOptions {
  env?: Readonly<Record<string, string | undefined>>;
  /** Response cache folder (record and replay). */
  cacheDir?: string;
}

export interface ProvidersModule {
  createProvider(config: ProviderConfig, opts?: CreateProviderOptions): LlmProvider;
}

export interface AgentModule {
  runJourney(opts: {
    task: TaskSpec;
    session: JourneySession;
    provider?: LlmProvider;
    policy?: AgentPolicy;
    diagnoser?: Diagnoser;
    repeatIndex?: number;
  }): Promise<JourneyResult>;
  /** The rule-based agent (no LLM). Optional so test fakes can leave it out. */
  BaselineAgent?: new () => AgentPolicy;
}

export interface ReportModule {
  renderMarkdown(report: Report): string;
  buildJourneyReport(runs: JourneyReport['runs'], opts?: { goal?: string }): JourneyReport;
}

export interface CoreModules {
  runner: RunnerModule;
  providers: ProvidersModule;
  agent: AgentModule;
  report: ReportModule;
}

export async function loadReportModule(): Promise<ReportModule> {
  // Typed assignment: typecheck fails here if the core module stops matching.
  const mod: ReportModule = await import('@earshot/core/report');
  return mod;
}

export async function loadCore(): Promise<CoreModules> {
  const [runner, providers, agent, report] = await Promise.all([
    import('@earshot/core/runner'),
    import('@earshot/core/providers'),
    import('@earshot/core/agent'),
    loadReportModule(),
  ]);
  const modules: CoreModules = { runner, providers, agent, report };
  return modules;
}
