import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { RedisService } from '../cache/redis.service';
import { AppConfigService } from '../config/config.service';
import { normalizeEmail, randomToken, tokenHash } from './auth.tokens';
import type { OtpAudience, OtpPurpose } from './otp.dto';

const AUTHORIZATION_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo';
const STATE_TTL_SECONDS = 10 * 60;

const stateKey = (stateHash: string): string => `oauth:google:state:${stateHash}`;

export interface GoogleAuthorizationInput {
  purpose: OtpPurpose;
  audience: OtpAudience;
  requestId?: string;
}

export interface GoogleProfile {
  email: string;
  emailVerified: boolean;
  subject: string;
}

interface GoogleState {
  codeVerifier: string;
  purpose: OtpPurpose;
  audience: OtpAudience;
  createdAt: string;
}

/** Authorization-code + PKCE only. Browser-supplied ID tokens are never trusted. */
@Injectable()
export class GoogleAuthService {
  constructor(
    private readonly redis: RedisService,
    private readonly config: AppConfigService,
  ) {}

  isConfigured(): boolean {
    const values = this.config.values;
    return Boolean(values.GOOGLE_CLIENT_ID && values.GOOGLE_CLIENT_SECRET && values.GOOGLE_REDIRECT_URI);
  }

  async buildAuthorizationUrl(input: GoogleAuthorizationInput): Promise<string> {
    this.assertConfigured();
    const state = randomToken();
    const verifier = randomToken();
    const record: GoogleState = {
      codeVerifier: verifier,
      purpose: input.purpose,
      audience: input.audience,
      createdAt: new Date().toISOString(),
    };
    await this.redis.client.set(
      stateKey(tokenHash(state)),
      JSON.stringify(record),
      'EX',
      STATE_TTL_SECONDS,
    );

    const url = new URL(AUTHORIZATION_ENDPOINT);
    url.searchParams.set('client_id', this.config.values.GOOGLE_CLIENT_ID!);
    url.searchParams.set('redirect_uri', this.config.values.GOOGLE_REDIRECT_URI!);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', createHash('sha256').update(verifier).digest('base64url'));
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('access_type', 'online');
    url.searchParams.set('prompt', 'select_account');
    return url.toString();
  }

  async exchangeCode(code: string, state: string): Promise<GoogleProfile> {
    this.assertConfigured();
    if (!code || !state) {
      throw new BadRequestException({
        code: 'INVALID_GOOGLE_CALLBACK',
        message: 'Authorization code and state are required',
      });
    }
    // Atomic single-use state: a replayed callback cannot be exchanged twice.
    const raw = await this.redis.client.getdel(stateKey(tokenHash(state)));
    if (!raw) {
      throw new BadRequestException({
        code: 'INVALID_GOOGLE_STATE',
        message: 'Google sign-in state is invalid or expired',
      });
    }
    let stored: GoogleState;
    try {
      stored = JSON.parse(raw) as GoogleState;
    } catch {
      throw new BadRequestException({
        code: 'INVALID_GOOGLE_STATE',
        message: 'Google sign-in state is invalid or expired',
      });
    }
    if (!stored.codeVerifier) {
      throw new BadRequestException({
        code: 'INVALID_GOOGLE_STATE',
        message: 'Google sign-in state is invalid or expired',
      });
    }

    const tokenResponse = await fetch(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: this.config.values.GOOGLE_CLIENT_ID!,
        client_secret: this.config.values.GOOGLE_CLIENT_SECRET!,
        redirect_uri: this.config.values.GOOGLE_REDIRECT_URI!,
        grant_type: 'authorization_code',
        code_verifier: stored.codeVerifier,
      }).toString(),
    });
    if (!tokenResponse.ok) {
      throw new ServiceUnavailableException({
        code: 'GOOGLE_PROVIDER_ERROR',
        message: `Google token endpoint returned ${tokenResponse.status}`,
      });
    }
    const tokens = (await tokenResponse.json()) as { access_token?: string };
    if (!tokens.access_token) {
      throw new ServiceUnavailableException({
        code: 'GOOGLE_PROVIDER_ERROR',
        message: 'Google token endpoint did not return an access token',
      });
    }

    const profileResponse = await fetch(USERINFO_ENDPOINT, {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    if (!profileResponse.ok) {
      throw new ServiceUnavailableException({
        code: 'GOOGLE_PROVIDER_ERROR',
        message: `Google userinfo endpoint returned ${profileResponse.status}`,
      });
    }
    const profile = (await profileResponse.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
    };
    if (!profile.sub || !profile.email) {
      throw new BadRequestException({
        code: 'GOOGLE_PROFILE_INVALID',
        message: 'Google account did not return a subject and email',
      });
    }
    return {
      email: normalizeEmail(profile.email),
      emailVerified: profile.email_verified === true,
      subject: profile.sub,
    };
  }

  private assertConfigured(): void {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException({
        code: 'PROVIDER_NOT_CONFIGURED',
        message: 'Google sign-in is not configured',
      });
    }
  }
}
