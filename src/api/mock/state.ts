import type {
  AccessRule, AdvancedInfo, Agent, Automation, AutomationInput, AutomationRun, Diff, Doc, Draft, Entry, FolderAccess, LogLine, OutputFile, PastTurn, PendingAction, Person, ProgramRules, Review,
  RunInput, RunProblem, RunResult, Session, Settings, Skill, SystemInfo, TestResult, ToolEvent, UpdateBatch, Worktree,
} from '../../domain/types';

export type MockDoc = Omit<Doc, 'usedIn'>;
export type MockSession = Session & { turns: PastTurn[]; tools: ToolEvent[]; resume?: RunInput; owner?: string };
export type MockAutomation = Required<AutomationInput> & { state: Automation['state']; runs: AutomationRun[] };
export type MockWorktree = Worktree & { diff: Diff };
export type MockReview = Review & { sentTo: string[] };
export type MockSkill = Pick<Skill, 'id' | 'name' | 'description' | 'stage' | 'needs' | 'versions' | 'changeRequest' | 'reason'> & {
  on: boolean;
  agentIds: string[];
  /** What was approved. Anything in `needs` beyond this has to be approved first. */
  approved: FolderAccess[];
};
/** One run, for "Activity" on Home. It outlives its session. */
export interface MockWork {
  at: string;
  agent: string;
  owner?: string;
  /** 0 while it is working. */
  seconds: number;
  words: number;
}
/** Something the agent does during a step. */
export type ToolPlan = Pick<ToolEvent, 'doing' | 'folder' | 'facts'> & { blocked?: boolean };
export type RunScenario = 'working' | 'answer' | 'error' | 'blocked' | 'move' | 'program' | 'system';
type StepNames = [doing: string, done: string][];

/**
 * What the mock says in place of a real engine. The app has none, so anything that needs
 * an engine reports that it isn't connected. Only `src/fixtures` provides one.
 */
export interface Script {
  choose(input: RunInput, db: MockState): RunScenario;
  steps: Record<RunScenario, StepNames>;
  titles: Record<RunScenario, string>;
  /** Which agent takes a request that names none. */
  handlers: Partial<Record<RunScenario, string>>;
  answer(input: RunInput, db: MockState): RunResult;
  problem: RunProblem;
  /** What it does during each step, in the order of `steps`. Names and counts only. */
  tools(scenario: RunScenario, input: RunInput, db: MockState): ToolPlan[][];
  /** How much was read and written for an answer. */
  words(input: RunInput): number;
  action(kind: PendingAction['kind'], id: string, input: RunInput): PendingAction;
  moved: { folder: string; how: string };
  programOutput: string;
  /** The note that can be kept when a request is blocked. */
  note: OutputFile;
  tests: TestResult[];
  /** Replaces a test when the /dev page asks for a failure. */
  failedTest: TestResult;
  draft(description: string): { name: string; job: string; instructions?: string } | undefined;
  automationSteps: StepNames;
  automationTools(a: MockAutomation, db: MockState): ToolPlan[][];
  automationAnswer(a: MockAutomation, db: MockState): RunResult;
  automationFailure(a: MockAutomation, db: MockState): string | undefined;
  /** What is wrong with a file that was just read. */
  fileProblem(name: string): Pick<MockDoc, 'status' | 'problem'> | undefined;
  /** What an imported skill file asks for. */
  skill(fileName: string): Pick<Skill, 'description' | 'needs'> | undefined;
  /** What the engine writes while someone watches the technical logs. */
  chatter: Pick<LogLine, 'level' | 'source' | 'text'>[];
  /** The change someone else makes while the person is still editing. */
  editElsewhere(record: object): void;
}

export interface MockState {
  workspace: string;
  currentUserId: string;
  people: Person[];
  /** Set on first run. Without it, any password that is long enough is accepted. */
  password?: string;
  docs: MockDoc[];
  removedDocs: { doc: MockDoc; at: string }[];
  agents: Agent[];
  drafts: Map<string, Draft>;
  reviews: Map<string, MockReview>;
  testResults: Map<string, TestResult[]>;
  updates: UpdateBatch[];
  sessions: MockSession[];
  removedSessions: MockSession[];
  worktrees: MockWorktree[];
  automations: MockAutomation[];
  schedulerOn: boolean;
  skills: MockSkill[];
  /** The newest first, like `activity`. */
  work: MockWork[];
  programs: ProgramRules;
  logs: LogLine[];
  activity: Entry[];
  access: AccessRule[];
  settings: Omit<Settings, 'people'>;
  /** Null while nothing can read this computer. */
  system: SystemInfo | null;
  script?: Script;
}

/** How Orchestrator works until someone changes it. */
export const workSettings = (): Pick<Settings, 'fallback' | 'keepAwake' | 'limits' | 'quickEntry'> => ({
  fallback: { on: false }, keepAwake: 'never', limits: { agents: 0, words: 0 }, quickEntry: { on: true, keys: 'Ctrl+Shift+Space' },
});

/** A computer where Orchestrator was just installed: no account and nothing in it. */
export const emptyState = (): MockState => ({
  workspace: '', currentUserId: '', people: [], docs: [], removedDocs: [], agents: [], drafts: new Map(), reviews: new Map(), testResults: new Map(), updates: [],
  sessions: [], removedSessions: [], worktrees: [], automations: [], schedulerOn: true, skills: [], work: [], programs: { policy: 'ask', list: [], rev: 1 }, logs: [], activity: [], access: [], system: null,
  settings: { models: [], storage: { recycleSize: '', recycleFiles: 0, undoDays: 30 }, suggestions: false, documents: { saveFromChat: true, keepRemovedDays: 30 }, ...workSettings(), rev: 1 },
});

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Six groups of four characters worked out from the text, so the same text always gives the same ones. */
export function fingerprintOf(text: string): string {
  return Array.from({ length: 6 }, (_, group) => {
    let h = 2166136261 ^ group;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return ((h ^ (h >>> 16)) & 0xffff).toString(16).padStart(4, '0');
  }).join(' ');
}

const REMOVED = '[removed]';
/** Takes passwords, and any text from a file, out of a technical log line. */
export function redact(text: string, db: Pick<MockState, 'docs' | 'password'>): string {
  const contents = db.docs.flatMap((d) => d.pages.flatMap((p) => p.lines)).filter((line) => line.length > 7);
  return [...contents, ...(db.password ? [db.password] : [])]
    .reduce((clean, secret) => clean.replaceAll(secret, REMOVED), text)
    .replace(/\b(password|passphrase|text|content)\s*[=:]\s*("[^"]*"|\S+)/gi, `$1=${REMOVED}`);
}

export function advancedFor(name: string, folders: string[]): AdvancedInfo {
  return {
    draftName: `agent/${slug(name)}`,
    changes: [{ id: fingerprintOf([name, ...folders].join('\n')).replace(/ /g, '').slice(0, 7), text: 'First draft from description' }],
    diff: [`+ name: ${slug(name)}`, '+ read_paths:', ...folders.map((f) => `+   - /documents/${slug(f)}`), '+ network: none'],
  };
}
