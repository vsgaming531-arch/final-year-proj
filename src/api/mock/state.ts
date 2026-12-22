import type {
  AccessRule, AdvancedInfo, Agent, Automation, AutomationInput, AutomationRun, Diff, Doc, Draft, Entry, OutputFile, PastTurn, PendingAction, Person, Review, RunInput, RunProblem, RunResult,
  Session, Settings, SystemInfo, TestResult, UpdateBatch, Worktree,
} from '../../domain/types';

export type MockDoc = Omit<Doc, 'usedIn'>;
export type MockSession = Session & { turns: PastTurn[]; resume?: RunInput; owner?: string };
export type MockAutomation = Required<AutomationInput> & { state: Automation['state']; runs: AutomationRun[] };
export type MockWorktree = Worktree & { diff: Diff };
export type MockReview = Review & { sentTo: string[] };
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
  action(kind: PendingAction['kind'], id: string): PendingAction;
  moved: { folder: string; how: string };
  programOutput: string;
  /** The note that can be kept when a request is blocked. */
  note: OutputFile;
  tests: TestResult[];
  /** Replaces a test when the /dev page asks for a failure. */
  failedTest: TestResult;
  draft(description: string): { name: string; job: string; instructions?: string } | undefined;
  automationSteps: StepNames;
  automationAnswer(a: MockAutomation, db: MockState): RunResult;
  automationFailure(a: MockAutomation, db: MockState): string | undefined;
  /** What is wrong with a file that was just read. */
  fileProblem(name: string): Pick<MockDoc, 'status' | 'problem'> | undefined;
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
  activity: Entry[];
  access: AccessRule[];
  settings: Omit<Settings, 'people'>;
  /** Null while nothing can read this computer. */
  system: SystemInfo | null;
  script?: Script;
}

/** A computer where Orchestrator was just installed: no account and nothing in it. */
export const emptyState = (): MockState => ({
  workspace: '', currentUserId: '', people: [], docs: [], removedDocs: [], agents: [], drafts: new Map(), reviews: new Map(), testResults: new Map(), updates: [],
  sessions: [], removedSessions: [], worktrees: [], automations: [], schedulerOn: true, activity: [], access: [], system: null,
  settings: { models: [], storage: { recycleSize: '', recycleFiles: 0, undoDays: 30 }, suggestions: false, documents: { saveFromChat: true, keepRemovedDays: 30 } },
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

export function advancedFor(name: string, folders: string[]): AdvancedInfo {
  return {
    draftName: `agent/${slug(name)}`,
    changes: [{ id: fingerprintOf([name, ...folders].join('\n')).replace(/ /g, '').slice(0, 7), text: 'First draft from description' }],
    diff: [`+ name: ${slug(name)}`, '+ read_paths:', ...folders.map((f) => `+   - /documents/${slug(f)}`), '+ network: none'],
  };
}
