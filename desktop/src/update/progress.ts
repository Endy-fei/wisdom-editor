export function downloadProgress(
  contentLength: number | undefined,
  downloaded: number
): number {
  if (!contentLength) return 0;
  return Math.min(100, Math.round((downloaded / contentLength) * 100));
}
