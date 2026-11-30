import { Injectable, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { RedisService } from '../cache/redis.service';
import { randomToken, tokenHash } from './auth.tokens';

export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;

export interface SessionSelection {
  organizationId?: string;
  outletId?: string;
}

interface AccessSession {
  sessionId: string;
  familyId: string;
  userId: string;
  version: number;
  expiresAt: number;
  organizationId?: string;
  outletId?: string;
}

type RefreshSession = AccessSession;

interface SessionFamily {
  userId: string;
  activeRefreshHash: string;
  revokedAt?: number;
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
  familyId: string;
}

const accessKey = (hash: string): string => `sess:${hash}`;
const refreshKey = (hash: string): string => `refresh:${hash}`;
const familyKey = (id: string): string => `session-family:${id}`;
const familyAccessKey = (id: string): string => `session-family-access:${id}`;
const familyRefreshKey = (id: string): string => `session-family-refresh:${id}`;
const userFamiliesKey = (userId: string): string => `user-session-families:${userId}`;
export const sessionVersionKey = (userId: string): string => `auth:session-version:${userId}`;

@Injectable()
export class SessionService {
  constructor(private readonly redis: RedisService) {}

  private get client() {
    return this.redis.client;
  }

  async issue(userId: string, selection: SessionSelection = {}): Promise<IssuedTokens> {
    const familyId = randomUUID();
    const sessionId = randomUUID();
    const version = await this.getSessionVersion(userId);
    return this.issueIntoFamily(familyId, sessionId, userId, version, selection);
  }

  async authenticate(accessToken: string): Promise<AccessSession | null> {
    const session = await this.getJson<AccessSession>(accessKey(tokenHash(accessToken)));
    if (!session || session.expiresAt <= Date.now()) return null;
    const version = await this.getSessionVersion(session.userId);
    return version === session.version ? session : null;
  }

  async refresh(refreshToken: string, selection?: SessionSelection): Promise<IssuedTokens> {
    const hash = tokenHash(refreshToken);
    const current = await this.getJson<RefreshSession>(refreshKey(hash));
    if (!current) throw new UnauthorizedException('Invalid refresh token');

    const family = await this.getJson<SessionFamily>(familyKey(current.familyId));
    if (!family || family.revokedAt !== undefined) {
      throw new UnauthorizedException('Session has been revoked');
    }

    const seen = await this.client.sismember(familyRefreshKey(current.familyId), hash);
    if (!seen || family.activeRefreshHash !== hash) {
      // A previously used token arrived again: assume theft and revoke the family.
      await this.revokeFamily(current.familyId, current.userId);
      throw new UnauthorizedException({
        code: 'REFRESH_TOKEN_REUSE',
        message: 'Refresh token reuse detected; all sessions in this family were revoked',
      });
    }

    const version = await this.getSessionVersion(current.userId);
    if (version !== current.version) {
      await this.revokeFamily(current.familyId, current.userId);
      throw new UnauthorizedException('Session has been revoked');
    }

    const nextSelection: SessionSelection = {
      ...(selection?.organizationId !== undefined
        ? { organizationId: selection.organizationId }
        : current.organizationId !== undefined
          ? { organizationId: current.organizationId }
          : {}),
      ...(selection?.outletId !== undefined
        ? { outletId: selection.outletId }
        : current.outletId !== undefined
          ? { outletId: current.outletId }
          : {}),
    };

    // Keep the spent hash and its family membership: presenting it again is
    // the signal that detects theft and revokes the whole family below.
    return this.issueIntoFamily(
      current.familyId,
      randomUUID(),
      current.userId,
      version,
      nextSelection,
    );
  }

  async revokeAccessToken(accessToken: string): Promise<void> {
    const session = await this.getJson<AccessSession>(accessKey(tokenHash(accessToken)));
    if (session) await this.revokeFamily(session.familyId, session.userId);
  }

  async revokeRefreshToken(refreshToken: string): Promise<void> {
    const hash = tokenHash(refreshToken);
    const session = await this.getJson<RefreshSession>(refreshKey(hash));
    if (session) await this.revokeFamily(session.familyId, session.userId);
  }

  async revokeFamily(familyId: string, userId?: string): Promise<void> {
    const family = await this.getJson<SessionFamily>(familyKey(familyId));
    const resolvedUserId = family?.userId ?? userId;

    const accessHashes = await this.client.smembers(familyAccessKey(familyId));
    if (accessHashes.length > 0) await this.client.del(...accessHashes.map(accessKey));
    const refreshHashes = await this.client.smembers(familyRefreshKey(familyId));
    if (refreshHashes.length > 0) await this.client.del(...refreshHashes.map(refreshKey));

    await this.client.del(
      familyKey(familyId),
      familyAccessKey(familyId),
      familyRefreshKey(familyId),
    );
    if (resolvedUserId) await this.client.srem(userFamiliesKey(resolvedUserId), familyId);
  }

  async revokeAllForUser(userId: string): Promise<void> {
    const families = await this.client.smembers(userFamiliesKey(userId));
    for (const familyId of families) await this.revokeFamily(familyId, userId);
    await this.client.del(userFamiliesKey(userId));
    await this.client.incr(sessionVersionKey(userId));
    await this.client.expire(sessionVersionKey(userId), REFRESH_TTL_SECONDS);
  }

  async updateSelection(accessToken: string, selection: SessionSelection): Promise<void> {
    const accessHash = tokenHash(accessToken);
    const session = await this.getJson<AccessSession>(accessKey(accessHash));
    if (!session) throw new UnauthorizedException('Invalid session');

    const updated: AccessSession = {
      ...session,
      ...(selection.organizationId !== undefined
        ? { organizationId: selection.organizationId }
        : {}),
      ...(selection.outletId !== undefined ? { outletId: selection.outletId } : {}),
    };
    await this.setJson(accessKey(accessHash), updated, ACCESS_TTL_SECONDS);

    const family = await this.getJson<SessionFamily>(familyKey(session.familyId));
    if (family) {
      const refresh = await this.getJson<RefreshSession>(refreshKey(family.activeRefreshHash));
      if (refresh) {
        await this.setJson(
          refreshKey(family.activeRefreshHash),
          {
            ...refresh,
            ...(selection.organizationId !== undefined
              ? { organizationId: selection.organizationId }
              : {}),
            ...(selection.outletId !== undefined ? { outletId: selection.outletId } : {}),
          },
          REFRESH_TTL_SECONDS,
        );
      }
    }
  }

  async getSessionVersion(userId: string): Promise<number> {
    const value = await this.client.get(sessionVersionKey(userId));
    const parsed = Number.parseInt(value ?? '0', 10);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private async issueIntoFamily(
    familyId: string,
    sessionId: string,
    userId: string,
    version: number,
    selection: SessionSelection,
  ): Promise<IssuedTokens> {
    const accessToken = randomToken();
    const refreshToken = randomToken();
    const accessHash = tokenHash(accessToken);
    const refreshHash = tokenHash(refreshToken);
    const expiresAt = Date.now() + ACCESS_TTL_SECONDS * 1000;

    const payload: AccessSession = {
      sessionId,
      familyId,
      userId,
      version,
      expiresAt,
      ...(selection.organizationId !== undefined
        ? { organizationId: selection.organizationId }
        : {}),
      ...(selection.outletId !== undefined ? { outletId: selection.outletId } : {}),
    };

    await this.setJson(accessKey(accessHash), payload, ACCESS_TTL_SECONDS);
    await this.setJson(refreshKey(refreshHash), payload, REFRESH_TTL_SECONDS);

    const family: SessionFamily = await this.getJson<SessionFamily>(familyKey(familyId)) ?? {
      userId,
      activeRefreshHash: refreshHash,
    };
    family.activeRefreshHash = refreshHash;
    delete family.revokedAt;
    await this.setJson(familyKey(familyId), family, REFRESH_TTL_SECONDS);

    await this.client.sadd(familyAccessKey(familyId), accessHash);
    await this.client.sadd(familyRefreshKey(familyId), refreshHash);
    await this.client.sadd(userFamiliesKey(userId), familyId);
    await this.client.expire(familyAccessKey(familyId), REFRESH_TTL_SECONDS);
    await this.client.expire(familyRefreshKey(familyId), REFRESH_TTL_SECONDS);
    await this.client.expire(userFamiliesKey(userId), REFRESH_TTL_SECONDS);

    return { accessToken, refreshToken, sessionId, familyId };
  }

  private async getJson<T>(key: string): Promise<T | null> {
    const value = await this.client.get(key);
    if (!value) return null;
    try {
      return JSON.parse(value) as T;
    } catch {
      return null;
    }
  }

  private async setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    await this.client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
  }
}
