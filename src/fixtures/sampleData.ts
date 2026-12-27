import { advancedFor, slug, workSettings, type MockAutomation, type MockDoc, type MockReview, type MockSession, type MockSkill, type MockState, type MockWork, type MockWorktree, type ToolPlan } from '../api/mock/state';
import { previousRuns } from '../domain/schedule';
import type { AccessRule, Agent, Diff, Entry, LogLine, PastTurn, Review, RunInput, ToolEvent, When, Worktree } from '../domain/types';
import { AUTOMATION_ANSWERS, INVOICE_FAILURE, note14, NOTE_14_LINES, PASSING_TESTS, readingTools, sampleScript, searchingTool, SENDING_TOOL, SHIFT_DESCRIPTION, SHIFT_INSTRUCTIONS, SHIFT_JOB, writingTool } from './script';

/**
 * A made-up workspace for the /dev page and the tests. The app never loads it by itself,
 * and it is not part of a build.
 */
export function sampleState(now = new Date()): MockState {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const at = (daysAgo: number, time: string) => {
    const [h = 0, m = 0] = time.split(':').map(Number);
    // Before 10:30 today's times are squeezed in, so nothing in the history is in the future.
    const early = daysAgo === 0 && now.getTime() - midnight < 10.5 * 3_600_000;
    if (early) return new Date(midnight + ((h + m / 60) / 10.5) * (now.getTime() - midnight)).toISOString();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, h, m).toISOString();
  };
  const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();
  const meena = { id: 'meena', name: 'Meena Krishnan' };
  const arun = { id: 'arun', name: 'Arun Prakash', avatar: 'face-3' };
  const kavitha = { id: 'kavitha', name: 'Kavitha Raman' };

  const docs: MockDoc[] = [
    {
      id: 'report-14', name: 'Inspection-report-14.pdf', pageCount: 6, sizeMB: 2.4, source: 'upload', addedAt: at(0, '09:05'), status: 'ready', heading: 'Inspection report 14',
      pages: [
        { page: 1, lines: ['Pump house 2, cooling water line', 'Six pumps inspected. Two remarks, see pages 3 and 5.'] },
        { page: 3, lines: ['Pump P-204', 'Bearing temperature 82 °C. Limit is 75 °C.', 'Oil level normal. No leaks seen.'] },
        { page: 5, lines: ['Pump P-207', 'Coupling guard loose, two bolts missing.', 'Vibration within limits.'] },
      ],
    },
    {
      id: 'manual', name: 'Pump-P204-manual.pdf', pageCount: 96, sizeMB: 18.6, source: 'upload', addedAt: at(1, '16:20'), status: 'reading', pagesRead: 38, heading: 'Pump P-204: operation and care',
      pages: [
        { page: 1, lines: ['1. Before you start the pump', 'Check the oil level in the sight glass. It must sit between the two marks.', 'Turn the shaft by hand. It should move freely.'] },
        { page: 12, lines: ['2. Bearing temperature', 'Stop the pump if the bearing goes above 75 °C.'] },
      ],
    },
    {
      id: 'invoice', name: 'Vendor-invoice-scan.pdf', pageCount: 1, sizeMB: 0.9, source: 'upload', addedAt: at(4, '11:05'), status: 'attention', heading: 'Invoice',
      problem: 'The total on page 1 is blurred. Scan the page again, or use the file as it is and check the total yourself.',
      pages: [{ page: 1, lines: ['Bearing set for P-204, quantity 2', 'Coupling bolts M12, quantity 8', 'Delivery to pump house 2', 'Total: (blurred)'] }],
    },
    {
      id: 'report-15', name: 'Inspection-report-15.pdf', pageCount: 6, sizeMB: 3.1, source: 'chat', addedAt: at(1, '15:10'), status: 'attention', heading: 'Inspection report 15',
      problem: 'Page 3 is too dark to read. The other five pages are fine. Scan page 3 again with the lid closed.',
      pages: [{ page: 1, lines: ['Pump P-201', 'Oil topped up. Vibration within limits.'] }, { page: 3, lines: ['(too dark to read)'] }, { page: 4, lines: ['Pump P-204', 'New bearing fitted. Temperature 61 °C.'] }],
    },
    {
      id: 'boiler', name: 'Boiler-log-Nov.xlsx', pageCount: 3, sizeMB: 0.4, source: 'upload', addedAt: at(2, '10:30'), status: 'locked', heading: 'Boiler log, November',
      problem: 'This file is locked with a password, so Orchestrator can’t read it yet.',
      pages: [{ page: 1, lines: ['Boiler 1, daily readings', 'Steam pressure within limits on all 30 days.'] }],
    },
    {
      id: 'shift-log', name: 'Shift-log-20-Dec.docx', pageCount: 2, sizeMB: 0.2, source: 'upload', addedAt: at(2, '14:05'), status: 'ready', heading: 'Shift log, 20 December',
      pages: [
        { page: 1, lines: ['06:00 Took over from night shift.', '07:30 P-204 stopped for ten minutes, bearing hot.', '09:15 P-204 restarted, watching temperature.'] },
        { page: 2, lines: ['13:40 Guard on P-207 reported loose.'] },
      ],
    },
    {
      id: 'note-14', name: 'Inspection-note-14.docx', pageCount: 1, sizeMB: 0.05, source: 'chat', addedAt: at(0, '09:12'), madeByYou: true, status: 'ready', heading: 'Inspection note 14',
      pages: [{ page: 1, lines: NOTE_14_LINES }],
    },
    {
      id: 'valve-list', name: 'Valve-list-2026.xlsx', pageCount: 12, sizeMB: 1.8, source: 'upload', addedAt: at(1, '16:32'), status: 'reading', pagesRead: 4, heading: 'Valve list 2026',
      pages: [{ page: 1, lines: ['Valve V-101, gate valve, pump house 1', 'Valve V-102, check valve, pump house 1'] }],
    },
    ...OLDER_DOCS.map(([name, pageCount, sizeMB, line], i): MockDoc => ({
      id: slug(name), name, pageCount, sizeMB, source: i % 4 === 2 ? 'chat' : 'upload', addedAt: at(5 + i, '10:15'), status: 'ready',
      heading: name.replace(/\.\w+$/, '').replace(/-/g, ' '), pages: [{ page: 1, lines: [line] }],
    })),
  ];
  docs.sort((a, b) => b.addedAt.localeCompare(a.addedAt));

  const first = (d: number) => [{ version: 1, at: at(d, '10:00'), note: 'First version' }];
  const agent = (a: Partial<Agent> & Pick<Agent, 'id' | 'name' | 'job' | 'access' | 'status'>): Agent => ({
    owner: meena, version: 0, versions: [], autoRuns: 'no', hasReview: false, ...a,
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
      autoRuns: 'approved',
      suggestion: 'Put the pump number at the start of every action, so the list can be sorted by pump.',
    }),
    agent({
      id: 'document-helper', name: 'Document helper', job: 'Answers questions about your files and shows the page.', ...live(1, 30),
      versions: first(30), access: [{ folder: 'Pump manuals', can: ['look'] }, { folder: 'Vendor invoices', can: ['look'] }], autoRuns: 'approved',
    }),
    agent({
      id: 'code-writer', name: 'Code writer', job: 'Writes small programs and tests them before you get them.', ...live(1, 26),
      versions: first(26), access: [{ folder: 'Reports', can: ['look', 'run'] }],
    }),
    agent({
      id: 'pump-history', name: 'Pump history', job: 'Lists what was done on a pump, from the shift logs.', ...live(1, 12),
      versions: first(12), access: [{ folder: 'Shift logs', can: ['look'] }],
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
    about: 'agent', agentId: r.id, isNew: true, builder: meena, risk: 'Low', requiredApprovers: 1, approvals: [], tests: PASSING_TESTS, status: 'waiting',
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

  const entry = (id: string, when: string, who: string, type: Entry['type'], what: string, detail: string, fingerprint: string, result: Entry['result'] = 'Done'): Entry =>
    ({ id, at: when, who, whoId: [meena, arun, kavitha].find((p) => p.name === who)?.id, type, what, detail, result, fingerprint, changedLater: false });

  // Automations -----------------------------------------------------------------
  const automation = (id: string, name: string, agentId: string, task: string, when: When, seconds: number, failure?: string): MockAutomation => ({
    id, name, agentId, task, when, catchUp: true, state: 'on', rev: 1,
    runs: previousRuns(when, 5, now).map((d, i) => ({
      id: `${id}-run-${i + 1}`, sessionId: `${id}-session-${i + 1}`, at: d.toISOString(), seconds: seconds + ((i * 7) % 11),
      result: failure && i === 0 ? 'Failed' : 'Done', reason: i === 0 ? failure : undefined,
    })),
  });
  const automations = [
    automation('inspection-digest', 'Daily inspection digest', 'scan-summariser', 'Morning inspection digest: read the reports added since yesterday and list anything that needs action.', { kind: 'day', time: '07:30' }, 41),
    automation('index-documents', 'Index new documents', 'document-helper', 'Index new documents overnight, so they are ready for questions in the morning.', { kind: 'day', time: '03:00' }, 128),
    automation('invoice-check', 'Weekly vendor invoice check', 'document-helper', 'Check the invoices that arrived this week and list any total that looks wrong.', { kind: 'week', day: 1, time: '09:00' }, 63, INVOICE_FAILURE),
  ];

  // Sessions --------------------------------------------------------------------
  const session = (x: Partial<MockSession> & Pick<MockSession, 'id' | 'title' | 'agent' | 'at' | 'turns'>): MockSession =>
    ({ place: 'main', status: 'Done', archived: false, background: false, unrouted: false, pinned: false, seconds: 18, words: 940, tools: [], ...x });
  /** What the agent did, ten seconds apart, ending when the session was last used. */
  const tools = (id: string, end: string, plans: ToolPlan[], last: ToolEvent['result'] = 'Allowed'): ToolEvent[] => plans.map(({ blocked, ...p }, i) => ({
    ...p, id: `${id}-tool-${i + 1}`, runId: `run-${id}`, at: new Date(new Date(end).getTime() - (plans.length - i) * 10_000).toISOString(),
    result: blocked ? 'Blocked' : i === plans.length - 1 ? last : 'Allowed', working: false,
  }));
  const readTools = (id: string) => readingTools(docs.find((d) => d.id === id)!);
  const MOVING: ToolPlan = { doing: 'Moving 12 files', folder: 'Reports', facts: [{ label: 'Files', value: '12' }, { label: 'Can be undone', value: 'Yes' }] };
  const turn = (id: string, title: string, input: RunInput, end: PastTurn['end']): PastTurn[] => [{ runId: `run-${id}`, title, input, end }];
  const answer = (summary: string, findings: { title: string; text: string; docId: string; page: number }[] = [], time = '18 seconds: 7 reading, 6 finding, 5 writing'): PastTurn['end'] => ({
    type: 'result',
    result: {
      kind: 'answer', summary,
      findings: findings.map(({ docId, page, ...f }) => ({ ...f, source: { docId, page, name: docs.find((d) => d.id === docId)?.name ?? '' } })),
      details: { model: 'General assistant', check: 'Passed. The answer matches the text on the pages shown.', time },
    },
  });
  const chats: MockSession[] = [
    session({
      id: 'note-14', title: 'Inspection report 14', agentId: 'scan-summariser', agent: 'Scan summariser', at: ago(2), seconds: 41, words: 2_193,
      tools: tools('note-14', ago(2), [...readTools('report-14'), searchingTool(6, 2), writingTool('Inspection-note-14.docx')]),
      turns: turn('note-14', 'Inspection report 14', { text: 'Summarise this inspection report and list anything that needs action.', file: { docId: 'report-14', name: 'Inspection-report-14.pdf' } }, { type: 'result', result: note14(true) }),
    }),
    session({ id: 'sort-reports', title: 'Sort the Reports folder', agent: 'File agent', at: ago(3), status: 'Needs approval', seconds: 4, words: 310, turns: [], tools: tools('sort-reports', ago(3), [MOVING], 'Waiting for you'), resume: { text: 'Sort the files in Reports into folders by month, and name them by pump.' } }),
    session({
      id: 'compare-logs', title: 'Compare the October and November boiler logs', agentId: 'document-helper', agent: 'Document helper', at: ago(5), status: 'Failed', seconds: 6, words: 120,
      turns: turn('compare-logs', 'Compare the October and November boiler logs', { text: 'Compare the October and November boiler logs.' }, { type: 'failed', reason: 'Boiler-log-Nov.xlsx is locked with a password, so it couldn’t be read. Unlock it in Documents, then ask again. Nothing was changed.' }),
    }),
    session({
      id: 'bearing-limits', title: 'Bearing limits for P-204', agentId: 'document-helper', agent: 'Document helper', at: ago(27), pinned: true, words: 1_120, tools: tools('bearing-limits', ago(27), [...readTools('manual'), searchingTool(96, 2)]),
      turns: turn('bearing-limits', 'Bearing limits for P-204', { text: 'What is the highest bearing temperature allowed on P-204?' }, answer('Stop P-204 if the bearing goes above 75 °C.', [
        { title: 'The manual gives the limit.', text: 'Stop the pump if the bearing goes above 75 °C.', docId: 'manual', page: 12 },
        { title: 'The last inspection was above it.', text: 'The bearing read 82 °C.', docId: 'report-14', page: 3 },
      ])),
    }),
    session({
      id: 'send-note', title: 'Send the inspection note', agent: 'Document helper', agentId: 'document-helper', at: ago(30), status: 'Blocked', seconds: 2, words: 40, tools: tools('send-note', ago(30), [SENDING_TOOL], 'Blocked'),
      turns: turn('send-note', 'Send the inspection note', { text: 'Email this note to the pump vendor.' }, { type: 'blocked', block: { text: 'Sending an email would let a file leave this computer. The request was stopped and nothing was sent.', canSaveNote: false } }),
    }),
    session({
      id: 'order-bolts', title: 'Order spare bolts', agent: 'No agent yet', at: ago(49), status: 'Failed', unrouted: true, seconds: 1, words: 20,
      turns: turn('order-bolts', 'Order spare bolts', { text: 'Order twelve M12 bolts for P-207.' }, { type: 'failed', reason: 'No agent here can place an order. Nothing was ordered.' }),
    }),
    session({
      id: 'total-hours', title: 'Total the Hours column', agentId: 'code-writer', agent: 'Code writer', at: ago(51), place: 'Total the hours', seconds: 12, words: 480,
      tools: tools('total-hours', ago(51), [{ doing: 'Running total_column.py', folder: 'Reports', facts: [{ label: 'Program', value: 'total_column.py' }, { label: 'Runs in', value: 'The sealed test area' }] }]),
      turns: turn('total-hours', 'Total the Hours column', { text: 'Write a small program that totals the Hours column.' }, { type: 'result', result: { kind: 'program', output: 'Rows read: 31\nTotal hours: 1,284' } }),
    }),
    session({
      id: 'meeting-8-dec', title: 'Tasks from the Monday meeting', agentId: 'document-helper', agent: 'Document helper', at: ago(24 * 14), archived: true,
      turns: turn('meeting-8-dec', 'Tasks from the Monday meeting', { text: 'List the tasks in the notes of the Monday meeting.' }, answer('There are two tasks.', [{ title: 'Order a bearing for P-204.', text: 'Arun does this before Friday.', docId: 'meeting-notes-dec-docx', page: 1 }])),
    }),
    session({
      id: 'old-drawings', title: 'Find the old pump drawings', agentId: 'document-helper', agent: 'Document helper', at: ago(24 * 31), archived: true,
      turns: turn('old-drawings', 'Find the old pump drawings', { text: 'Which drawings show pump house 2?' }, answer('One drawing shows pump house 2.', [{ title: 'Pump house 2 layout.', text: 'It shows all six pumps.', docId: 'pump-house-2-layout-pdf', page: 1 }])),
    }),
  ];
  const automatic = automations.flatMap((a) => a.runs.map((r): MockSession => {
    const input: RunInput = { text: a.task, agentId: a.agentId };
    const end: PastTurn['end'] = r.reason ? { type: 'failed', reason: r.reason } : AUTOMATION_ANSWERS[a.id] ? answer(...AUTOMATION_ANSWERS[a.id]!) : answer('Nothing needed doing.');
    return session({
      id: r.sessionId, title: a.name, agentId: a.agentId, agent: agents.find((x) => x.id === a.agentId)!.name, at: r.at, background: true, status: r.result === 'Failed' ? 'Failed' : 'Done', seconds: r.seconds, words: 1_460,
      tools: tools(r.sessionId, r.at, [searchingTool(4, 0), writingTool(`${a.name}.docx`)]),
      turns: [{ runId: r.id, title: a.name, input, end }],
    });
  }));

  // Work, skills and logs ---------------------------------------------------------
  const sessions = [...chats, ...automatic];
  const names = ['Scan summariser', 'Document helper', 'Document helper', 'File agent', 'Scan summariser', 'Code writer', 'Document helper', 'Pump history'];
  const work: MockWork[] = [
    ...sessions.map((x): MockWork => ({ at: x.at, agent: x.agent, seconds: x.seconds, words: x.words })),
    ...EARLIER_RUNS.flatMap((runs, i) => Array.from({ length: runs }, (_, n): MockWork => ({ at: at(i + 1, `${String(8 + n).padStart(2, '0')}:20`), agent: names[(i + n) % names.length]!, seconds: 14 + ((i * 7 + n * 11) % 48), words: 600 + ((i * 137 + n * 411) % 1_900) }))),
  ].sort((a, b) => b.at.localeCompare(a.at));

  const skill = (s: Pick<MockSkill, 'id' | 'name' | 'description' | 'needs'> & Partial<MockSkill>): MockSkill => ({ stage: 'approved', on: true, agentIds: [], approved: s.needs, versions: first(20), ...s });
  const skills = [
    skill({
      id: 'read-scans', name: 'Read a scanned report', description: 'Reads a scan page by page and says which pages are too dark or blurred.', agentIds: ['scan-summariser', 'document-helper'], needs: [{ folder: 'Inspection reports', can: ['look'] }],
      versions: [{ version: 2, at: at(9, '13:20'), note: 'Reads handwriting' }, ...first(35)],
    }),
    skill({ id: 'handover-note', name: 'Write a handover note', description: 'Puts open problems first, then what was finished. Leaves missing times blank.', agentIds: ['shift-handover-writer', 'pump-history'], needs: [{ folder: 'Shift logs', can: ['look'] }] }),
    skill({ id: 'compare-invoices', name: 'Compare an invoice with its order', description: 'Lists every line where the invoice and the purchase order differ.', on: false, agentIds: ['purchase-checker'], needs: [{ folder: 'Vendor invoices', can: ['look'] }] }),
    skill({
      id: 'sort-by-pump', name: 'Sort reports by pump', description: 'Puts reports into one folder for each pump and names them by date.', on: false,
      needs: [{ folder: 'Reports', can: ['look', 'change'] }], approved: [{ folder: 'Reports', can: ['look'] }],
    }),
    skill({ id: 'boiler-trend', name: 'Follow the boiler pressure', description: 'Compares the daily readings and points out a slow change.', needs: [{ folder: 'Boiler logs', can: ['look'] }] }),
    skill({ id: 'check-guards', name: 'Check the coupling guards', description: 'Lists every loose or missing guard in the inspection reports.', stage: 'suggested', on: false, approved: [], versions: [], needs: [{ folder: 'Inspection reports', can: ['look'] }], reason: 'You asked for this four times in the last two weeks.' }),
  ];

  const line = (hours: number, level: LogLine['level'], source: string, text: string, i: number): LogLine => ({ id: `log-${i}`, at: ago(hours), level, source, text });
  // Two of these hold things that must never be shown, to prove that they are taken out.
  const logs = ([
    [0.2, 'Info', 'Engine', 'Checked the model: ready'],
    [2, 'Info', 'Engine', 'run-note-14 ended after 41s: Done'],
    [2.01, 'Info', 'Documents', 'Read page 3 of Inspection-report-14.pdf: Bearing temperature 82 °C. Limit is 75 °C.'],
    [2.02, 'Info', 'Engine', 'Started run-note-14 in note-14'],
    [3, 'Warning', 'Engine', 'run-sort-reports is waiting for a person'],
    [5, 'Error', 'Documents', 'Couldn’t open Boiler-log-Nov.xlsx, password="steam-2026"'],
    [6, 'Info', 'Scheduler', 'Started Daily inspection digest'],
    [26, 'Warning', 'Engine', 'Memory is above 70 percent'],
    [30, 'Error', 'Network guard', 'Stopped an email. No connection was made.'],
  ] as const).map(([hours, level, source, text], i) => line(hours, level, source, text, i));

  // Worktrees ---------------------------------------------------------------------
  const worktree = (id: string, name: string, agentName: string, folder: string, state: Worktree['state'], files: Diff['files']): MockWorktree =>
    ({ id, name, agent: agentName, folder, owner: meena, state, filesChanged: files.length, sentForApproval: false, diff: { files } });
  const worktrees = [
    worktree('tidy-shift-logs', 'Tidy the shift logs', 'File agent', 'Shift logs', 'Ready to merge', ['18', '19', '20'].map((d) => ({
      name: `Shift-log-${d}-Dec.docx`,
      lines: ['  06:00 Took over from night shift.', '- 06:00 Took over from night shift.', '- P204 stopped for ten minutes, bearing hot.', '+ 07:30 P-204 stopped for ten minutes, bearing hot.', '  13:40 Guard on P-207 reported loose.'],
    }))),
    worktree('name-by-pump', 'Add pump numbers to reports', 'File agent', 'Reports', 'Has changes', ['Oct', 'Nov', 'Dec', 'Summary', 'Actions'].map((m) => ({
      name: `Reports-${m}.docx`, lines: [`  ${m} inspections`, '- Pump: not filled in', '+ Pump: P-204', '  Checked by: A. Prakash'],
    }))),
    worktree('total-hours', 'Total the hours', 'Code writer', 'Reports', 'Clean', []),
    worktree('invoice-dates', 'Fix the invoice dates', 'File agent', 'Vendor invoices', 'Merged', [{ name: 'Invoice-list.xlsx', lines: ['- 03/12/2026', '+ 3 December 2026'] }]),
  ];

  return {
    workspace: 'Pump House Maintenance',
    script: sampleScript,
    currentUserId: 'meena',
    people: [{ ...kavitha, role: 'Administrator' }, { ...arun, role: 'Supervisor' }, { ...meena, role: 'Engineer' }],
    docs,
    agents,
    drafts: new Map([[
      'shift-handover-writer',
      {
        id: 'shift-handover-writer', name: 'Shift handover writer', job: SHIFT_JOB, description: SHIFT_DESCRIPTION, instructions: SHIFT_INSTRUCTIONS,
        access: [{ folder: 'Shift logs', can: ['look'] }], risk: 'Low', requiredApprovers: 1, advanced: advancedFor('Shift handover writer', ['Shift logs']), rev: 1,
      },
    ]]),
    reviews: new Map(reviews.map((r) => [r.id, r])),
    testResults: new Map(),
    updates: [{ id: 'reading-tool', title: 'A newer reading tool is ready', agents: ['Scan summariser', 'Document helper', 'Code writer'] }],
    removedDocs: [],
    sessions,
    work,
    skills,
    logs,
    programs: { policy: 'ask', list: [{ id: 'count-pages', name: 'count_pages.py', folder: 'Reports' }], rev: 1 },
    removedSessions: [],
    worktrees,
    automations,
    schedulerOn: true,
    activity: [
      entry('e1', at(0, '10:20'), 'Meena Krishnan', 'Approvals', 'Sent Meeting task lister for approval', 'Arun Prakash and Kavitha Raman can approve it.', '9f2c 41ab 07de 5510 c3e8 92b4'),
      entry('e2', at(0, '09:40'), 'Orchestrator', 'Blocked', 'Stopped a link in Inspection-report-14.pdf from opening a website', 'The link was never opened, and nothing left this computer.', '03ce 88b1 f27d 4a60 9d15 e7c2', 'Blocked'),
      entry('e3', at(0, '09:12'), 'Meena Krishnan', 'Documents', 'Saved Inspection-note-14.docx', 'One page, saved in Documents from Chat.', '51d0 e7f3 b86a 2c19 004f ad77'),
      entry('e4', at(1, '16:20'), 'Arun Prakash', 'Documents', 'Added Pump-P204-manual.pdf', '96 pages, 18.6 MB.', 'c08b 3de1 94f5 7a26 e1b0 38cc'),
      entry('e5', at(1, '14:05'), 'Meena Krishnan', 'Blocked', 'Stopped a request to send an email', 'The request came from Chat. Nothing was sent.', 'b71e 05d9 6c3a f284 1e97 40ab', 'Blocked'),
      entry('e6', at(2, '11:42'), 'Meena Krishnan', 'Programs run', 'Ran a program in the sealed test area', 'It added up the Hours column in Shift-hours-Dec.xlsx. No files were changed.', '6a94 c1f7 82be 0d53 a9e6 7f18'),
      entry('e7', at(3, '16:05'), 'Kavitha Raman', 'Settings', 'Gave Arun Prakash the Supervisor role', 'Arun can now approve agents built by other people.', '27ae 60f9 1b4d d382 5c7e f013'),
      entry('e8', at(3, '10:26'), 'Meena Krishnan', 'File changes', 'Merged 1 changed file into Vendor invoices', 'From the worktree Fix the invoice dates. Arun Prakash approved it.', '94d8 2b0c e561 a73f 1c86 d0f5'),
      entry('e9', at(4, '14:31'), 'Orchestrator', 'Blocked', 'Blocked a connection attempt by a spreadsheet link', 'The link was in Vendor-list.xlsx. Nothing was sent.', 'e6b4 0a92 cf38 71d5 b20e 4496', 'Blocked'),
      entry('e10', automations[2]!.runs[0]!.at, 'Orchestrator', 'Automations', 'Weekly vendor invoice check failed', INVOICE_FAILURE, '18f3 9ec7 5a2d 60b4 e8d1 3c79', 'Failed'),
      entry('e11', at(10, '11:08'), 'Arun Prakash', 'Approvals', 'Approved Scan summariser, version 3', 'One approval was needed.', '7710 b5ce 2fa9 e043 8d61 1b3f'),
    ].sort((a, b) => b.at.localeCompare(a.at)),
    access: [
      ...([
        ['Shift logs', 412, 'Normal', ['look', 'change']],
        ['Inspection reports', 128, 'Normal', ['look']],
        ['Reports', 86, 'Normal', ['look', 'change', 'run']],
        ['Pump manuals', 31, 'Normal', ['look']],
        ['Vendor invoices', 57, 'Normal', ['look']],
        ['Confidential', 214, 'Confidential', ['look']],
      ] as const).map(([folder, files, sensitivity, can]): AccessRule => ({ kind: 'folder', id: slug(folder), folder, files, sensitivity, can: [...can], rev: 1 })),
      { kind: 'app', id: 'word', app: 'Word', use: 'Opens and saves notes', allowed: true, rev: 1 },
      { kind: 'app', id: 'excel', app: 'Excel', use: 'Opens logs and tables', allowed: true, rev: 1 },
      { kind: 'app', id: 'pdf', app: 'PDF reader', use: 'Shows reports and manuals', allowed: true, rev: 1 },
      { kind: 'app', id: 'mail', app: 'Email', use: 'Could let files leave this computer', allowed: false, rev: 1 },
    ],
    settings: {
      models: [
        { id: 'general', name: 'General assistant', use: 'Reads scans, answers questions, writes notes', size: '4.7 GB', technicalName: 'qwen2.5-vl-7b-instruct-q4' },
        { id: 'code', name: 'Code helper', use: 'Writes and tests small programs', size: '4.4 GB', technicalName: 'qwen2.5-coder-7b-instruct-q4' },
        { id: 'checker', name: 'Checker', use: 'Double-checks answers against your documents', size: '2.0 GB', technicalName: 'llama-3.2-3b-instruct-q4' },
      ],
      storage: { recycleSize: '1.2 GB', recycleFiles: 48, undoDays: 30 },
      suggestions: false,
      documents: { saveFromChat: true, keepRemovedDays: 30 },
      ...workSettings(),
      rev: 1,
    },
    system: {
      name: 'akaza', online: true, platform: 'Windows, 64-bit', os: 'Windows 11 Home', processor: 'Intel Core i7-12650H', version: '0.1.0',
      cpu: { cores: 16, load: 12 }, memory: { usedGB: 11.3, totalGB: 15.8 }, disk: { freeGB: 182, totalGB: 447 },
      engine: { online: true, model: 'General assistant', size: '4.7 GB' },
    },
  };
}
/** Extra runs on each earlier day, starting with yesterday. */
const EARLIER_RUNS = [4, 2, 0, 5, 6, 3, 4, 2, 1, 0, 6, 5, 7, 3, 4, 1, 0, 5, 3, 6, 4, 2, 0, 1, 3, 5, 4, 2, 1, 0];
const OLDER_DOCS: [name: string, pages: number, sizeMB: number, line: string][] = [
  ['Inspection-report-13.pdf', 6, 2.2, 'Six pumps inspected. No remarks.'],
  ['Inspection-report-12.pdf', 5, 2.1, 'Oil topped up on P-201.'],
  ['Shift-log-19-Dec.docx', 2, 0.2, 'A quiet shift. All pumps running.'],
  ['Shift-log-18-Dec.docx', 2, 0.2, 'P-210 cleaned and restarted.'],
  ['Pump-P201-manual.pdf', 88, 16.4, 'Pump P-201: operation and care.'],
  ['Pump-P207-manual.pdf', 92, 17.2, 'Pump P-207: operation and care.'],
  ['Meeting-notes-Dec.docx', 3, 0.3, 'Order a bearing for P-204. Arun, before Friday.'],
  ['Vendor-list.xlsx', 4, 0.6, 'Bearings, bolts and seals: three vendors.'],
  ['Purchase-order-1182.pdf', 2, 0.8, 'Bearing set for P-204, quantity 2.'],
  ['Pump-house-2-layout.pdf', 1, 9.6, 'Pump house 2, all six pumps.'],
  ['Pump-house-1-layout.pdf', 1, 8.9, 'Pump house 1, four pumps.'],
  ['Safety-rules-2026.pdf', 34, 6.3, 'Lock out the pump before opening the guard.'],
  ['Spare-parts-2026.xlsx', 9, 1.1, 'Coupling bolts M12, 40 in stock.'],
  ['Cooling-water-tests.pdf', 14, 4.7, 'Water quality within limits.'],
  ['Training-notes.docx', 11, 0.9, 'How to read a vibration chart.'],
  ['Boiler-log-Oct.xlsx', 3, 0.4, 'Steam pressure within limits on all 31 days.'],
  ['Generator-manual.pdf', 120, 24.8, 'Generator G-1: operation and care.'],
  ['Motor-test-sheets.pdf', 22, 12.5, 'All motors passed the insulation test.'],
  ['Maintenance-plan-2026.xlsx', 7, 1.3, 'P-204: bearing check every month.'],
  ['Site-photos-Nov.pdf', 18, 27.5, 'Photos of pump house 2 after painting.'],
  ['Inspection-checklist.docx', 2, 0.2, 'Oil, bearing, guard, vibration, leaks.'],
];
