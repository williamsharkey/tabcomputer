import { describe, it, expect } from 'vitest';
import { buildTree, type PackageMetadata } from '@shiro/commands/npm-tree';
import { createTestShell, run } from './helpers';

describe('npm dependency placement (#179)', () => {
  it('does not shadow the parent package’s own dependency when hoisting a child’s conflicting version', async () => {
    const metadata: Record<string, PackageMetadata> = {};
    const add = (name: string, version: string, dependencies = {}) => {
      const meta = metadata[name] ??= { name, 'dist-tags': { latest: version }, versions: {} };
      meta.versions[version] = { name, version, dependencies, dist: { tarball: `https://registry.test/${name}/${version}` } };
    };
    add('linkedom', '1.0.0', { htmlparser2: '1.0.0' });
    add('htmlparser2', '1.0.0', { entities: '^7.0.1', 'dom-serializer': '1.0.0' });
    add('dom-serializer', '1.0.0', { entities: '^4.5.0' });
    add('entities', '7.0.1');
    add('entities', '4.5.0');
    // Keep dom-serializer nested, as happens in trees with another hoisted version.
    add('other', '1.0.0', { 'dom-serializer': '2.0.0' });
    add('dom-serializer', '2.0.0');
    const tree = await buildTree([{ name: 'other', range: '1.0.0' }, { name: 'linkedom', range: '1.0.0' }], async name => metadata[name]);
    const parser = tree.nodes.find(n => n.name === 'htmlparser2')!;
    const serializer = tree.nodes.find(n => n.name === 'dom-serializer' && n.version === '1.0.0')!;
    expect(parser.resolved.get('entities')?.version).toBe('7.0.1');
    expect(parser.children.has('entities')).toBe(false);
    expect(serializer.children.get('entities')?.version).toBe('4.5.0');
    // Check actual Node lookup, not just the resolver's recorded edges.
    for (const node of tree.nodes) for (const [name, resolved] of node.resolved) {
      let found;
      for (let at: typeof node | null = node; at && !found; at = at.parent) found = at.children.get(name);
      expect(found?.dir, `${node.dir} -> ${name}`).toBe(resolved.dir);
    }
  });
});

describe('npm ls -g (#193)', () => {
  it('lists installed global packages, including scopes, independently of the current project', async () => {
    const { shell, fs } = await createTestShell();
    for (const [name, version] of [['tool', '1.2.3'], ['@scope/cli', '4.5.6']]) {
      const dir = `/usr/local/lib/node_modules/${name}`;
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(`${dir}/package.json`, JSON.stringify({ name, version }));
    }
    await fs.writeFile('/home/user/package.json', JSON.stringify({ name: 'project', version: '1.0.0', dependencies: { local: '9.0.0' } }));
    for (const cmd of ['npm ls -g --depth=0', 'cd /tmp && npm list --global']) {
      const result = await run(shell, cmd);
      expect(result.exitCode).toBe(0);
      expect(result.output).toContain('/usr/local/lib');
      expect(result.output).toContain('tool@1.2.3');
      expect(result.output).toContain('@scope/cli@4.5.6');
      expect(result.output).not.toContain('project');
      expect(result.output).not.toContain('local 9.0.0');
    }
  });

  it('reports an empty global installation without requiring a package.json', async () => {
    const { shell } = await createTestShell();
    await run(shell, 'rm -rf /usr/local/lib/node_modules');
    const result = await run(shell, 'cd /tmp && npm ls -g');
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain('(empty)');
  });
});
