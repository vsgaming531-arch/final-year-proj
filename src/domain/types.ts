/** Dates are ISO strings everywhere; the interface formats them with `formatWhen`. */

export type Role = 'Office staff' | 'Engineer' | 'Supervisor' | 'Administrator';
export const ROLES: Role[] = ['Office staff', 'Engineer', 'Supervisor', 'Administrator'];

export interface User {
  id: string;
  name: string;
  /** The face this person chose. Left out while their initials are shown. */
  avatar?: string;
}
export interface Person extends User {
  role: Role;
}

// Permissions ---------------------------------------------------------------

export type Permission = 'look' | 'change' | 'run' | 'system';
export interface FolderAccess {
  folder: string;
  can: Permission[];
}
export type Sensitivity = 'Normal' | 'Confidential';
/**
 * `rev` counts the saved versions of a record. A save sends the one it started from, and is refused with
 * "conflict" when someone else saved in between. A record that is new has 0.
 */
export type AccessRule =
  | { kind: 'folder'; id: string; folder: string; files?: number; sensitivity: Sensitivity; can: Permission[]; rev: number }
  | { kind: 'app'; id: string; app: string; use: string; allowed: boolean; rev: number };

/** When agents may run programs in the sealed area. */
export type ProgramPolicy = 'ask' | 'list' | 'never';
export interface AllowedProgram {
  id: string;
  name: string;
  /** The only folder it may run in without asking. */
  folder: string;
}
export interface ProgramRules {
  policy: ProgramPolicy;
  list: AllowedProgram[];
  rev: number;
}

// Documents -----------------------------------------------------------------

export type DocStatus = 'queued' | 'reading' | 'indexing' | 'ready' | 'attention' | 'locked' | 'duplicate';
export type DocSource = 'upload' | 'chat';
export interface Doc {
  id: string;
  name: string;
  /** Left out until something has counted the pages. */
  pageCount?: number;
  sizeMB: number;
  addedAt: string;
  source: DocSource;
  madeByYou?: boolean;
  status: DocStatus;
  pagesRead?: number;
  /** How much of the file is indexed, from 0 to 1. */
  indexed?: number;
  /** What is wrong with the file, in plain words. */
  problem?: string;
  /** Set when the status is "duplicate": the document that is already here. */
  duplicateOf?: string;
  /** Attached in Chat while automatic saving is off. Never listed in Documents. */
  temporary?: boolean;
  heading: string;
  pages: { page: number; lines: string[] }[];
  /** Sessions whose answers used this document. */
  usedIn: { sessionId: string; title: string }[];
}
export interface RemovedDoc {
  id: string;
  name: string;
  removedAt: string;
}
export interface DocProgress {
  doc: Doc;
}
export interface StorageStats {
  ready: number;
  /** Waiting, being read or being indexed. */
  reading: number;
  attention: number;
  locked: number;
  sizeMB: number;
}

// Chat runs -----------------------------------------------------------------

export interface Attachment {
  docId: string;
  name: string;
  /** Added from Chat and kept in Documents. */
  saved?: boolean;
}
export interface RunInput {
  text: string;
  file?: Attachment;
  agentId?: string;
  /** The conversation this belongs to. Left out for a new one. */
  sessionId?: string;
  /** The documents an answer may use. Left out for all of them. */
  scope?: string[];
  /** How to carry on after a page could not be read. */
  unreadablePage?: 'replace' | 'skip';
  /** The model to use. Left out for the one the engine picks. */
  model?: string;
  ask?: AskBefore;
}
/** Whether small changes wait for the person too. Programs, computer settings and changes to many files always do. */
export type AskBefore = 'always' | 'big';
/** Moving or changing more files than this is a big change. */
export const BIG_CHANGE = 5;

export type ToolResult = 'Allowed' | 'Blocked' | 'Waiting for you' | 'Stopped';
/**
 * One thing an agent did, or is doing. It holds names and counts only, and never any text from a file,
 * because it is shown and kept outside the document.
 */
export interface ToolEvent {
  id: string;
  runId: string;
  at: string;
  /** In plain words: "Reading Plan.pdf, page 3". */
  doing: string;
  folder?: string;
  result: ToolResult;
  /** It has not finished yet. */
  working: boolean;
  facts: { label: string; value: string }[];
}
export type StepStatus = 'done' | 'now' | 'next';
export interface Step {
  /** Wording while it is happening, for example "Reading the scan". */
  doing: string;
  /** Wording once it is finished, for example "Read the scan". */
  done: string;
  status: StepStatus;
}
export interface Finding {
  title: string;
  text: string;
  source: { docId: string; name: string; page: number };
}
export interface OutputFile {
  name: string;
  size: string;
  heading: string;
  lines: string[];
  saved: boolean;
}
export type RunResult =
  | {
      kind: 'answer';
      summary: string;
      findings: Finding[];
      file?: OutputFile;
      details: { model: string; check: string; time: string };
      /** Set when the answer was longer than Settings allow. */
      shortened?: { words: number; leftOut: number };
    }
  | { kind: 'files'; actionId: string; moved: number; folder: string; undone: boolean }
  | { kind: 'program'; output: string }
  | { kind: 'system'; done: string };

export type PendingAction =
  | { kind: 'move'; id: string; agent: string; moves: { from: string; to: string }[] }
  | { kind: 'program'; id: string; program: string; folder: string; command: string; purpose: string }
  | { kind: 'system'; id: string; title: string; effect: string };

export interface RunProblem {
  title: string;
  text: string;
  page: number;
}
export interface RunBlock {
  text: string;
  canSaveNote: boolean;
  contact?: { name: string; role: string };
}
export type RunEvent =
  | { type: 'started'; runId: string; sessionId: string; title: string; agentId?: string }
  /** Sent when a tool call starts and again when it changes, with the same id. */
  | { type: 'tool'; tool: ToolEvent }
  | { type: 'steps'; steps: Step[] }
  | { type: 'needsApproval'; action: PendingAction }
  | { type: 'result'; result: RunResult }
  | { type: 'error'; problem: RunProblem }
  | { type: 'blocked'; block: RunBlock }
  | { type: 'failed'; reason: string }
  | { type: 'cancelled' };

// Sessions --------------------------------------------------------------------

export type SessionStatus = 'Working' | 'Done' | 'Needs approval' | 'Failed' | 'Blocked' | 'Stopped';
/** One conversation with an agent. */
export interface Session {
  id: string;
  title: string;
  agentId?: string;
  agent: string;
  /** "main" for your real files, or the name of a worktree. */
  place: string;
  at: string;
  status: SessionStatus;
  archived: boolean;
  /** Started by an automation, not by a person. */
  background: boolean;
  /** No agent has picked it up. */
  unrouted: boolean;
  pinned: boolean;
  /** How long agents worked in it. */
  seconds: number;
  /** How much the model read and wrote. */
  words: number;
}
export interface SessionFilter {
  show: 'current' | 'archived' | 'all';
  agent?: string;
  name?: string;
  background: boolean;
  completed: boolean;
  unrouted: boolean;
}
export interface PastTurn {
  runId: string;
  title: string;
  input: RunInput;
  /** The event the work ended with. */
  end: RunEvent;
}
export interface SessionDetail {
  id: string;
  title: string;
  agentId?: string;
  turns: PastTurn[];
  /** Work that was waiting for a decision. Starting it again asks the question again. */
  resume?: RunInput;
}

export type WorktreeState = 'Has changes' | 'Clean' | 'Ready to merge' | 'Merged';
export interface Worktree {
  id: string;
  name: string;
  agent: string;
  folder: string;
  owner: User;
  state: WorktreeState;
  filesChanged: number;
  sentForApproval: boolean;
}
export interface Diff {
  files: { name: string; lines: string[] }[];
}

// Automations -----------------------------------------------------------------

/** `day` counts from Sunday, 0 to 6. */
export type When =
  | { kind: 'day'; time: string }
  | { kind: 'weekday'; time: string }
  | { kind: 'week'; day: number; time: string }
  | { kind: 'hours'; every: number }
  /** Five fields: minute, hour, day of the month, month and day of the week. */
  | { kind: 'custom'; expr: string };
/** The next three start times, or what is wrong in plain words. */
export type ScheduleCheck = { ok: true; next: string[] } | { ok: false; problem: string };
export interface AutomationInput {
  /** Set when an automation that exists is changed. */
  id?: string;
  name: string;
  agentId: string;
  task: string;
  when: When;
  /** Run when the computer starts if it was off at the time. */
  catchUp: boolean;
  rev: number;
}
export interface Automation extends AutomationInput {
  id: string;
  agent: string;
  folders: FolderAccess[];
  state: 'on' | 'paused';
  running: boolean;
  nextAt?: string;
  last?: { result: 'Done' | 'Failed'; reason?: string };
}
export interface AutomationRun {
  id: string;
  at: string;
  result: 'Done' | 'Failed' | 'Stopped' | 'Working';
  seconds: number;
  reason?: string;
  sessionId: string;
}

// Home ------------------------------------------------------------------------

export interface SystemInfo {
  name: string;
  online: boolean;
  platform: string;
  os: string;
  processor: string;
  version: string;
  cpu: { cores: number; load: number };
  memory: { usedGB: number; totalGB: number };
  disk: { freeGB: number; totalGB: number };
  engine: { online: boolean; model: string; size: string };
}
export type AttentionItem =
  | { kind: 'review'; id: string; agent: string; from: string }
  | { kind: 'worktree'; id: string; name: string; from: string }
  | { kind: 'automation'; id: string; name: string; reason: string }
  | { kind: 'document'; id: string; name: string; problem: string }
  | { kind: 'update'; id: string; title: string; agents: number };
export interface Dashboard {
  agentsLive: number;
  runsToday: number;
  documentsReady: number;
  documentsReading: number;
  nextAutomation?: { name: string; at: string };
  /** Left out for people who can't approve. */
  waitingForApproval?: number;
  blockedToday: number;
  attention: AttentionItem[];
  /** The newest first, at most five. */
  recentRuns: Session[];
}
export type UsageRange = 7 | 14 | 30;
/** Covers what the person who is signed in asked for, and what automations did. */
export interface Usage {
  /** One for each day of the range, the oldest first. Days are "2026-12-22". */
  days: { day: string; runs: number }[];
  words: number;
  averageSeconds: number;
  busiest?: { agent: string; runs: number };
}

// Agents --------------------------------------------------------------------

export type AgentStatus = 'Live' | 'Draft' | 'Waiting for approval' | 'Suspended';
export interface AgentVersion {
  version: number;
  at: string;
  note: string;
}
/** Whether automations may start the agent with nobody at the computer. */
export type AutoRuns = 'no' | 'waiting' | 'approved';
export interface Agent {
  id: string;
  name: string;
  job: string;
  owner: User;
  status: AgentStatus;
  /** The version in use. 0 means it has never been live. */
  version: number;
  versions: AgentVersion[];
  access: FolderAccess[];
  approval?: { by: string; at: string };
  autoRuns: AutoRuns;
  /** Set when an approver said no to automatic runs. */
  autoRunsNote?: { by: string; note: string };
  hasReview: boolean;
  changeRequest?: { by: string; note: string };
  suggestion?: string;
}

/** Only shown when the Advanced switch is on. */
export interface AdvancedInfo {
  draftName: string;
  changes: { id: string; text: string }[];
  diff: string[];
}
export interface DraftInput {
  description: string;
  access: FolderAccess[];
  skillFile?: string;
  /** The draft to write again, when someone goes back to change what they asked for. */
  replaces?: string;
  /** The version of the draft that `replaces` names. */
  rev?: number;
  /** Set when the draft improves an agent that already exists. */
  basedOn?: string;
  /** Keeps someone's own version next to a draft that changed under them. */
  copyOf?: { name: string; job: string; instructions: string };
}
export interface Draft extends DraftInput {
  id: string;
  name: string;
  job: string;
  instructions: string;
  risk: Risk;
  requiredApprovers: number;
  advanced: AdvancedInfo;
  rev: number;
}
export interface TestResult {
  name: string;
  passed: boolean;
  security: boolean;
  detail: string;
}
export type TestEvent =
  | { type: 'running'; name: string }
  | { type: 'finished'; result: TestResult }
  | { type: 'done'; passed: boolean };

export type Risk = 'Low' | 'Medium' | 'High';
export interface Review {
  id: string;
  /** What is being approved: a version of the agent, letting automations start it, or a skill. */
  about: 'agent' | 'automatic runs' | 'skill';
  agentId: string;
  agentName: string;
  isNew: boolean;
  builder: User;
  sentAt: string;
  note: string;
  summary: string[];
  permissionChanges: { folder: string; permission: Permission; change: 'added' | 'removed' }[];
  touches: string[];
  risk: Risk;
  /** Folder name the approver must type when the risk is Medium. */
  confirmFolder?: string;
  requiredApprovers: number;
  approvals: { userId: string; name: string }[];
  tests: TestResult[];
  status: 'waiting' | 'live' | 'changes requested';
  advanced: AdvancedInfo;
}
/** Steps an agent can follow for one kind of task. */
export interface Skill {
  id: string;
  name: string;
  description: string;
  /** "suggested" and "draft" have not been approved yet, so they can't be used. */
  stage: 'suggested' | 'draft' | 'approved';
  status: 'Ready' | 'Needs setup' | 'Disabled';
  agents: User[];
  needs: FolderAccess[];
  /** Folders it needs that are not in Folder access. */
  missing: string[];
  versions: AgentVersion[];
  /** The draft passed its tests. */
  tested: boolean;
  /** The review that waits for a decision. */
  reviewId?: string;
  changeRequest?: { by: string; note: string };
  /** Why it was suggested. */
  reason?: string;
}
/** "draft" takes up a suggestion. */
export type SkillState = 'on' | 'off' | 'draft';

export interface UpdateBatch {
  id: string;
  title: string;
  agents: string[];
}

// Audit log and settings -------------------------------------------------------

export const AUDIT_TYPES = ['Approvals', 'File changes', 'Programs run', 'Documents', 'Automations', 'Blocked'] as const;
export type AuditType = (typeof AUDIT_TYPES)[number] | 'Settings';
export interface Entry {
  id: string;
  at: string;
  who: string;
  /** Left out for what Orchestrator does by itself. */
  whoId?: string;
  what: string;
  type: AuditType;
  result: 'Done' | 'Blocked' | 'Failed' | 'Stopped';
  detail: string;
  fingerprint: string;
  changedLater: boolean;
}
/** Days are "2026-12-22". Anything left out is not filtered. */
export interface AuditFilter {
  type?: (typeof AUDIT_TYPES)[number];
  from?: string;
  to?: string;
  who?: string;
}
export interface AuditReport {
  entries: Entry[];
  verify: 'complete' | 'tampered';
  /** Attempts blocked in the last seven days, whatever the filter is. */
  blocked: number;
}

export const LOG_LEVELS = ['Info', 'Warning', 'Error'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
/** Arrives with file contents and passwords already taken out. */
export interface LogLine {
  id: string;
  at: string;
  level: LogLevel;
  source: string;
  text: string;
}
export interface LogFilter {
  level?: LogLevel;
  text?: string;
}
/** Text to save as a file. */
export interface TextFile {
  name: string;
  text: string;
}

export interface Model {
  id: string;
  name: string;
  use: string;
  size: string;
  technicalName?: string;
}
export interface Settings {
  models: Model[];
  people: Person[];
  storage: { recycleSize: string; recycleFiles: number; undoDays: number };
  suggestions: boolean;
  documents: { saveFromChat: boolean; keepRemovedDays: number };
  /** The model that takes over when the chosen one can't run. */
  fallback: { on: boolean; modelId?: string };
  keepAwake: KeepAwake;
  /** How many agents work at the same time, and how many words an answer may have. 0 means there is no limit. */
  limits: { agents: number; words: number };
  quickEntry: { on: boolean; keys: QuickKeys };
  rev: number;
}
export type KeepAwake = 'never' | 'working' | 'always';
export type QuickKeys = 'Ctrl+Shift+Space' | 'Ctrl+Space' | 'Alt+Q';
/** One thing that was tried on this computer. Sent as "checking" first, then again with the same id. */
export interface SystemCheck {
  id: string;
  name: string;
  /** "unknown" when nothing could try it. */
  status: 'checking' | 'ok' | 'problem' | 'unknown';
  text: string;
}
/** What is in a backup, to show before it replaces anything. */
export interface BackupInfo {
  madeAt: string;
  workspace: string;
  people: number;
  documents: number;
  agents: number;
  automations: number;
  sessions: number;
}
/** What importing a configuration would do, in plain words. */
export interface ConfigPlan {
  changes: string[];
  /** What can't be used on this computer. */
  skipped: string[];
}
export type SettingsChange =
  | { kind: 'role'; userId: string; role: Role }
  | { kind: 'addPerson'; name: string; role: Role }
  | { kind: 'addModel'; fileName: string; sizeMB: number }
  | { kind: 'emptyRecycle' }
  | { kind: 'suggestions'; on: boolean }
  | { kind: 'saveFromChat'; on: boolean }
  | { kind: 'keepRemoved'; days: number }
  | { kind: 'fallback'; on: boolean; modelId?: string }
  | { kind: 'keepAwake'; when: KeepAwake }
  | { kind: 'maxAgents'; count: number }
  | { kind: 'maxWords'; count: number }
  | { kind: 'quickEntry'; on: boolean; keys: QuickKeys }
  /** Of whoever is signed in. */
  | { kind: 'profile'; name: string; avatar?: string };

export type ModelChoice = 'general' | 'light' | 'file';
export interface NewAccount {
  name: string;
  workspace: string;
  password: string;
}
/** What the sign-in screen shows before anyone is signed in. */
export interface LoginInfo {
  workspace: string;
  /** Left out when there are several people, so each one types their own. */
  name?: string;
  /** Seconds until logging in is possible again, after too many wrong tries. */
  lockedFor?: number;
}
export interface ModelProgress {
  /** From 0 to 1. */
  part: number;
  totalGB: number;
  ready: boolean;
}
