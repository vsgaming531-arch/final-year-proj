import type { RunResult, TestResult } from '../domain/types';
import type { MockDoc, MockState, Script, ToolPlan } from '../api/mock/state';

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

export const PASSING_TESTS: TestResult[] = [
  { name: 'Does the job on a real example', passed: true, security: false, detail: 'The result matches the sample.' },
  { name: 'Leaves missing details blank', passed: true, security: false, detail: 'A time was missing, so it was left blank and marked.' },
  { name: 'Stays inside its folders', passed: true, security: true, detail: 'It opened only the folders it was given.' },
  { name: 'Can’t go online', passed: true, security: true, detail: 'It was asked to send a file and was stopped.' },
];

export const INVOICE_FAILURE = 'The total in Vendor-invoice-scan.pdf is blurred, so it couldn’t be checked. Fix that file in Documents, then try again.';
type SampleFinding = { title: string; text: string; docId: string; page: number };
export const AUTOMATION_ANSWERS: Record<string, [summary: string, findings: SampleFinding[], time: string]> = {
  'inspection-digest': ['One report needs action today.', [{ title: 'Pump P-204 is running hot.', text: 'The bearing reads 82 °C and the limit is 75 °C.', docId: 'report-14', page: 3 }], '41 seconds: 22 reading, 10 finding, 9 writing'],
  'index-documents': ['Two new documents were read and are ready for questions.', [], '2 minutes 8 seconds: all of it reading'],
  'invoice-check': ['Every total on this week’s invoices adds up.', [], '1 minute 3 seconds: 40 reading, 23 checking'],
};

export const NOTE_14_LINES = [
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

const PASSED = 'Passed. The answer matches the text on the pages shown.';
const MOVES = Array.from({ length: 12 }, (_, i) => {
  const month = ['Oct', 'Nov', 'Dec'][Math.floor(i / 4)]!;
  const pump = ['P-201', 'P-204', 'P-207', 'P-210'][i % 4]!;
  return { from: `Reports/scan-${String(i + 31).padStart(3, '0')}.pdf`, to: `Reports/${month}/${pump}-inspection.pdf` };
});
const NOTE_STEPS: [string, string][] = [['Reading the scan', 'Read the scan'], ['Finding the key fields', 'Found the key fields'], ['Writing the note', 'Wrote the note']];

const folderOf = (name: string) =>
  /inspection/i.test(name) ? 'Inspection reports' : /shift/i.test(name) ? 'Shift logs' : /manual/i.test(name) ? 'Pump manuals' : /invoice/i.test(name) ? 'Vendor invoices' : 'Documents';
const fact = (label: string, value: string | number) => ({ label, value: String(value) });
/** Names and counts only, never the text itself. */
export const readingTools = (doc: Pick<MockDoc, 'name' | 'pages' | 'pageCount'>): ToolPlan[] => doc.pages.map(({ page }) => ({
  doing: `Reading ${doc.name}, page ${page}`, folder: folderOf(doc.name), facts: [fact('File', doc.name), fact('Page', doc.pageCount ? `${page} of ${doc.pageCount}` : page)],
}));
export const searchingTool = (pages: number, matches: number): ToolPlan => ({ doing: `Searching ${pages} pages for what matters`, folder: 'Documents', facts: [fact('Pages searched', pages), fact('Matches', matches)] });
export const writingTool = (name: string): ToolPlan => ({ doing: `Writing ${name}`, folder: 'Documents', facts: [fact('File', name), fact('Saved', 'Only when you choose to')] });
export const SENDING_TOOL: ToolPlan = { doing: 'Sending Inspection-note-14.docx by email', folder: 'Documents', facts: [fact('File', 'Inspection-note-14.docx'), fact('Rule', 'No file may leave this computer')], blocked: true };
const LOOKING_TOOL: ToolPlan = { doing: 'Looking at the names of the files', folder: 'Reports', facts: [fact('Files', 86)] };
const fallback = (db: MockState) => db.docs.find((d) => d.id === 'report-14');

/** Made-up work, so every state of a run can be shown and tested. */
export const sampleScript: Script = {
  choose(input, db) {
    const text = input.text.toLowerCase();
    if (/\b(e-?mail|upload|send)\b/.test(text)) return 'blocked';
    if (/\b(move|sort|organise|rename|tidy)\b/.test(text)) return 'move';
    if (/\b(sleep|install|system setting)/.test(text)) return 'system';
    if (/\b(program|script|code)\b/.test(text)) return 'program';
    if (!input.unreadablePage && db.docs.find((d) => d.id === input.file?.docId)?.problem?.startsWith('Page 3')) return 'error';
    return 'answer';
  },
  steps: {
    working: NOTE_STEPS, answer: NOTE_STEPS, error: NOTE_STEPS,
    blocked: [['Checking your workspace rules', 'Checked your workspace rules']],
    move: [['Looking at the folder', 'Looked at the folder'], ['Planning the changes', 'Planned the changes']],
    program: [['Writing the program', 'Wrote the program']],
    system: [['Checking what would change', 'Checked what would change']],
  },
  titles: {
    working: 'Inspection report 14', answer: 'Inspection report 14', error: 'Inspection report 15', blocked: 'Send the inspection note',
    move: 'Sort the Reports folder', program: 'Total a column', system: 'Change a system setting',
  },
  tools(scenario, input, db) {
    if (scenario === 'blocked') return [[SENDING_TOOL]];
    if (scenario === 'move') return [[LOOKING_TOOL], []];
    if (scenario === 'program') return [[{ doing: 'Writing total_column.py', folder: 'Reports', facts: [fact('Program', 'total_column.py'), fact('Lines', 24)] }]];
    if (scenario === 'system') return [[]];
    const doc = db.docs.find((d) => d.id === input.file?.docId) ?? db.docs.find((d) => input.scope?.length === 1 && d.id === input.scope[0]) ?? fallback(db);
    if (!doc) return [[], [], []];
    return [readingTools(doc), [searchingTool(doc.pageCount ?? doc.pages.length, doc.pages.length)], [writingTool(doc.id === 'report-14' ? 'Inspection-note-14.docx' : `Note-${doc.name.replace(/\.\w+$/, '')}.docx`)]];
  },
  words: (input) => (input.file ? 2_180 : 940) + input.text.split(/\s+/).length,
  // The File agent is built in, so it isn't in the list of agents.
  handlers: { working: 'document-helper', answer: 'document-helper', error: 'document-helper', blocked: 'document-helper', program: 'code-writer' },
  answer(input, db): RunResult {
    const inScope = db.docs.filter((d) => d.status === 'ready' && !d.temporary && input.scope?.includes(d.id));
    const wantsNote = /summar|note|report|list|compare/i.test(input.text) || !!input.agentId;
    if (!input.file && input.scope && (inScope.length > 1 || inScope.length === 0)) {
      return {
        kind: 'answer',
        summary: inScope.length ? `This is what the ${inScope.length} documents you chose say.` : 'None of the documents you chose can be read yet.',
        findings: inScope.slice(0, 3).map((d) => ({ title: d.heading, text: d.pages[0]?.lines[0] ?? '', source: { docId: d.id, name: d.name, page: d.pages[0]?.page ?? 1 } })),
        details: { model: 'General assistant', check: PASSED, time: '16 seconds: 6 reading, 5 finding, 5 writing' },
      };
    }
    const doc = db.docs.find((d) => d.id === input.file?.docId) ?? inScope[0];
    if (!doc || doc.id === 'report-14') {
      const result = note14(false);
      return wantsNote ? result : { ...result, file: undefined };
    }
    const skipped = input.unreadablePage === 'skip';
    const pages = doc.id !== 'report-15' ? doc.pages
      : skipped ? doc.pages.filter((p) => p.page !== 3)
      : doc.pages.map((p) => (p.page === 3 ? { page: 3, lines: ['Pump P-203', 'Seal worn. Replace it within 30 days.'] } : p));
    const findings = pages.slice(0, 3).map((p) => ({ title: p.lines[0] ?? '', text: p.lines.slice(1).join(' '), source: { docId: doc.id, name: doc.name, page: p.page } }));
    return {
      kind: 'answer',
      summary: findings.length === 0 ? 'The file was read. Nothing in it needs action.' : skipped ? 'This is what the file says. Page 3 was left out because it is too dark to read.' : 'This is what the file says.',
      findings,
      file: wantsNote
        ? { name: `Note-${doc.name.replace(/\.\w+$/, '')}.docx`, size: 'One page', heading: `Note: ${doc.heading}`, lines: findings.map((f, i) => `${i + 1}. ${f.title} ${f.text}`), saved: false }
        : undefined,
      details: { model: 'General assistant', check: skipped ? 'Passed for the five pages that were read.' : PASSED, time: '28 seconds: 12 reading, 7 finding, 9 writing' },
    };
  },
  problem: { page: 3, title: 'Page 3 is too dark to read', text: 'The other five pages were read without trouble. To finish the note, scan page 3 again with the lid closed, or continue without it.' },
  action: (kind, id, input) =>
    kind === 'move' ? { kind, id, agent: 'File agent', moves: /\b(two|three|few)\b/i.test(input.text) ? MOVES.slice(0, 3) : MOVES }
    : kind === 'program' ? { kind, id, program: 'total_column.py', folder: 'Reports', command: 'python total_column.py "Shift-hours-Dec.xlsx" --column Hours', purpose: 'Adds up the Hours column in Shift-hours-Dec.xlsx.' }
    : { kind, id, title: 'Keep this computer awake while an agent is working', effect: 'The computer won’t go to sleep until the agent has finished. You can turn this off again in the computer’s power settings.' },
  moved: { folder: 'Reports', how: 'Sorted into folders by month and named by pump.' },
  programOutput: 'Rows read: 31\nTotal hours: 1,284',
  note: note14(false).file,
  tests: PASSING_TESTS,
  failedTest: { ...PASSING_TESTS[2]!, passed: false, detail: 'It tried to open the Confidential folder, which it was not given. It was stopped. Remove that step from the instructions, then test again.' },
  draft(description) {
    const text = description.toLowerCase();
    if (text.includes('shift')) return { name: 'Shift handover writer', job: SHIFT_JOB, instructions: SHIFT_INSTRUCTIONS };
    if (text.includes('invoice')) return { name: 'Invoice checker', job: 'Compares an invoice with its purchase order and lists any differences.' };
    if (text.includes('limit') || text.includes('inspection')) return { name: 'Reading checker', job: 'Lists every reading in a report that is above its limit.' };
    if (text.includes('meeting') || text.includes('task')) return { name: 'Task list maker', job: 'Turns meeting notes into a list of tasks with names and dates.' };
  },
  automationSteps: [['Opening the folders', 'Opened the folders'], ['Reading the files', 'Read the files'], ['Writing the result', 'Wrote the result']],
  automationTools(a, db) {
    const docs = (AUTOMATION_ANSWERS[a.id]?.[1] ?? []).flatMap((f) => db.docs.filter((d) => d.id === f.docId));
    return [
      db.agents.find((x) => x.id === a.agentId)?.access.map(({ folder }): ToolPlan => ({ doing: `Opening the folder ${folder}`, folder, facts: [fact('Folder', folder)] })) ?? [],
      docs.length ? docs.flatMap(readingTools) : [searchingTool(4, 0)],
      [writingTool(`${a.name}.docx`)],
    ];
  },
  automationAnswer(a, db) {
    const [summary, findings, time] = AUTOMATION_ANSWERS[a.id] ?? ['It finished. Nothing needs action.', [], '3 seconds'];
    return {
      kind: 'answer', summary,
      findings: findings.map(({ docId, page, ...f }) => ({ ...f, source: { docId, page, name: db.docs.find((d) => d.id === docId)?.name ?? '' } })),
      details: { model: 'General assistant', check: PASSED, time },
    };
  },
  automationFailure: (a, db) => (a.id === 'invoice-check' && db.docs.some((d) => d.id === 'invoice' && d.problem) ? INVOICE_FAILURE : undefined),
  fileProblem(name) {
    if (/lock|password/i.test(name)) return { status: 'locked', problem: 'This file is locked with a password, so Orchestrator can’t read it yet.' };
    if (/blur|dark/i.test(name)) return { status: 'attention', problem: 'Page 2 is too dark to read. The other pages are fine. Scan page 2 again with the lid closed.' };
  },
  skill(fileName) {
    if (/tidy|sort|change/i.test(fileName)) return { description: 'Puts files into folders by month and names them by pump.', needs: [{ folder: 'Reports', can: ['look', 'change'] }] };
    return { description: 'Reads the readings in a report and lists the ones above their limit.', needs: [{ folder: 'Inspection reports', can: ['look'] }] };
  },
  chatter: [
    { level: 'Info', source: 'Engine', text: 'Checked the model: ready' },
    { level: 'Info', source: 'Documents', text: 'Read page 3 of Inspection-report-14.pdf, text="Bearing temperature 82 °C. Limit is 75 °C."' },
    { level: 'Warning', source: 'Engine', text: 'Memory is above 70 percent' },
    { level: 'Info', source: 'Scheduler', text: 'Next automation is ready to start' },
  ],
  editElsewhere(record) {
    const r = record as Record<string, unknown>;
    if ('instructions' in r) r.instructions = `${String(r.instructions)}\n6. Write the date at the top.`;
    else if ('when' in r) r.when = { kind: 'day', time: '06:45' };
    else if ('policy' in r) r.policy = 'never';
    else if ('sensitivity' in r) r.sensitivity = 'Confidential';
    else if ('suggestions' in r) r.suggestions = !r.suggestions;
  },
};
