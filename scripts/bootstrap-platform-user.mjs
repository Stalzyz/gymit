#!/usr/bin/env node
/**
 * Idempotent bootstrap for the platform console (Super Admin / Support).
 *
 * Usage:
 *   PLATFORM_BOOTSTRAP_EMAIL=owner@example.com \
 *   PLATFORM_BOOTSTRAP_PASSWORD='a-long-passphrase' \
 *   corepack pnpm platform:bootstrap
 *
 * Optional:
 *   PLATFORM_BOOTSTRAP_NAME            display name (default: "Platform Admin")
 *   PLATFORM_BOOTSTRAP_ROLE            SUPER_ADMIN | SUPPORT (default: SUPER_ADMIN)
 *   PLATFORM_BOOTSTRAP_ROTATE_PASSWORD set to "true" to reset an existing password
 *
 * The password is never printed. Re-running without ROTATE_PASSWORD preserves an
 * existing credential, so a deployment follow-up cannot silently lock the operator out.
 */
import { createRequire } from 'node:module';

const requireApi = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = requireApi('@prisma/client');
const argon2 = requireApi('argon2');

const parseArgs = (argv) => {
  const values = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    if (key === 'rotate-password') {
      values.rotatePassword = true;
      continue;
    }
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) {
      throw new Error(`Missing value for --${key}`);
    }
    values[key] = value;
    index += 1;
  }
  return values;
};

const fail = (message) => {
  process.stderr.write(`${message}\n`);
  process.exit(1);
};

const args = parseArgs(process.argv.slice(2));
const email = (args.email ?? process.env.PLATFORM_BOOTSTRAP_EMAIL ?? '').trim().toLowerCase();
const password = args.password ?? process.env.PLATFORM_BOOTSTRAP_PASSWORD ?? '';
const name = (args.name ?? process.env.PLATFORM_BOOTSTRAP_NAME ?? 'Platform Admin').trim();
const role = (args.role ?? process.env.PLATFORM_BOOTSTRAP_ROLE ?? 'SUPER_ADMIN').trim().toUpperCase();
const rotatePassword =
  args.rotatePassword === true ||
  process.env.PLATFORM_BOOTSTRAP_ROTATE_PASSWORD === 'true';

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  fail('Set PLATFORM_BOOTSTRAP_EMAIL (or --email) to a valid email address.');
}
if (!password || password.length < 12) {
  fail('Set PLATFORM_BOOTSTRAP_PASSWORD (or --password) to at least 12 characters.');
}
if (!['SUPER_ADMIN', 'SUPPORT'].includes(role)) {
  fail('PLATFORM_BOOTSTRAP_ROLE must be SUPER_ADMIN or SUPPORT.');
}

const prisma = new PrismaClient();

try {
  const existing = await prisma.platformUser.findUnique({ where: { email } });
  if (existing) {
    await prisma.platformUser.update({
      where: { id: existing.id },
      data: {
        name,
        role,
        emailVerifiedAt: existing.emailVerifiedAt ?? new Date(),
        ...(rotatePassword
          ? {
              passwordHash: await argon2.hash(password, {
                type: argon2.argon2id,
                memoryCost: 65_536,
                timeCost: 3,
                parallelism: 1,
              }),
            }
          : {}),
      },
    });
    process.stdout.write(
      `${rotatePassword ? 'Updated password for' : 'Kept existing password for'} platform ${role} ${email}\n`,
    );
  } else {
    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 65_536,
      timeCost: 3,
      parallelism: 1,
    });
    await prisma.platformUser.create({
      data: {
        email,
        name,
        passwordHash,
        role,
        emailVerifiedAt: new Date(),
      },
    });
    process.stdout.write(`Created platform ${role} ${email}\n`);
  }
} catch (error) {
  process.stderr.write(`Platform bootstrap failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
