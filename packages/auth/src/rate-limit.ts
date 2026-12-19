import { createHash } from "node:crypto";
import { AppError } from "@wakeel/contracts";
import type { Redis } from "ioredis";

/**
 * Counts sign-in attempts that have not succeeded, per key, in a fixed window (build plan 1.2,
 * threat T7, security finding F-03).
 *
 * An attempt is counted before the password is checked, in one Redis step, so requests sent at the
 * same instant cannot all slip past a read that has not yet seen the others' failures. A success
 * takes its attempt back (`succeeded`), and so does a refusal that was not a wrong password
 * (`release`), so only failures stay counted. Keys are hashed, so Redis never holds an address.
 */
export interface AttemptLimiter {
  /** Counts one attempt; throws `rate_limited` with the seconds left once the window is used up. */
  reserve(key: string): Promise<void>;
  /** Takes back an attempt that did not fail (for example, a suspended account). */
  release(key: string): Promise<void>;
  /** A success: clears the count when `clear`, else takes back this attempt only. */
  succeeded(key: string, clear: boolean): Promise<void>;
}

export interface AttemptLimiterOptions {
  prefix: string;
  max: number;
  windowSeconds: number;
}

export function createAttemptLimiter(redis: Redis, options: AttemptLimiterOptions): AttemptLimiter {
  const keyFor = (key: string) =>
    `auth:${options.prefix}:${createHash("sha256").update(key.trim().toLowerCase()).digest("hex")}`;
  const takeBack = async (key: string) => {
    const k = keyFor(key);
    // Never below zero, so a take-back after the window rolled over cannot bank spare attempts.
    if (Number(await redis.decr(k)) < 0) await redis.del(k);
  };

  return {
    async reserve(key) {
      const k = keyFor(key);
      // The window starts at the first attempt; later attempts do not extend it.
      const [[, count], , [, ttl]] = (await redis
        .multi()
        .incr(k)
        .expire(k, options.windowSeconds, "NX")
        .ttl(k)
        .exec()) as [[unknown, number], unknown, [unknown, number]];
      if (count > options.max) {
        // This attempt was refused, not tried: it does not count against the next window.
        await takeBack(key);
        throw new AppError("rate_limited", { retryAfter: ttl > 0 ? ttl : options.windowSeconds });
      }
    },
    release: takeBack,
    async succeeded(key, clear) {
      if (clear) await redis.del(keyFor(key));
      else await takeBack(key);
    },
  };
}

/**
 * Caps how often one account may ask for another verification link.
 *
 * Without it, the resend button is a way to make Wakeelk send mail to any address an attacker can
 * register, as fast as they can click — expensive for us and, to the person receiving it, abuse
 * coming from our domain. The counter is keyed by the account rather than the address, because the
 * address is what the attacker varies.
 */
export interface ActionLimiter {
  /** Throws `rate_limited` with the seconds left once the allowance is used up. */
  check(subject: string): Promise<void>;
  record(subject: string): Promise<void>;
}

export interface ActionLimiterOptions {
  prefix: string;
  max: number;
  windowSeconds: number;
}

export function createActionLimiter(redis: Redis, options: ActionLimiterOptions): ActionLimiter {
  const keyFor = (subject: string) => `auth:${options.prefix}:${createHash("sha256").update(subject).digest("hex")}`;

  return {
    async check(subject) {
      const key = keyFor(subject);
      const [count, ttl] = await Promise.all([redis.get(key), redis.ttl(key)]);
      if (Number(count ?? 0) >= options.max) {
        throw new AppError("rate_limited", { retryAfter: ttl > 0 ? ttl : options.windowSeconds });
      }
    },
    async record(subject) {
      const key = keyFor(subject);
      // The window starts at the first send; later ones do not extend it.
      await redis.multi().incr(key).expire(key, options.windowSeconds, "NX").exec();
    },
  };
}
