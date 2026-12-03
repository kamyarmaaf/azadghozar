export function safeArticleImageUrl(value: string) {
  const url = value.trim();
  if (!url || /[\u0000-\u0020\\]/.test(url) || url.startsWith('//')) return '';
  if (url.startsWith('/')) return url;
  try { const parsed = new URL(url); return ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password ? url : ''; } catch { return ''; }
}
