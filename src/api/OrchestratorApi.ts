import type {
  AccessRule, Agent, AuditFilter, AuditReport, Automation, AutomationInput, AutomationRun, Dashboard, Diff, Doc, DocProgress, DocSource, Draft, DraftInput,
  LoginInfo, ModelChoice, ModelProgress, NewAccount, RemovedDoc, Review, Role, RunEvent, RunInput, Session, SessionDetail, SessionFilter, Settings, SettingsChange, StorageStats,
  SystemInfo, TestEvent, UpdateBatch, User, Worktree,
} from '../domain/types';

/**
 * Everything the interface needs from a backend. Screens use nothing else, so a
 * Tauri or localhost adapter only has to implement this interface.
 *
 * Any method may reject with an ApiError; its message is shown to the user as is.
 */
export interface OrchestratorApi {
  /** Rejects with "no-account" on a computer that has not been set up yet, and with "signed-out" when nobody is logged in. */
  session(): Promise<{ user: User; role: Role; workspace: string }>;
  /** The first and only account of this computer. It is an administrator, and is logged in straight away. */
  createAccount(account: NewAccount): Promise<void>;
  /** Rejects with "no-account" like `session`. */
  loginInfo(): Promise<LoginInfo>;
  /** `name` is only needed when `loginInfo` gives none. After 5 wrong tries in a row it rejects with "locked" for 30 seconds. */
  login(password: string, name?: string): Promise<void>;
  /** Stops every run and ends the session. Nothing is deleted. */
  logout(): Promise<void>;
  installModel(choice: ModelChoice, file?: File): AsyncIterable<ModelProgress>;

  // Home. The screen reads systemInfo every 3 seconds while it is open.
  /** Null while nothing can read this computer. */
  systemInfo(): Promise<SystemInfo | null>;
  dashboard(): Promise<Dashboard>;

  // Chat
  startRun(input: RunInput): AsyncIterable<RunEvent>;
  stopRun(runId: string): Promise<void>;
  /** Stops every run, whether a person or an automation started it. */
  stopAll(): Promise<void>;
  decideAction(id: string, d: 'approve' | 'change' | 'cancel'): Promise<void>;
  confirmSystemChange(actionId: string, password: string): Promise<void>;
  undo(actionId: string): Promise<void>;
  saveOutput(runId: string): Promise<void>;

  // Documents. Every document goes through Queued, Reading, Indexing and Ready.
  listDocuments(): Promise<Doc[]>;
  addDocuments(files: File[], o: { source: DocSource }): AsyncIterable<DocProgress>;
  /** Reads a document that needs attention again. */
  readAgain(id: string): AsyncIterable<DocProgress>;
  unlockDocument(id: string, password: string): Promise<void>;
  /** "keep one" drops the new copy of a duplicate; "replace" drops the old one. */
  resolveDocument(id: string, how: 'fix' | 'use as is' | 'skip' | 'keep one' | 'replace'): Promise<void>;
  removeDocument(id: string): Promise<void>;
  restoreDocument(id: string): Promise<void>;
  listRemovedDocuments(): Promise<RemovedDoc[]>;
  storageStats(): Promise<StorageStats>;

  // Agents
  listAgents(): Promise<Agent[]>;
  createDraft(input: DraftInput): Promise<Draft>;
  getDraft(id: string): Promise<Draft>;
  updateDraft(id: string, change: { name?: string; instructions?: string }): Promise<Draft>;
  testDraft(id: string, sampleDocId?: string): AsyncIterable<TestEvent>;
  submitForApproval(id: string, approver: string, note?: string): Promise<void>;
  /** Asks an approver to let automations start this agent. */
  requestAutoRuns(agentId: string): Promise<void>;
  getReview(id: string): Promise<Review>;
  approve(id: string, password: string): Promise<void>;
  requestChanges(id: string, note: string): Promise<void>;
  rollBack(agentId: string, version: number): Promise<void>;
  listUpdates(): Promise<UpdateBatch[]>;
  approveUpdates(id: string): Promise<void>;

  // Automations
  listAutomations(): Promise<Automation[]>;
  /** Rejects when the agent isn't live or isn't approved to run on its own. */
  saveAutomation(a: AutomationInput): Promise<Automation>;
  setAutomationState(id: string, s: 'on' | 'paused'): Promise<void>;
  runAutomationNow(id: string): AsyncIterable<RunEvent>;
  listAutomationRuns(id: string): Promise<AutomationRun[]>;
  deleteAutomation(id: string): Promise<void>;
  scheduler(): Promise<{ on: boolean }>;
  setScheduler(on: boolean): Promise<void>;

  // Sessions and worktrees
  listSessions(f: SessionFilter): Promise<Session[]>;
  openSession(id: string): Promise<SessionDetail>;
  archiveSession(id: string, archived: boolean): Promise<void>;
  deleteSession(id: string): Promise<void>;
  restoreSession(id: string): Promise<void>;
  listWorktrees(): Promise<Worktree[]>;
  getWorktreeDiff(id: string): Promise<Diff>;
  /**
   * An approver merges another person's changes with their password. Anyone
   * else's request is sent for approval, and nothing is merged yet.
   */
  mergeWorktree(id: string, password?: string): Promise<void>;
  discardWorktree(id: string): Promise<void>;

  // Audit log
  audit(f: AuditFilter): Promise<AuditReport>;
  /** The filtered history as a text file. */
  saveReport(f: AuditFilter): Promise<{ name: string; text: string }>;

  // Settings. Only administrators can change access, people and storage.
  settings(): Promise<Settings>;
  changeSettings(change: SettingsChange): Promise<void>;
  access(): Promise<AccessRule[]>;
  /** Changes a rule, or adds it when its id is new. */
  updateAccess(rule: AccessRule): Promise<void>;
}

export type ApiErrorCode = 'no-account' | 'signed-out' | 'password' | 'locked' | 'not-allowed' | 'not-found' | 'unavailable';

export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    /** Only with "locked": seconds until it is worth trying again. */
    readonly retryIn?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
export const messageOf = (e: unknown) =>
  e instanceof Error ? e.message : 'Something went wrong. Nothing was changed. Try again.';
