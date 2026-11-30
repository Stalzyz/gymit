import { SetMetadata } from '@nestjs/common';

export const RAW_RESPONSE_KEY = 'gym:raw-response';

/**
 * Provider verification endpoints that must return an exact body (Meta's
 * challenge) rather than the standard API envelope.
 */
export const RawResponse = () => SetMetadata(RAW_RESPONSE_KEY, true);
