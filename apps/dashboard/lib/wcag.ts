/** Names and W3C "Understanding" links for the WCAG 2.2 criteria Earshot maps to. */
import type { WcagCriterion } from './contract.ts';

interface CriterionInfo {
  name: string;
  level: 'A' | 'AA';
  slug: string;
}

const CRITERIA: Readonly<Record<WcagCriterion, CriterionInfo>> = {
  '1.1.1': { name: 'Non-text Content', level: 'A', slug: 'non-text-content' },
  '1.3.1': { name: 'Info and Relationships', level: 'A', slug: 'info-and-relationships' },
  '1.3.2': { name: 'Meaningful Sequence', level: 'A', slug: 'meaningful-sequence' },
  '2.1.1': { name: 'Keyboard', level: 'A', slug: 'keyboard' },
  '2.1.2': { name: 'No Keyboard Trap', level: 'A', slug: 'no-keyboard-trap' },
  '2.4.1': { name: 'Bypass Blocks', level: 'A', slug: 'bypass-blocks' },
  '2.4.2': { name: 'Page Titled', level: 'A', slug: 'page-titled' },
  '2.4.3': { name: 'Focus Order', level: 'A', slug: 'focus-order' },
  '2.4.4': { name: 'Link Purpose (In Context)', level: 'A', slug: 'link-purpose-in-context' },
  '2.4.6': { name: 'Headings and Labels', level: 'AA', slug: 'headings-and-labels' },
  '2.5.3': { name: 'Label in Name', level: 'A', slug: 'label-in-name' },
  '2.2.2': { name: 'Pause, Stop, Hide', level: 'A', slug: 'pause-stop-hide' },
  '3.2.2': { name: 'On Input', level: 'A', slug: 'on-input' },
  '3.3.1': { name: 'Error Identification', level: 'A', slug: 'error-identification' },
  '3.3.2': { name: 'Labels or Instructions', level: 'A', slug: 'labels-or-instructions' },
  '3.3.3': { name: 'Error Suggestion', level: 'AA', slug: 'error-suggestion' },
  '3.3.7': { name: 'Redundant Entry', level: 'A', slug: 'redundant-entry' },
  '3.3.8': {
    name: 'Accessible Authentication (Minimum)',
    level: 'AA',
    slug: 'accessible-authentication-minimum',
  },
  '4.1.2': { name: 'Name, Role, Value', level: 'A', slug: 'name-role-value' },
  '4.1.3': { name: 'Status Messages', level: 'AA', slug: 'status-messages' },
};

export interface WcagLink {
  id: WcagCriterion;
  label: string;
  href: string;
}

export function wcagLink(id: WcagCriterion): WcagLink {
  const c = CRITERIA[id];
  return {
    id,
    label: `${id} ${c.name} (Level ${c.level})`,
    href: `https://www.w3.org/WAI/WCAG22/Understanding/${c.slug}`,
  };
}
