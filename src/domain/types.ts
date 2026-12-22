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
  | { kind: 'folder'; id: string; folder: string; files: number; sensitivity: Sensitivity; can: Permission[] }
  | { kind: 'app'; id: string; app: string; use: string; allowed: boolean };

// Documents -----------------------------------------------------------------

export type DocStatus = 'ready' | 'reading' | 'attention' | 'locked';
export interface Doc {
  id: string;
  name: string;
  pageCount: number;
  addedAt: string;
  madeByYou?: boolean;
  status: DocStatus;
  pagesRead?: number;
  /** What is wrong with the file, in plain words. */
  problem?: string;
  heading: string;
  pages: { page: number; lines: string[] }[];
}
export interface DocProgress {
  doc: Doc;
}

// Chat runs -----------------------------------------------------------------

export interface Attachment {
  docId: string;
  name: string;
}
export interface RunInput {
  text: string;
  file?: Attachment;
  agentId?: string;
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
  | { type: 'started'; runId: string; title: string }
  | { type: 'steps'; steps: Step[] }
  | { type: 'needsApproval'; action: PendingAction }
  | { type: 'result'; result: RunResult }
  | { type: 'error'; problem: RunProblem }
  | { type: 'blocked'; block: RunBlock }
  | { type: 'cancelled' };

/** A finished piece of chat work that can be opened again. */
export interface PastRun {
  runId: string;
  title: string;
  input: RunInput;
  result: RunResult;
}

export type RecentStatus = 'Done' | 'Draft' | 'Reading' | 'Needs attention';
export interface RecentItem {
  id: string;
  name: string;
  at: string;
  status: RecentStatus;
  opens: { kind: 'work' | 'document' | 'agent'; id: string };
}

// Agents --------------------------------------------------------------------

export type AgentStatus = 'Live' | 'Draft' | 'Waiting for approval' | 'Suspended';
export interface AgentVersion {
  version: number;
  at: string;
  note: string;
}
export interface Schedule {
  days: 'day' | 'weekday';
  time: string;
}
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
  schedule: Schedule | null;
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
export interface ReviewRequest {
  id: string;
  agentName: string;
  builder: string;
  sentAt: string;
}
export interface UpdateBatch {
  id: string;
  title: string;
  agents: string[];
}

// Privacy, settings, search ---------------------------------------------------

export interface Entry {
  id: string;
  at: string;
  who: string;
  what: string;
  fingerprint: string;
  changedLater: boolean;
}
export interface PrivacyReport {
  activity: Entry[];
  verify: 'complete' | 'tampered';
  blocked: number;
}

export interface Model {
  id: string;
  name: string;
  use: string;
  size: string;
  technicalName: string;
}
export interface Settings {
  models: Model[];
  people: Person[];
  storage: { recycleSize: string; recycleFiles: number; undoDays: number };
  suggestions: boolean;
}
export type SettingsChange =
  | { kind: 'role'; userId: string; role: Role }
  | { kind: 'addPerson'; name: string; role: Role }
  | { kind: 'addModel'; fileName: string }
  | { kind: 'emptyRecycle' }
  | { kind: 'suggestions'; on: boolean };

export type SearchKind = 'Agent' | 'Document' | 'Past work' | 'Setting';
export interface SearchHit {
  id: string;
  kind: SearchKind;
  name: string;
}

export type ModelChoice = 'general' | 'light' | 'file';
export interface ModelProgress {
  doneGB: number;
  totalGB: number;
  minutesLeft: number;
  ready: boolean;
}
