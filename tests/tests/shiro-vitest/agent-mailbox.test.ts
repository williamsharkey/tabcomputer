import { it, expect } from 'vitest';
import { agentCmd } from '@shiro/commands/agent';
import { createTestShell, run } from './helpers';

async function setup() {
  const { shell } = await createTestShell();
  shell.commands.register(agentCmd);
  const other = shell.fork();
  return {
    alice: (args: string) => run(shell, 'agent --as alice ' + args),
    bob: (args: string) => run(other, 'agent --as bob ' + args),
  };
}

it('labels messages and sends a receipt exactly once', async () => {
  const { alice, bob } = await setup();
  const sent = await alice('review bob "check the header"');
  expect(sent.exitCode).toBe(0);
  const id = sent.output.trim();
  expect((await bob('inbox')).output).toContain('[from alice] review ' + id + ' check the header');
  await bob('ack ' + id);
  await bob('ack ' + id);
  expect((await bob('inbox')).output).toBe('');
  expect((await bob('inbox --all')).output).toContain(id);
  expect((await alice('inbox')).output.match(/acknowledged/g)).toHaveLength(1);
});

it('waits for a reply to the particular question and times out without one', async () => {
  const { alice, bob } = await setup();
  const waiting = alice("ask bob 'Which branch?' --wait 2000");
  let id;
  for (let i = 0; !id && i < 20; ++i) {
    await new Promise(r => setTimeout(r, 5));
    id = (await bob('inbox')).output.match(/ask ([a-f0-9-]+)/)?.[1];
  }
  expect(id).toBeTruthy();
  await bob('send alice unrelated');
  await bob('reply ' + id + ' main');
  const response = await waiting;
  expect(response.exitCode).toBe(0);
  expect(response.output).toContain('re ' + id + ' main');
  expect((await alice('ask bob Later --wait 5')).exitCode).toBe(1);
});

it('keeps rules alongside work items, rejects invalid labels and leaves invalid JSON out', async () => {
  const { alice, bob } = await setup();
  await Promise.all([alice('state rules \'{"reload":false}\''), bob('state task \'{"branch":"work"}\'')]);
  expect((await bob('state task broken')).exitCode).toBe(2);
  expect(JSON.parse((await alice('state')).output)).toEqual({ rules: { reload: false }, task: { branch: 'work' } });
  expect((await bob('send ../test nope')).exitCode).toBe(2);
});
