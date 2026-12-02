/**
 * Runner (owner: builder A).
 * Playwright + @guidepup/virtual-screen-reader, perception firewall, hybrid executor,
 * success checker, safety guard, task YAML loader, diagnoser.
 *
 * Stub: replace with the real implementation. Keep the exported names.
 */
import type { JourneySessionFactory, TaskSpec } from '../types.ts';

export const createJourneySession: JourneySessionFactory = () =>
  Promise.reject(new Error('runner: createJourneySession is not implemented yet'));

export function loadTaskFile(_path: string): Promise<TaskSpec> {
  return Promise.reject(new Error('runner: loadTaskFile is not implemented yet'));
}
