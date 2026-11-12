import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';

const BIN = new URL('../bin/pele.mjs', import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), 'pele-cli-'));
const FLOW = 'flowchart LR\n  A[Início] --> B[Fim]\n';

const pele = (args, input) => spawnSync(process.execPath, [BIN, ...args], { input, encoding: 'utf8' });

// Every PNG filter leaves the first pixel of the first row unchanged, so no full decoder is needed.
function topLeftPixel(png) {
  const idat = [];
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    if (png.toString('ascii', at + 4, at + 8) === 'IDAT') idat.push(png.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  const [, r, g, b] = inflateSync(Buffer.concat(idat));
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

test('stdin vira SVG no stdout', () => {
  const run = pele([], FLOW);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /^<svg[^>]*class="pele pele-flowchart"/);
  assert.match(run.stdout, />Início</);
});

test('PNG escuro sai com o fundo do tema', () => {
  const out = join(dir, 'dark.png');
  const run = pele(['-o', out, '--theme', 'dark'], FLOW);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(topLeftPixel(readFileSync(out)), '#0d1117');
});

test('tema de arquivo .css vale no PNG', () => {
  const css = join(dir, 'tema.css');
  writeFileSync(css, '.pele { --pele-bg: #fffcf0; }');
  const out = join(dir, 'custom.png');
  const run = pele(['-o', out, '--theme', css], FLOW);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(topLeftPixel(readFileSync(out)), '#fffcf0');
});

test('erro de sintaxe sai com código 1 e linha:coluna', () => {
  const run = pele([], 'flowchart LR\n  A -->\n');
  assert.equal(run.status, 1);
  assert.match(run.stderr, /^<stdin>:2:\d+: /);
});

test('--check em .md aponta a linha do arquivo no bloco quebrado', () => {
  const md = join(dir, 'pr.md');
  writeFileSync(md, ['# PR', '', '```mermaid', FLOW.trim(), '```', '', 'texto', '', '```mermaid', 'flowchart LR', '  A -->', '```', ''].join('\n'));
  const run = pele(['--check', md]);
  assert.equal(run.status, 1);
  assert.match(run.stderr, new RegExp(`^${md}:12:\\d+: `));
});

test('--check em .md válido passa', () => {
  const md = join(dir, 'ok.md');
  writeFileSync(md, `Resumo\n\n\`\`\`mermaid\n${FLOW}\`\`\`\n`);
  const run = pele(['--check', md]);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stderr, /ok: 1 diagrama/);
});

test('uso errado sai com código 2', () => {
  assert.equal(pele(['-o', join(dir, 'x.jpg')], FLOW).status, 2);
  assert.equal(pele(['--nao-existe'], FLOW).status, 2);
});
