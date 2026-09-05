import { track } from '@vercel/analytics'
import { referralSource } from './referral'

/** Fire-and-forget product event (Vercel Web Analytics custom event). No-ops in dev and
 * never throws — instrumentation must not be able to break a user flow. */
export function trackEvent(name: string, data?: Record<string, string | number | boolean>) {
  if (!import.meta.env.PROD) return
  try {
    track(name, { ...data, referral: referralSource() })
  } catch {
    // analytics blocked (adblock, offline) — fine
  }
}
