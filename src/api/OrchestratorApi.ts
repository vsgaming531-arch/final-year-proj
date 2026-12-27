import type {
  AccessRule, Agent, AllowedProgram, AuditFilter, AuditReport, Automation, AutomationInput, AutomationRun, BackupInfo, ConfigPlan, Dashboard, Diff, Doc, DocProgress, DocSource, Draft, DraftInput,
  LogFilter, LoginInfo, LogLine, ModelChoice, ModelProgress, NewAccount, ProgramPolicy, ProgramRules, RemovedDoc, Review, Role, RunEvent, RunInput, ScheduleCheck, Session, SessionDetail,
  SessionFilter, Settings, SettingsChange, Skill, SkillState, StorageStats, SystemCheck, SystemInfo, TestEvent, TextFile, ToolEvent, UpdateBatch, Usage, UsageRange, User, Worktree,
} from '../domain/types';

/**
 * Everything the interface needs from a backend. Screens use nothing else, so a
 * Tauri or localhost adapter only has to implement this interface.
 *
 * Any method may reject with an ApiError; its message is shown to the user as is.
 * A save takes the `rev` it started from and returns the new one. It rejects with "conflict" when that `rev` is old.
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
  /** Runs over the last days, today included. */
  usage(range: UsageRange): Promise<Usage>;

  // Chat
  startRun(input: RunInput): AsyncIterable<RunEvent>;
  /** What agents did in a session, the oldest first. Never holds text from a file. */
  listToolEvents(sessionId: string): Promise<ToolEvent[]>;
  /** Stops the work in one session. Other sessions go on. */
  abortRun(sessionId: string): Promise<void>;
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
  updateDraft(id: string, change: { name?: string; instructions?: string }, rev: number): Promise<Draft>;
  /** Also tests a skill that is a draft. */
  testDraft(id: string, sampleDocId?: string): AsyncIterable<TestEvent>;
  /** Also sends a skill that is a draft. */
  submitForApproval(id: string, approver: string, note?: string): Promise<void>;
  /** Asks an approver to let automations start this agent. */
  requestAutoRuns(agentId: string): Promise<void>;
  getReview(id: string): Promise<Review>;
  approve(id: string, password: string): Promise<void>;
  requestChanges(id: string, note: string): Promise<void>;
  rollBack(agentId: string, version: number): Promise<void>;
  listUpdates(): Promise<UpdateBatch[]>;
  approveUpdates(id: string): Promise<void>;

  // Skills
  /** Suggested ones are only included while suggestions are on. */
  listSkills(): Promise<Skill[]>;
  /** Turning on a skill that needs more access than was approved starts a review instead, and returns its id. */
  setSkillState(id: string, state: SkillState): Promise<{ reviewId?: string }>;
  removeSkill(id: string): Promise<void>;
  /** The skill arrives as a draft. */
  importSkill(file: File): Promise<Skill>;

  // Automations
  listAutomations(): Promise<Automation[]>;
  /** Rejects when the agent isn't live or isn't approved to run on its own. */
  saveAutomation(a: AutomationInput): Promise<Automation>;
  /** Checks an advanced schedule. */
  validateSchedule(expr: string): Promise<ScheduleCheck>;
  setAutomationState(id: string, s: 'on' | 'paused'): Promise<void>;
  runAutomationNow(id: string): AsyncIterable<RunEvent>;
  listAutomationRuns(id: string): Promise<AutomationRun[]>;
  deleteAutomation(id: string): Promise<void>;
  scheduler(): Promise<{ on: boolean }>;
  setScheduler(on: boolean): Promise<void>;

  // Sessions and worktrees
  listSessions(f: SessionFilter): Promise<Session[]>;
  openSession(id: string): Promise<SessionDetail>;
  /** Opens a session to carry on with it. Work that was stopped starts again. */
  resumeSession(id: string): Promise<SessionDetail>;
  pinSession(id: string, pinned: boolean): Promise<void>;
  renameSession(id: string, name: string): Promise<void>;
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
  saveReport(f: AuditFilter): Promise<TextFile>;
  /**
   * For administrators and engineers. The first list holds what is there already, and may be empty; each one after it
   * holds new lines. The newest line comes first.
   */
  streamLogs(f: LogFilter): AsyncIterable<LogLine[]>;
  exportLogs(f: LogFilter): Promise<TextFile>;

  // Settings. Only administrators can change access, people and storage.
  settings(): Promise<Settings>;
  changeSettings(change: SettingsChange, rev: number): Promise<{ rev: number }>;
  access(): Promise<AccessRule[]>;
  /** Changes a rule, or adds it when its id is new. */
  updateAccess(rule: AccessRule): Promise<{ rev: number }>;
  /** For administrators. */
  listPrograms(): Promise<ProgramRules>;
  /** Adding a program needs the password of the administrator. */
  savePrograms(list: AllowedProgram[], policy: ProgramPolicy, o: { rev: number; password?: string }): Promise<{ rev: number }>;
  /** Tries the engine, the memory, the disk and every model. */
  checkSystem(): AsyncIterable<SystemCheck>;

  // Backup and configuration. For administrators.
  /** Everything except the models, locked with this password. */
  createBackup(password: string): Promise<TextFile>;
  /** Also works on a computer that has no account yet, like `restoreBackup`. Changes nothing. */
  openBackup(text: string, password: string): Promise<BackupInfo>;
  /** Stops every run, replaces everything and ends the session. Models that are here stay. */
  restoreBackup(text: string, password: string): Promise<void>;
  /** Settings, folder access and allowed programs. Never holds people, documents or passwords. */
  exportConfig(): Promise<TextFile>;
  /** Says what `importConfig` would do. Changes nothing. */
  checkConfig(text: string): Promise<ConfigPlan>;
  /** Needs the password of the administrator. Anything the file leaves out stays as it is. */
  importConfig(text: string, password: string): Promise<void>;
}

export type ApiErrorCode = 'no-account' | 'signed-out' | 'password' | 'locked' | 'not-allowed' | 'not-found' | 'conflict' | 'unavailable';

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
export const isConflict = (e: unknown) => e instanceof ApiError && e.code === 'conflict';
export const messageOf = (e: unknown) =>
  e instanceof Error ? e.message : 'Something went wrong. Nothing was changed. Try again.';
