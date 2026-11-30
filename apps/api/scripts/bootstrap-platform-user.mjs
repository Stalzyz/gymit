// Operator-run bootstrap for the first platform user. Never seeds a demo account.
// Usage: PLATFORM_EMAIL=... PLATFORM_NAME=... PLATFORM_PASSWORD=... pnpm platform:bootstrap
import { createHash, createCipheriv, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { generateSecret, generateURI } from 'otplib';

const required = ['PLATFORM_EMAIL', 'PLATFORM_NAME', 'PLATFORM_PASSWORD', 'ENCRYPTION_MASTER_KEY'];
const missing = required.filter((key) => !process.env[key]);
if (missing.length > 0) {
  console.error(`Missing required environment variables: ${missing.join(', ')}`);
  process.exit(1);
}

const email = process.env.PLATFORM_EMAIL.trim().toLowerCase();
const key = createHash('sha256').update(process.env.ENCRYPTION_MASTER_KEY).digest();
const secret = generateSecret();
const iv = randomBytes(12);
const cipher = createCipheriv('aes-256-gcm', key, iv);
const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
const encrypted = `v1:${iv.toString('base64url')}:${cipher.getAuthTag().toString('base64url')}:${ciphertext.toString('base64url')}`;

const prisma = new PrismaClient();
try {
  const existing = await prisma.platformUser.findUnique({ where: { email } });
  if (existing) {
    console.error('A platform user with this email already exists; no changes made.');
    process.exit(1);
  }

  const user = await prisma.platformUser.create({
    data: {
      email,
      name: process.env.PLATFORM_NAME,
      passwordHash: await argon2.hash(process.env.PLATFORM_PASSWORD, {
        type: argon2.argon2id,
        memoryCost: 65_536,
        timeCost: 3,
        parallelism: 1,
      }),
      role: 'SUPER_ADMIN',
      mfaEnabled: true,
      mfaSecretEncrypted: encrypted,
    },
  });

  const recoveryCodes = Array.from({ length: 10 }, () =>
    randomBytes(12).toString('base64url'),
  );
  await prisma.platformRecoveryCode.createMany({
    data: recoveryCodes.map((code) => ({
      platformUserId: user.id,
      codeHash: createHash('sha256').update(code).digest('hex'),
    })),
  });

  console.log(
    JSON.stringify(
      {
        platformUserId: user.id,
        email,
        otpauthUri: generateURI({ issuer: 'GYMIT Platform', label: email, secret }),
        recoveryCodes,
      },
      null,
      2,
    ),
  );
  console.error('Store the OTP secret and recovery codes securely; they are shown only once.');
} finally {
  await prisma.$disconnect();
}
