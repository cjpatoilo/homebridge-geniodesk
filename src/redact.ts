const SENSITIVE_KEY = /pass(word)?|secret|token|access_?key|access_?id|local_?key|sign|client_id|uid/i;
const MASK = '***';

/**
 * Removes known secret values from a string. Used as a last line of defence
 * before anything derived from remote responses or errors is logged.
 */
export function redactString(text: string, secrets: readonly (string | undefined)[]): string {
  let result = text;
  for (const secret of secrets) {
    if (secret && secret.length >= 4) {
      result = result.split(secret).join(MASK);
    }
  }
  return result;
}

/** Deep-copies a value, masking properties whose key looks sensitive. */
export function redactObject<T>(value: T, depth = 0): T {
  if (depth > 10 || value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item: unknown) => redactObject(item, depth + 1)) as T;
  }
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    result[key] = SENSITIVE_KEY.test(key) && item !== null && typeof item !== 'object'
      ? MASK
      : redactObject(item, depth + 1);
  }
  return result as T;
}
