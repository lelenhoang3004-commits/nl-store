export const ADMIN_SESSION_DURATION = Object.freeze({
  normal: 7 * 24 * 60 * 60 * 1000,
  remembered: 30 * 24 * 60 * 60 * 1000,
  idle: 24 * 60 * 60 * 1000
});

export function extendAdminSessionLifetimes(session, now = Date.now()) {
  if (!session?.user) return session;
  const absoluteLifetime = session.remember ? ADMIN_SESSION_DURATION.remembered : ADMIN_SESSION_DURATION.normal;
  const createdAt = Number.isFinite(Number(session.createdAt)) ? Number(session.createdAt) : now;
  const lastActivityAt = Number.isFinite(Number(session.lastActivityAt)) ? Number(session.lastActivityAt) : createdAt;
  const expiresAt = Math.max(Number(session.expiresAt) || 0, createdAt + absoluteLifetime);
  const refreshExpiresAt = Math.max(Number(session.refreshExpiresAt) || 0, createdAt + absoluteLifetime);
  const idleExpiresAt = Math.max(Number(session.idleExpiresAt) || 0, lastActivityAt + ADMIN_SESSION_DURATION.idle);

  if (expiresAt === session.expiresAt && refreshExpiresAt === session.refreshExpiresAt && idleExpiresAt === session.idleExpiresAt) {
    return session;
  }
  return { ...session, createdAt, lastActivityAt, expiresAt, refreshExpiresAt, idleExpiresAt };
}

export function renewAdminSessionAfterRefresh(session, accessToken, tokenExpiresAt, now = Date.now()) {
  const lifetime = session.remember ? ADMIN_SESSION_DURATION.remembered : ADMIN_SESSION_DURATION.normal;
  const expiresAt = now + lifetime;
  return { ...session, accessToken, tokenExpiresAt, expiresAt, refreshExpiresAt: expiresAt };
}
