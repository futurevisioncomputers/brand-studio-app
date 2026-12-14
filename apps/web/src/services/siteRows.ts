/**
 * Owner 2026-12-14: Medium gives no new API keys. A Medium copy that failed only for that reason is not a failure:
 * the row says "Use Medium Import" (the Medium Import button posts it), never "Failed".
 */
export function mediumImportOnly(target: string, meta: { status?: string; error?: string } | undefined): boolean {
  return target === 'medium' && meta?.status === 'failed' && /stopped issuing new API tokens/i.test(String(meta.error || ''));
}
