import type { Action } from '../shared/contract';
import { RUN_SCHEMA_VERSION, type Run, type Step, type StepResult } from '../shared/run';
import type { Agent, Clock, Network, Store, Web } from './interfaces';
import { type RunEvent, transition } from './lifecycle';

export type RunEngineDeps = {
  agent: Agent;
  web: Web;
  store: Store;
  clock: Clock;
  network: Network;
};

// Runs the agent loop and is the only writer of Runs (ADR 0001, ADR 0007).
// It asks the Agent for one Action at a time, carries it out, saves the Step,
// and, once the Agent calls `finish`, has the Agent write the Report.
export type RunEngine = ReturnType<typeof createRunEngine>;

export function createRunEngine({ agent, web, store, clock }: RunEngineDeps) {
  async function carryOut(action: Action): Promise<StepResult> {
    switch (action.name) {
      case 'search':
        return { type: 'search', results: await web.search(action.query) };
      case 'open_page':
        return { type: 'page', ...(await web.readPage(action.url)) };
      case 'finish':
        return { type: 'finish' };
    }
  }

  function transitionOrThrow(run: Run, event: RunEvent): Run {
    const next = transition(run, event);
    if (!next.accepted) throw new Error(next.reason);
    return next.run;
  }

  async function research(run: Run): Promise<Run> {
    while (run.status === 'running') {
      const action = await agent.decide(run);

      // Saved as pending before it runs, so a restart can run it again (ADR 0006).
      const pending: Step = {
        status: 'pending',
        action,
        startedAt: clock.now(),
      };
      run = { ...run, steps: [...run.steps, pending] };
      await store.saveRun(run);

      const result = await carryOut(action);
      const done: Step = {
        ...pending,
        status: 'done',
        finishedAt: clock.now(),
        result,
      };
      run = { ...run, steps: [...run.steps.slice(0, -1), done] };

      if (action.name === 'finish')
        run = transitionOrThrow(run, { type: 'finish', language: action.language });
      await store.saveRun(run);
    }
    return run;
  }

  async function writeReport(run: Run): Promise<Run> {
    let report = '';
    for await (const chunk of agent.writeReport(run)) report += chunk;
    run = transitionOrThrow(run, { type: 'reportComplete', report });
    await store.saveRun(run);
    return run;
  }

  return {
    // Starts a Run and carries it through to its Report. Resolves with the
    // Run's id once the Run has finished.
    async startRun(question: string): Promise<string> {
      let run: Run = {
        schemaVersion: RUN_SCHEMA_VERSION,
        id: crypto.randomUUID(),
        question,
        createdAt: clock.now(),
        status: 'running',
        steps: [],
      };
      await store.addRun(run);

      run = await research(run);
      await writeReport(run);
      return run.id;
    },
  };
}
