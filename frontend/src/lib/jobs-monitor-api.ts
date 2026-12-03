import { apiRequest } from './api';

export interface JobQueue {
  key: string; title: string; pending: number; overdue: number; failed: number; uncertain: number;
  enabled: boolean; oldest_at: string | null; oldest_age_seconds: number | null;
  state: 'attention' | 'disabled' | 'pending' | 'ok';
}
export interface JobsSnapshot {
  collected_at: string; mode: 'cron' | 'celery' | 'disabled'; status: 'attention' | 'ok';
  warning_after_seconds: number; worker_responding: boolean | null;
  cron: { status: 'missing' | 'invalid' | 'stale' | 'running' | 'failed' | 'ok' | 'not_required';
    started_at: string | null; finished_at: string | null; age_seconds: number | null;
    counts: Record<string, number>; errors: string[]; budget_exhausted: boolean };
  queues: JobQueue[];
}
export function fetchJobsSnapshot(signal: AbortSignal) {
  return apiRequest<JobsSnapshot>('/operations/jobs/monitor/', { authenticated: true, signal, cache: 'no-store' });
}
