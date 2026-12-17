import {
  validateLifecycleTransition,
  isRecordClosed,
  isIdempotentTargetReached,
  CLOSURE_EVENTS,
  IDEMPOTENT_EVENTS,
} from './studentLifecycle';
import type { LifecycleTxDeps } from './lifecycleTransaction';

/** Single wiring of the lifecycle engine used by every API pathway (one authoritative engine). */
export const LIFECYCLE_DEPS: LifecycleTxDeps = {
  validateLifecycleTransition,
  isRecordClosed,
  isIdempotentTargetReached,
  closureEvents: CLOSURE_EVENTS,
  idempotentEvents: IDEMPOTENT_EVENTS,
};

/** Admin detection shared by lifecycle pathways (unchanged semantics from the existing route). */
export function isLifecycleAdmin(user: { business_profile?: string; technical_roles?: string[] }): boolean {
  const roles = user.technical_roles || [];
  return user.business_profile === 'Admin' || roles.includes('admin') || roles.includes('lh_security_admin');
}

/** Postgres unique-violation (e.g. concurrent same Idempotency-Key) -> 409 instead of 500. */
export function isUniqueViolation(err: any): boolean {
  return err?.code === '23505' || /duplicate key value|uq_sle_candidate_idempotency/i.test(String(err?.message || ''));
}
