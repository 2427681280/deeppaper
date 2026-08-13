const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const sourcePath = path.join(__dirname, '..', 'src', 'data', 'commandCatalog.ts');
const source = fs.readFileSync(sourcePath, 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const sandbox = { exports: {}, module: { exports: {} } };
sandbox.module.exports = sandbox.exports;
vm.runInNewContext(compiled, sandbox, { filename: sourcePath });
const entries = sandbox.module.exports.COMMAND_CATALOG;

assert.ok(Array.isArray(entries));
assert.ok(entries.length >= 180, 'Command catalog should remain comprehensive.');
assert.deepEqual([...new Set(entries.map((entry) => entry.scope))].sort(), ['git', 'linux']);
for (const entry of entries) {
  assert.ok(entry.group && entry.name && entry.command && entry.description, 'Every command needs complete metadata.');
  assert.ok(entry.scope === 'linux' || entry.scope === 'git');
}

const uniqueKeys = new Set(entries.map((entry) => `${entry.scope}\0${entry.command}`));
assert.equal(uniqueKeys.size, entries.length, 'Commands must not be duplicated within a scope.');
assert.ok(new Set(entries.filter((entry) => entry.scope === 'linux').map((entry) => entry.group)).size >= 9);
assert.ok(new Set(entries.filter((entry) => entry.scope === 'git').map((entry) => entry.group)).size >= 8);
assert.ok(entries.some((entry) => entry.command === 'git status --short --branch'));
assert.ok(entries.some((entry) => entry.command === 'git reset --hard <提交ID>' && entry.dangerous));
assert.ok(entries.some((entry) => entry.command === 'rm -rI <目录路径>' && entry.dangerous));
assert.ok(entries.some((entry) => entry.command === 'systemctl status <服务名>'));

const rendererTypes = fs.readFileSync(path.join(__dirname, '..', 'src', 'types.ts'), 'utf8');
const mainTypes = fs.readFileSync(path.join(__dirname, '..', 'electron', 'shared', 'types.ts'), 'utf8');
for (const contents of [rendererTypes, mainTypes]) {
  assert.match(contents, /SIDEBAR_MIN_WIDTH\s*=\s*340/);
  assert.match(contents, /SIDEBAR_MAX_WIDTH\s*=\s*500/);
}

console.log(`Command catalog and sidebar width tests passed (${entries.length} Linux/Git commands, 340–500 px).`);
