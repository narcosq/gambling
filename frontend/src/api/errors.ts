/* ============================================================
   AURUM — typed API error mapped from RFC7807 problem details.
   ============================================================ */
import type { ProblemDetail } from './types';

export class ApiError extends Error {
  readonly status: number;
  readonly problem: ProblemDetail;

  constructor(status: number, problem: ProblemDetail) {
    super(problem.detail || problem.title || `Request failed (${status})`);
    this.name = 'ApiError';
    this.status = status;
    this.problem = problem;
  }

  /** A human-friendly message suitable for a toast. */
  get toastMessage(): string {
    return this.problem.detail || this.problem.title || this.message;
  }

  get isAuth(): boolean {
    return this.status === 401;
  }
}
