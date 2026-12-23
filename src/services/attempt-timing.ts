export function getRemainingSeconds(
  startedAt: string,
  durationSeconds: number,
  now = Date.now()
): number {
  const startedAtMs = Date.parse(startedAt);
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(durationSeconds) || durationSeconds < 0) {
    throw new Error('Invalid attempt timing data');
  }

  const elapsedSeconds = Math.max(0, Math.floor((now - startedAtMs) / 1000));
  return Math.max(0, durationSeconds - elapsedSeconds);
}
