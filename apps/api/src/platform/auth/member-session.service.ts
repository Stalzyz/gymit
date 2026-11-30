import { Injectable, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { RedisService } from '../cache/redis.service';
import { randomToken, tokenHash } from './auth.tokens';
import { ACCESS_TTL_SECONDS, REFRESH_TTL_SECONDS } from './session.service';

/**
 * Member portal sessions are deliberately separate from staff sessions:
 * different cookies, different Redis namespaces and a different version key.
 * A staff access token or refresh token therefore cannot authenticate a
 * /member/* route even when both identities share one User row.
 */
export interface MemberSessionClaims {
  sessionId: string;
  familyId: string;
  userId: string;
  memberId: string;
  organizationId: string;
  version: number;
  expiresAt: number;
}

export interface MemberIssuedTokens {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
  familyId: string;
}

interface MemberSessionFamily {
  userId: string;
  activeRefreshHash: string;
  revokedAt?: number;
}

const accessKey = (hash: string): string => `member:sess:${hash}`;
const refreshKey = (hash: string): string => `member:refresh:${hash}`;
const familyKey = (id: string): string => `member:family:${id}`;
const familyAccessKey = (id: string): string => `member:family-access:${id}`;
const familyRefreshKey = (id: string): string => `member:family-refresh:${id}`;
const userFamiliesKey = (userId: string): string => `member:user-families:${userId}`;
export const memberSessionVersionKey = (userId: string): string =>
  `member:auth:session-version:${userId}`;

@Injectable()
export class MemberSessionService {
  constructor(private readonly redis: RedisService) {}

  private get client() {
    return this.redis.client;
  }

  async issue(userId: string, memberId: string, organizationId: string): Promise<MemberIssuedTokens> {
    const familyId = randomUUID();
    const sessionId = randomUUID();
    const version = await this.getSessionVersion(userId);
    return this.issueIntoFamily(familyId, sessionId, userId, memberId, organizationId, version);
  }

  async authenticate(accessToken: string): Promise<MemberSessionClaims | null> {
    const session = await this.getJson<MemberSessionClaims>(accessKey(tokenHash(accessToken)));
    if (!session || session.expiresAt <= Date.now()) return null;
    const version = await this.getSessionVersion(session.userId);
    return version === session.version ? session : null;
  }

  async refresh(refreshToken: string): Promise<MemberIssuedTokens> {
    const hash = tokenHash(refreshToken);
    const current = await this.getJson<MemberSessionClaims>(refreshKey(hash));
    if (!current) throw new UnauthorizedException('Invalid member refresh token');

    const family = await this.getJson<MemberSessionFamily>(familyKey(current.familyId));
    if (!family || family.revokedAt !== undefined) {
      throw new UnauthorizedException('Member session has been revoked');
    }

    const seen = await this.client.sismember(familyRefreshKey(current.familyId), hash);
    if (!seen || family.activeRefreshHash !== hash) {
      await this.revokeFamily(current.familyId, current.userId);
      throw new UnauthorizedException({
        code: 'REFRESH_TOKEN_REUSE',
        message: 'Refresh token reuse detected; all member sessions in this family were revoked',
      });
    }

    const version = await this.getSessionVersion(current.userId);
    if (version !== current.version) {
      await this.revokeFamily(current.familyId, current.userId);
      throw new UnauthorizedException('Member session has been revoked');
    }

    // The spent refresh hash stays in the family set: replay is the theft signal.
    return this.issueIntoFamily(
      current.familyId,
      randomUUID(),
      current.userId,
      current.memberId,
      current.organizationId,
      version,
    );
  }

  async revokeAccessToken(accessToken: string): Promise<void> {
    const session = await this.getJson<MemberSessionClaims>(accessKey(tokenHash(accessToken)));
    if (session) await this.revokeFamily(session.familyId, session.userId);
  }

  async revokeRefreshToken(refreshToken: string): Promise<void> {
    const session = await this.getJson<MemberSessionClaims>(refreshKey(tokenHash(refreshToken)));
    if (session) await this.revokeFamily(session.familyId, session.userId);
  }

  async revokeFamily(familyId: string, userId?: string): Promise<void> {
    const family = await this.getJson<MemberSessionFamily>(familyKey(familyId));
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
    await this.client.incr(memberSessionVersionKey(userId));
    await this.client.expire(memberSessionVersionKey(userId), REFRESH_TTL_SECONDS);
  }

  async getSessionVersion(userId: string): Promise<number> {
    const value = await this.client.get(memberSessionVersionKey(userId));
    const parsed = Number.parseInt(value ?? '0', 10);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private async issueIntoFamily(
    familyId: string,
    sessionId: string,
    userId: string,
    memberId: string,
    organizationId: string,
    version: number,
  ): Promise<MemberIssuedTokens> {
    const accessToken = randomToken();
    const refreshToken = randomToken();
    const accessHash = tokenHash(accessToken);
    const refreshHash = tokenHash(refreshToken);
    const payload: MemberSessionClaims = {
      sessionId,
      familyId,
      userId,
      memberId,
      organizationId,
      version,
      expiresAt: Date.now() + ACCESS_TTL_SECONDS * 1000,
    };

    await this.setJson(accessKey(accessHash), payload, ACCESS_TTL_SECONDS);
    await this.setJson(refreshKey(refreshHash), payload, REFRESH_TTL_SECONDS);

    const family: MemberSessionFamily = await this.getJson<MemberSessionFamily>(familyKey(familyId)) ?? {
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
