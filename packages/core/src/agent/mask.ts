/**
 * Replace test-data VALUES with their `{{name}}` placeholder. Runs on every line before it
 * goes into a prompt, as a second guard (the runner already masks the spoken log).
 */
export function maskSecrets(text: string, testData: Readonly<Record<string, string>>): string {
  let out = text;
  // Longest values first, so "sam@example.com" is masked before "sam".
  const entries = Object.entries(testData)
    .filter(([, v]) => v.length >= 3)
    .sort(([, a], [, b]) => b.length - a.length);
  for (const [name, value] of entries) out = out.split(value).join(`{{${name}}}`);
  return out;
}
