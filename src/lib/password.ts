import bcrypt from 'bcryptjs';

/**
 * bcryptjs is used instead of the native `bcrypt` binding so the project
 * installs cleanly on every platform (including Windows) without a compiler.
 */

const SALT_ROUNDS = 10;

export async function hashPassword(plaintext: string): Promise<string> {
  return bcrypt.hash(plaintext, SALT_ROUNDS);
}

export async function verifyPassword(plaintext: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plaintext, hash);
}
