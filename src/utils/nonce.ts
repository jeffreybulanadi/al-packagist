import { randomBytes } from 'crypto';

/**
 * Generates a cryptographically secure nonce for use in Content Security Policy headers.
 * Uses Node.js crypto.randomBytes instead of Math.random() for proper entropy.
 */
export function getNonce(): string {
  return randomBytes(16).toString('hex');
}
