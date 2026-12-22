import type {
  AccessRule, Agent, Doc, DocProgress, Draft, DraftInput, ModelChoice, ModelProgress, PastRun, PrivacyReport,
  RecentItem, Review, ReviewRequest, Role, RunEvent, RunInput, Schedule, SearchHit, Settings, SettingsChange,
  TestEvent, UpdateBatch, User,
} from '../domain/types';

/**
 * Everything the interface needs from a backend. Screens use nothing else, so a
 * Tauri or localhost adapter only has to implement this interface.
 *
 * Any method may reject with an ApiError; its message is shown to the user as is.
 */
export interface OrchestratorApi {
  /** Rejects with code "no-account" on a computer that has not been set up yet. */
  session(): Promise<{ user: User; role: Role }>;

  listDocuments(): Promise<Doc[]>;
  addDocuments(files: File[]): AsyncIterable<DocProgress>;

  startRun(input: RunInput): AsyncIterable<RunEvent>;
  decideAction(id: string, d: 'approve' | 'change' | 'cancel'): Promise<void>;
  undo(actionId: string): Promise<void>;
  stopAll(): Promise<void>;

  listAgents(): Promise<Agent[]>;
  createDraft(input: DraftInput): Promise<Draft>;
  testDraft(id: string, sampleDocId?: string): AsyncIterable<TestEvent>;
  submitForApproval(id: string, approver: string, note?: string): Promise<void>;
  getReview(id: string): Promise<Review>;
  approve(id: string, password: string): Promise<void>;
  requestChanges(id: string, note: string): Promise<void>;
  rollBack(agentId: string, version: number): Promise<void>;
  listUpdates(): Promise<UpdateBatch[]>;
  approveUpdates(id: string): Promise<void>;

  privacy(): Promise<PrivacyReport>;
  access(): Promise<AccessRule[]>;
  search(q: string): Promise<SearchHit[]>;
  settings(): Promise<Settings>;

  // Additions to the interface in the brief. Each one backs an action the brief
  // asks for on a screen that the methods above have no way to carry out.

  /** First run. */
  createAccount(name: string, password: string): Promise<void>;
  installModel(choice: ModelChoice, file?: File): AsyncIterable<ModelProgress>;

  /** Home. */
  listRecent(): Promise<RecentItem[]>;
  listReviews(): Promise<ReviewRequest[]>;

  /** Chat. */
  openPastRun(runId: string): Promise<PastRun>;
  stopRun(runId: string): Promise<void>;
  saveOutput(runId: string): Promise<void>;
  confirmSystemChange(actionId: string, password: string): Promise<void>;

  /** Documents. */
  unlockDocument(id: string, password: string): Promise<void>;
  resolveDocument(id: string, how: 'fix' | 'use as is' | 'skip'): Promise<void>;

  /** Agents. */
  getDraft(id: string): Promise<Draft>;
  updateDraft(id: string, change: { name?: string; instructions?: string }): Promise<Draft>;
  setSchedule(agentId: string, schedule: Schedule | null): Promise<void>;

  /** Privacy and Settings, administrators only except models. */
  saveReport(): Promise<void>;
  updateAccess(rule: AccessRule): Promise<void>;
  changeSettings(change: SettingsChange): Promise<void>;
}

export type ApiErrorCode = 'no-account' | 'password' | 'not-allowed' | 'not-found' | 'unavailable';

export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
export const messageOf = (e: unknown) =>
  e instanceof Error ? e.message : 'Something went wrong. Nothing was changed. Try again.';
