/** Shared fixtures for agent tests. Not exported from the package entry. */
import { TaskSpecYamlSchema, type TaskSpec } from '../types.ts';
import { FakeJourneySession, type FakePage } from './fake-session.ts';

export const SECRET_EMAIL = 'canary-sam@example.com';

export function contactTask(overrides: Record<string, unknown> = {}): TaskSpec {
  return TaskSpecYamlSchema.parse({
    id: 'contact-form',
    goal: 'Find the contact form and send a message.',
    start_url: 'http://localhost/contact.html',
    test_data: { name: 'Sam Tester', email: SECRET_EMAIL },
    success: { text_visible: 'Thanks' },
    budget: { max_steps: 30 },
    ...overrides,
  });
}

/**
 * Contact page: heading, name field, email field, send button -> thanks page.
 * `variant` seeds a barrier:
 * - `div-button`: the Send control does nothing.
 * - `unannounced-error`: Send shows an error the screen reader does not speak.
 * - `trap`: Tab cycles between two items only.
 */
export function contactSession(
  variant: 'clean' | 'div-button' | 'unannounced-error' | 'trap' = 'clean',
): FakeJourneySession {
  const contact: FakePage = {
    title: 'Contact us',
    items: [
      { spoken: 'heading, Contact us, level 1', role: 'heading', level: 1 },
      { spoken: 'Write to us and we answer in 2 days.', role: 'text' },
      { spoken: 'textbox, Name', role: 'textbox' },
      { spoken: 'textbox, Email, required', role: 'textbox' },
      {
        spoken: variant === 'div-button' ? 'Send' : 'button, Send',
        role: variant === 'div-button' ? 'text' : 'button',
        focusable: variant !== 'div-button',
        onActivate: (s) => {
          if (variant === 'div-button') return;
          if (variant === 'unannounced-error') {
            s.flags.error = true;
            return;
          }
          return { goto: 'thanks' };
        },
      },
      { spoken: 'link, Privacy policy', role: 'link' },
    ],
  };
  if (variant === 'trap') contact.tabOrder = [2, 3];
  const thanks: FakePage = {
    title: 'Thanks',
    items: [{ spoken: 'heading, Thanks, we got your message, level 1', role: 'heading', level: 1 }],
  };
  return new FakeJourneySession({
    pages: { contact, thanks },
    start: 'contact',
    success: (s) => s.page === 'thanks',
  });
}
