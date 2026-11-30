/** Public product state shared with the API; never a secret. */
export function passwordLoginEnabled(): boolean {
  const flag = process.env.AUTH_PASSWORD_LOGIN_ENABLED;
  return flag === 'true' || flag === '1';
}
