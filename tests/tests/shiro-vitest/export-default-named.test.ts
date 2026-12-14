/**
 * `export default class C` / `export default function f` keep C and f bound in the module,
 * as a declaration does: ink 4's App.js reads `App` after `export default class App`.
 */
import { describe, it, expect } from 'vitest';
import { transformESModules } from '@shiro/commands/jseval/module-transform';

function load(src: string): any {
  const code = transformESModules(src);
  const module = { exports: {} as any };
  new Function('__shiro_module', '__shiro_require', 'exports', 'module', code)(module, () => ({}), module.exports, module);
  return module.exports;
}

describe('export default with a name', () => {
  it('a class stays bound after it', () => {
    const C = load('export default class App { static k = 1 }\nObject.defineProperty(App, "displayName", { value: "InternalApp" });\n');
    expect(C.displayName).toBe('InternalApp');
    expect(new C()).toBeInstanceOf(C);
  });
  it('a function is bound and hoisted, async and generator ones too', () => {
    expect(load('g.x = 1;\nexport default function g() { return 2 }\n').x).toBe(1);
    expect(load('export default async function h() {}\nh.y = 3;\n').y).toBe(3);
    expect(load('export default function* gen() { yield 1 }\ngen.z = 4;\n').z).toBe(4);
  });
  it('anonymous defaults and expressions are unchanged', () => {
    expect(load('export default function () { return 5 }\n')()).toBe(5);
    expect(typeof load('export default class { }\n')).toBe('function');
    expect(load('const v = 6;\nexport default v;\n')).toBe(6);
  });
  it('keeps class declarations and understands anonymous subclasses', () => {
    for (const pad of ['', '\n// ' + 'x'.repeat(510000)]) {
      expect(load('export default class Ink {} Ink.value = 42;' + pad).value).toBe(42);
      expect(new (load('export default class extends Array {}' + pad))()).toBeInstanceOf(Array);
    }
  });
  it('bundled (large-file) path too', () => {
    const pad = '\n// ' + 'x'.repeat(510000) + '\n';
    const C = load('export default class Big { }\nBig.tag = "b";' + pad);
    expect(C.tag).toBe('b');
  });
});
