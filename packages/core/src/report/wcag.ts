import type { WcagCriterion } from '../types.ts';

export interface WcagInfo {
  name: string;
  level: 'A' | 'AA';
  /** W3C "Understanding WCAG 2.2" page. */
  url: string;
}

const U = 'https://www.w3.org/WAI/WCAG22/Understanding/';

/** Fixed WCAG 2.2 table. The LLM never writes WCAG numbers; we look them up here. */
export const WCAG_INFO: Readonly<Record<WcagCriterion, WcagInfo>> = {
  '1.1.1': { name: 'Non-text Content', level: 'A', url: `${U}non-text-content` },
  '1.3.1': { name: 'Info and Relationships', level: 'A', url: `${U}info-and-relationships` },
  '1.3.2': { name: 'Meaningful Sequence', level: 'A', url: `${U}meaningful-sequence` },
  '2.1.1': { name: 'Keyboard', level: 'A', url: `${U}keyboard` },
  '2.1.2': { name: 'No Keyboard Trap', level: 'A', url: `${U}no-keyboard-trap` },
  '2.4.1': { name: 'Bypass Blocks', level: 'A', url: `${U}bypass-blocks` },
  '2.4.2': { name: 'Page Titled', level: 'A', url: `${U}page-titled` },
  '2.4.3': { name: 'Focus Order', level: 'A', url: `${U}focus-order` },
  '2.4.4': { name: 'Link Purpose (In Context)', level: 'A', url: `${U}link-purpose-in-context` },
  '2.4.6': { name: 'Headings and Labels', level: 'AA', url: `${U}headings-and-labels` },
  '2.5.3': { name: 'Label in Name', level: 'A', url: `${U}label-in-name` },
  '2.2.2': { name: 'Pause, Stop, Hide', level: 'A', url: `${U}pause-stop-hide` },
  '3.2.2': { name: 'On Input', level: 'A', url: `${U}on-input` },
  '3.3.1': { name: 'Error Identification', level: 'A', url: `${U}error-identification` },
  '3.3.2': { name: 'Labels or Instructions', level: 'A', url: `${U}labels-or-instructions` },
  '3.3.3': { name: 'Error Suggestion', level: 'AA', url: `${U}error-suggestion` },
  '3.3.7': { name: 'Redundant Entry', level: 'A', url: `${U}redundant-entry` },
  '3.3.8': {
    name: 'Accessible Authentication (Minimum)',
    level: 'AA',
    url: `${U}accessible-authentication-minimum`,
  },
  '4.1.2': { name: 'Name, Role, Value', level: 'A', url: `${U}name-role-value` },
  '4.1.3': { name: 'Status Messages', level: 'AA', url: `${U}status-messages` },
};

export function wcagLinks(criteria: readonly WcagCriterion[]): string[] {
  return criteria.map((c) => WCAG_INFO[c].url);
}
