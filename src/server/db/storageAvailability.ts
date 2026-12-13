import { logServerWarn } from '../security/safeLogger.ts';

export type StorageAvailabilityStatus =
  | 'unknown'
  | 'available'
  | 'missing_table'
  | 'degraded_connection';

export function isUndefinedTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: unknown; cause?: { code?: unknown } };
  return errObj.code === '42P01' || errObj.cause?.code === '42P01';
}

export class StorageAvailabilityGate {
  private status: StorageAvailabilityStatus = 'unknown';
  private nextProbeAt = 0;
  private missingTableLogged = false;
  private readonly missingTableCooldownMs: number;
  private readonly label: string;

  constructor(label: string, missingTableCooldownMs = 30_000) {
    this.label = label;
    this.missingTableCooldownMs = Math.max(0, Math.floor(missingTableCooldownMs));
  }

  public getStatus(): StorageAvailabilityStatus {
    return this.status;
  }

  public canAttempt(force = false): boolean {
    if (force || this.status !== 'missing_table') {
      return true;
    }
    return Date.now() >= this.nextProbeAt;
  }

  public markAvailable(): void {
    this.status = 'available';
    this.nextProbeAt = 0;
    this.missingTableLogged = false;
  }

  public markMissingTable(): void {
    this.status = 'missing_table';
    this.nextProbeAt = Date.now() + this.missingTableCooldownMs;
    if (!this.missingTableLogged) {
      this.missingTableLogged = true;
      logServerWarn(
        `${this.label}: storage table missing (42P01); pausing writes for ${this.missingTableCooldownMs}ms until migrations are applied.`,
        new Error('PostgreSQL error 42P01 (undefined_table)')
      );
    }
  }

  public markTransientFailure(): void {
    if (this.status !== 'missing_table') {
      this.status = 'degraded_connection';
    }
    this.nextProbeAt = 0;
  }
}
