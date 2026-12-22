/** Dates are ISO strings everywhere; the interface formats them with `formatWhen`. */

export type Role = 'Office staff' | 'Engineer' | 'Supervisor' | 'Administrator';
export const ROLES: Role[] = ['Office staff', 'Engineer', 'Supervisor', 'Administrator'];

export interface User {
  id: string;
  name: string;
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
export type AccessRule =
  | { kind: 'folder'; id: string; folder: string; files?: number; sensitivity: Sensitivity; can: Permission[] }
  | { kind: 'app'; id: string; app: string; use: string; allowed: boolean };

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
    }
  | { kind: 'files'; actionId: string; moved: number; folder: string; undone: boolean }
  | { kind: 'program'; output: string }
  | { kind: 'system'; done: string };

export type PendingAction =
  | { kind: 'move'; id: string; agent: string; moves: { from: string; to: string }[] }
  | { kind: 'program'; id: string; command: string; purpose: string }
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
  | { type: 'started'; runId: string; sessionId: string; title: string }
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
  | { kind: 'hours'; every: number };
export interface AutomationInput {
  /** Set when an automation that exists is changed. */
  id?: string;
  name: string;
  agentId: string;
  task: string;
  when: When;
  /** Run when the computer starts if it was off at the time. */
  catchUp: boolean;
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
  /** Set when the draft improves an agent that already exists. */
  basedOn?: string;
}
export interface Draft extends DraftInput {
  id: string;
  name: string;
  job: string;
  instructions: string;
  risk: Risk;
  requiredApprovers: number;
  advanced: AdvancedInfo;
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
  /** What is being approved: a version of the agent, or letting automations start it. */
  about: 'agent' | 'automatic runs';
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
}
export type SettingsChange =
  | { kind: 'role'; userId: string; role: Role }
  | { kind: 'addPerson'; name: string; role: Role }
  | { kind: 'addModel'; fileName: string; sizeMB: number }
  | { kind: 'emptyRecycle' }
  | { kind: 'suggestions'; on: boolean }
  | { kind: 'saveFromChat'; on: boolean }
  | { kind: 'keepRemoved'; days: number };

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
