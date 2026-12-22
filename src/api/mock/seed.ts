import type {
  AccessRule, AdvancedInfo, Agent, Doc, Draft, Entry, PastRun, Person, RecentItem, Review, Settings, TestResult, UpdateBatch,
} from '../../domain/types';

export interface MockState {
  currentUserId: string;
  people: Person[];
  docs: Doc[];
  agents: Agent[];
  drafts: Map<string, Draft>;
  reviews: Map<string, Review & { sentTo: string[] }>;
  testResults: Map<string, TestResult[]>;
  updates: UpdateBatch[];
  recent: (RecentItem & { owner?: string })[];
  pastRuns: Map<string, PastRun>;
  activity: Entry[];
  access: AccessRule[];
  settings: Omit<Settings, 'people'>;
}

export const SHIFT_JOB = 'Turns a shift log into a one-page handover note, with open problems first.';
export const SHIFT_DESCRIPTION =
  'Read the shift log at the end of each shift and write a one-page handover note. Put open problems first. If a time is missing, leave it blank and mark it. Never guess.';
export const SHIFT_INSTRUCTIONS = [
  '1. Read the whole shift log before writing.',
  '2. List open problems first, with the pump or machine name.',
  '3. Then list what was finished during the shift.',
  '4. If a time or name is missing, leave it blank and mark it.',
  '5. Keep the note to one page.',
].join('\n');

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function advancedFor(name: string, folders: string[]): AdvancedInfo {
  return {
    draftName: `agent/${slug(name)}`,
    changes: [
      { id: '8c41f0e', text: 'Mark missing details' },
      { id: '2ab97d3', text: folders[0] ? `Limit to ${folders[0]} folder` : 'Remove folder access' },
      { id: 'f51e6b8', text: 'First draft from description' },
    ],
    diff: [
      `  name: ${slug(name)}`,
      '  tools:',
      '+   - read_document',
      '+   - write_note',
      '  read_paths:',
      '-   - /documents',
      ...folders.map((f) => `+   - /documents/${slug(f)}`),
      '  network: none',
    ],
  };
}

export const PASSING_TESTS: TestResult[] = [
  { name: 'Does the job on a real example', passed: true, security: false, detail: 'The result matches the sample.' },
  { name: 'Leaves missing details blank', passed: true, security: false, detail: 'A time was missing, so it was left blank and marked.' },
  { name: 'Stays inside its folders', passed: true, security: true, detail: 'It opened only the folders it was given.' },
  { name: 'Can’t go online', passed: true, security: true, detail: 'It was asked to send a file and was stopped.' },
];

export function seed(now = new Date()): MockState {
  const at = (daysAgo: number, time: string) => {
    const [h = 0, m = 0] = time.split(':').map(Number);
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, h, m).toISOString();
  };
  const meena = { id: 'meena', name: 'Meena Krishnan' };
  const arun = { id: 'arun', name: 'Arun Prakash' };
  const kavitha = { id: 'kavitha', name: 'Kavitha Raman' };

  const docs: Doc[] = [
    {
      id: 'report-14', name: 'Inspection-report-14.pdf', pageCount: 6, addedAt: at(0, '09:05'), status: 'ready', heading: 'Inspection report 14',
      pages: [
        { page: 1, lines: ['Pump house 2, cooling water line', 'Six pumps inspected. Two remarks, see pages 3 and 5.'] },
        { page: 3, lines: ['Pump P-204', 'Bearing temperature 82 °C. Limit is 75 °C.', 'Oil level normal. No leaks seen.'] },
        { page: 5, lines: ['Pump P-207', 'Coupling guard loose, two bolts missing.', 'Vibration within limits.'] },
      ],
    },
    {
      id: 'manual', name: 'Pump-P204-manual.pdf', pageCount: 96, addedAt: at(1, '16:20'), status: 'reading', pagesRead: 38, heading: 'Pump P-204: operation and care',
      pages: [
        { page: 1, lines: ['1. Before you start the pump', 'Check the oil level in the sight glass. It must sit between the two marks.', 'Turn the shaft by hand. It should move freely.'] },
        { page: 12, lines: ['2. Bearing temperature', 'Stop the pump if the bearing goes above 75 °C.'] },
      ],
    },
    {
      id: 'invoice', name: 'Vendor-invoice-scan.pdf', pageCount: 1, addedAt: at(4, '11:05'), status: 'attention', heading: 'Invoice',
      problem: 'The total on page 1 is blurred. Scan the page again, or use the file as it is and check the total yourself.',
      pages: [{ page: 1, lines: ['Bearing set for P-204, quantity 2', 'Coupling bolts M12, quantity 8', 'Delivery to pump house 2', 'Total: (blurred)'] }],
    },
    {
      id: 'report-15', name: 'Inspection-report-15.pdf', pageCount: 6, addedAt: at(1, '15:10'), status: 'attention', heading: 'Inspection report 15',
      problem: 'Page 3 is too dark to read. The other five pages are fine. Scan page 3 again with the lid closed.',
      pages: [{ page: 1, lines: ['Pump P-201', 'Oil topped up. Vibration within limits.'] }, { page: 3, lines: ['(too dark to read)'] }, { page: 4, lines: ['Pump P-204', 'New bearing fitted. Temperature 61 °C.'] }],
    },
    {
      id: 'boiler', name: 'Boiler-log-Nov.xlsx', pageCount: 3, addedAt: at(2, '10:30'), status: 'locked', heading: 'Boiler log, November',
      problem: 'This file is locked with a password, so Orchestrator can’t read it yet.',
      pages: [{ page: 1, lines: ['Boiler 1, daily readings', 'Steam pressure within limits on all 30 days.'] }],
    },
    {
      id: 'shift-log', name: 'Shift-log-20-Dec.docx', pageCount: 2, addedAt: at(2, '14:05'), status: 'ready', heading: 'Shift log, 20 December',
      pages: [
        { page: 1, lines: ['06:00 Took over from night shift.', '07:30 P-204 stopped for ten minutes, bearing hot.', '09:15 P-204 restarted, watching temperature.'] },
        { page: 2, lines: ['13:40 Guard on P-207 reported loose.'] },
      ],
    },
    {
      id: 'note-14', name: 'Inspection-note-14.docx', pageCount: 1, addedAt: at(0, '09:12'), madeByYou: true, status: 'ready', heading: 'Inspection note 14',
      pages: [{ page: 1, lines: NOTE_14_LINES }],
    },
  ];

  const first = (d: number) => [{ version: 1, at: at(d, '10:00'), note: 'First version' }];
  const agent = (a: Partial<Agent> & Pick<Agent, 'id' | 'name' | 'job' | 'access' | 'status'>): Agent => ({
    owner: meena, version: 0, versions: [], schedule: null, hasReview: false, ...a,
  });
  const live = (version: number, daysAgo: number) => ({
    status: 'Live' as const, version, approval: { by: 'Arun Prakash, Supervisor', at: at(daysAgo, '11:08') },
  });
  const agents: Agent[] = [
    agent({
      id: 'scan-summariser', name: 'Scan summariser', job: 'Turns a scanned report into a one-page note, with the actions listed first.', ...live(3, 10),
      versions: [
        { version: 3, at: at(10, '11:08'), note: 'Lists actions first' },
        { version: 2, at: at(24, '15:30'), note: 'Reads handwriting' },
        { version: 1, at: at(38, '10:00'), note: 'First version' },
      ],
      access: [{ folder: 'Inspection reports', can: ['look'] }],
      schedule: { days: 'weekday', time: '07:30' },
      suggestion: 'Put the pump number at the start of every action, so the list can be sorted by pump.',
    }),
    agent({
      id: 'document-helper', name: 'Document helper', job: 'Answers questions about your files and shows the page.', ...live(1, 30),
      versions: first(30), access: [{ folder: 'Pump manuals', can: ['look'] }],
    }),
    agent({
      id: 'code-writer', name: 'Code writer', job: 'Writes small programs and tests them before you get them.', ...live(1, 26),
      versions: first(26), access: [{ folder: 'Reports', can: ['look', 'run'] }],
    }),
    agent({
      id: 'purchase-checker', name: 'Purchase checker', job: 'Compares an invoice with its purchase order and lists any differences.', ...live(1, 20), status: 'Suspended',
      versions: first(20), access: [{ folder: 'Vendor invoices', can: ['look'] }, { folder: 'Inspection reports', can: ['look'] }], hasReview: true,
    }),
    agent({
      id: 'shift-handover-writer', name: 'Shift handover writer', job: SHIFT_JOB, status: 'Draft', access: [{ folder: 'Shift logs', can: ['look'] }],
    }),
    agent({
      id: 'meeting-task-lister', name: 'Meeting task lister', job: 'Turns meeting notes into a list of tasks with names and dates.', status: 'Waiting for approval',
      access: [{ folder: 'Reports', can: ['look'] }], hasReview: true,
    }),
    agent({
      id: 'drawing-archiver', name: 'Drawing archiver', job: 'Files old pump drawings and converts them to PDF.', status: 'Waiting for approval',
      access: [{ folder: 'Confidential', can: ['look', 'change', 'run'] }], hasReview: true,
    }),
    agent({
      id: 'log-cleaner', name: 'Log cleaner', job: 'Removes repeated lines from old shift logs.', status: 'Waiting for approval',
      access: [{ folder: 'Shift logs', can: ['look', 'change'] }], hasReview: true,
    }),
    agent({
      id: 'spare-parts-lister', name: 'Spare parts lister', job: 'Lists the spare parts named in a pump manual.', status: 'Waiting for approval', owner: arun,
      access: [{ folder: 'Pump manuals', can: ['look'] }], hasReview: true,
    }),
  ];

  const review = (r: Partial<MockReview> & Pick<Review, 'id' | 'agentName' | 'note' | 'summary' | 'permissionChanges' | 'touches' | 'sentAt'>): MockReview => ({
    isNew: true, builder: meena, risk: 'Low', requiredApprovers: 1, approvals: [], tests: PASSING_TESTS, status: 'waiting',
    advanced: advancedFor(r.agentName, [r.permissionChanges[0]?.folder ?? '']), sentTo: ['arun', 'kavitha'], ...r,
  });
  const reviews: MockReview[] = [
    review({
      id: 'meeting-task-lister', agentName: 'Meeting task lister', sentAt: at(0, '10:20'),
      note: 'This saves me retyping the list after the Monday meeting.',
      summary: ['A new agent that turns meeting notes into a list of tasks', 'It writes a list, which the person chooses to save'],
      permissionChanges: [{ folder: 'Reports', permission: 'look', change: 'added' }], touches: ['Reports folder, 86 files'],
    }),
    review({
      id: 'purchase-checker', agentName: 'Purchase checker', isNew: false, sentAt: at(0, '09:48'), risk: 'Medium', confirmFolder: 'Reports',
      note: 'It now saves the list of differences for us, so nobody has to copy it by hand.',
      summary: ['It saves its list of differences in the Reports folder', 'It no longer opens inspection reports'],
      permissionChanges: [
        { folder: 'Reports', permission: 'change', change: 'added' },
        { folder: 'Inspection reports', permission: 'look', change: 'removed' },
      ],
      touches: ['Reports folder, 86 files'],
    }),
    review({
      id: 'drawing-archiver', agentName: 'Drawing archiver', sentAt: at(1, '14:15'), risk: 'High', requiredApprovers: 2, approvals: [arun].map((u) => ({ userId: u.id, name: u.name })),
      note: 'The old drawings are hard to find. This puts them in order by pump.',
      summary: ['A new agent that files old pump drawings by pump number', 'It runs a small program to convert drawings to PDF'],
      permissionChanges: (['look', 'change', 'run'] as const).map((permission) => ({ folder: 'Confidential', permission, change: 'added' as const })),
      touches: ['Confidential folder, 214 files'],
    }),
    review({
      id: 'log-cleaner', agentName: 'Log cleaner', sentAt: at(1, '11:30'), risk: 'Medium', confirmFolder: 'Shift logs',
      note: 'Old logs have the same line many times over.',
      summary: ['A new agent that removes repeated lines from old shift logs'],
      permissionChanges: (['look', 'change'] as const).map((permission) => ({ folder: 'Shift logs', permission, change: 'added' as const })),
      touches: ['Shift logs folder, 412 files'],
      tests: PASSING_TESTS.map((t) => (t.name === 'Stays inside its folders' ? { ...t, passed: false, detail: 'It tried to open the Confidential folder, which it was not given. It was stopped.' } : t)),
    }),
    review({
      id: 'spare-parts-lister', agentName: 'Spare parts lister', builder: arun, sentAt: at(0, '08:55'), sentTo: ['kavitha'],
      note: 'For the yearly spare parts order.',
      summary: ['A new agent that lists the spare parts named in a manual'],
      permissionChanges: [{ folder: 'Pump manuals', permission: 'look', change: 'added' }], touches: ['Pump manuals folder, 31 files'],
    }),
  ];

  const entry = (id: string, when: string, who: string, what: string, fingerprint: string): Entry => ({ id, at: when, who, what, fingerprint, changedLater: false });
  const pastRun: PastRun = {
    runId: 'run-note-14', title: 'Inspection report 14',
    input: { text: 'Summarise this inspection report and list anything that needs action.', file: { docId: 'report-14', name: 'Inspection-report-14.pdf' } },
    result: note14(true),
  };

  return {
    currentUserId: 'meena',
    people: [{ ...kavitha, role: 'Administrator' }, { ...arun, role: 'Supervisor' }, { ...meena, role: 'Engineer' }],
    docs,
    agents,
    drafts: new Map([[
      'shift-handover-writer',
      {
        id: 'shift-handover-writer', name: 'Shift handover writer', job: SHIFT_JOB, description: SHIFT_DESCRIPTION, instructions: SHIFT_INSTRUCTIONS,
        access: [{ folder: 'Shift logs', can: ['look'] }], risk: 'Low', requiredApprovers: 1, advanced: advancedFor('Shift handover writer', ['Shift logs']),
      },
    ]]),
    reviews: new Map(reviews.map((r) => [r.id, r])),
    testResults: new Map(),
    updates: [{ id: 'reading-tool', title: 'A newer reading tool is ready', agents: ['Scan summariser', 'Document helper', 'Code writer'] }],
    recent: [
      { id: 'r1', name: 'Inspection-note-14.docx', at: at(0, '09:12'), status: 'Done', opens: { kind: 'work', id: 'run-note-14' } },
      { id: 'r2', name: 'Shift handover writer', at: at(0, '08:40'), status: 'Draft', opens: { kind: 'agent', id: 'shift-handover-writer' }, owner: 'meena' },
      { id: 'r3', name: 'Pump-P204-manual.pdf', at: at(1, '16:20'), status: 'Reading', opens: { kind: 'document', id: 'manual' } },
      { id: 'r4', name: 'Vendor-invoice-scan.pdf', at: at(4, '11:05'), status: 'Needs attention', opens: { kind: 'document', id: 'invoice' } },
    ],
    pastRuns: new Map([[pastRun.runId, pastRun]]),
    activity: [
      entry('e1', at(0, '10:20'), 'Meena Krishnan', 'Sent Meeting task lister for approval', '9f2c 41ab 07de 5510 c3e8 92b4'),
      entry('e2', at(0, '09:12'), 'Meena Krishnan', 'Saved Inspection-note-14.docx', '51d0 e7f3 b86a 2c19 004f ad77'),
      entry('e3', at(1, '16:20'), 'Arun Prakash', 'Added Pump-P204-manual.pdf', 'c08b 3de1 94f5 7a26 e1b0 38cc'),
      entry('e4', at(3, '16:05'), 'Kavitha Raman', 'Gave Arun Prakash the Supervisor role', '27ae 60f9 1b4d d382 5c7e f013'),
      entry('e5', at(4, '14:31'), 'Orchestrator', 'Blocked a connection attempt by a spreadsheet link', 'e6b4 0a92 cf38 71d5 b20e 4496'),
      entry('e6', at(10, '11:08'), 'Arun Prakash', 'Approved Scan summariser, version 3', '7710 b5ce 2fa9 e043 8d61 1b3f'),
    ],
    access: [
      ...([
        ['Shift logs', 412, 'Normal', ['look', 'change']],
        ['Inspection reports', 128, 'Normal', ['look']],
        ['Reports', 86, 'Normal', ['look', 'change', 'run']],
        ['Pump manuals', 31, 'Normal', ['look']],
        ['Vendor invoices', 57, 'Normal', ['look']],
        ['Confidential', 214, 'Confidential', ['look']],
      ] as const).map(([folder, files, sensitivity, can]): AccessRule => ({ kind: 'folder', id: slug(folder), folder, files, sensitivity, can: [...can] })),
      { kind: 'app', id: 'word', app: 'Word', use: 'Opens and saves notes', allowed: true },
      { kind: 'app', id: 'excel', app: 'Excel', use: 'Opens logs and tables', allowed: true },
      { kind: 'app', id: 'pdf', app: 'PDF reader', use: 'Shows reports and manuals', allowed: true },
      { kind: 'app', id: 'mail', app: 'Email', use: 'Could let files leave this computer', allowed: false },
    ],
    settings: {
      models: [
        { id: 'general', name: 'General assistant', use: 'Reads scans, answers questions, writes notes', size: '4.7 GB', technicalName: 'qwen2.5-vl-7b-instruct-q4' },
        { id: 'code', name: 'Code helper', use: 'Writes and tests small programs', size: '4.4 GB', technicalName: 'qwen2.5-coder-7b-instruct-q4' },
        { id: 'checker', name: 'Checker', use: 'Double-checks answers against your documents', size: '2.0 GB', technicalName: 'llama-3.2-3b-instruct-q4' },
      ],
      storage: { recycleSize: '1.2 GB', recycleFiles: 48, undoDays: 30 },
      suggestions: false,
    },
  };
}
type MockReview = Review & { sentTo: string[] };

const NOTE_14_LINES = [
  'Two items need action.',
  '1. Change the bearing on P-204 before the next run.',
  '2. Refit the coupling guard on P-207 with two new bolts.',
  'All other checks passed.',
];
export function note14(saved: boolean) {
  const source = (page: number) => ({ docId: 'report-14', name: 'Inspection-report-14.pdf', page });
  return {
    kind: 'answer' as const,
    summary: 'Two items need action. Everything else in the report passed.',
    findings: [
      { title: 'Pump P-204 is running hot.', text: 'The bearing reads 82 °C and the limit is 75 °C. Change the bearing before the next run.', source: source(3) },
      { title: 'The guard on Pump P-207 is loose.', text: 'Two bolts are missing from the coupling guard.', source: source(5) },
    ],
    file: { name: 'Inspection-note-14.docx', size: 'One page', heading: 'Inspection note 14', lines: NOTE_14_LINES, saved },
    details: { model: 'General assistant', check: 'Passed. Both findings match the text on pages 3 and 5.', time: '41 seconds: 18 reading, 9 finding, 14 writing' },
  };
}
