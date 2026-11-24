import { generate, generateSecret, generateURI, verify } from 'otplib';

/** Shown in the authenticator app. */
export const TOTP_ISSUER = 'AASB';

/** Accept the previous/next 30-second step, so a slightly slow phone still works. */
export const TOTP_TOLERANCE_SECONDS = 30;

export function createTotpSecret(): string {
  return generateSecret();
}

export function totpUri(secret: string, label: string): string {
  return generateURI({ issuer: TOTP_ISSUER, label, secret });
}

/** `epoch` is injectable for tests; production always uses the clock. */
export function totpCode(secret: string, epoch?: number): Promise<string> {
  return epoch === undefined ? generate({ secret }) : generate({ secret, epoch });
}

export async function verifyTotp(secret: string, token: string, epoch?: number): Promise<boolean> {
  const result = await verify({
    secret,
    token,
    epochTolerance: TOTP_TOLERANCE_SECONDS,
    ...(epoch === undefined ? {} : { epoch }),
  });

  return result.valid;
}
