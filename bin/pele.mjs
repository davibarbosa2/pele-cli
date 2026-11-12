#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import { parseArgs } from 'node:util';
import { PeleError, render } from 'pele';

const USAGE = `Uso: pele [entrada] [opções]

Renderiza um diagrama Mermaid em SVG ou PNG. Sem entrada (ou com "-"), lê do stdin.

  -o, --output <arquivo>   .svg ou .png. Sem -o, escreve o SVG no stdout.
  -t, --theme <tema>       light (padrão), dark ou um .css com variáveis --pele-*.
  -w, --width <px>         Largura disponível. A lib adapta o layout a ela.
      --font <família>     Fonte dos rótulos (padrão: sans-serif).
      --scale <n>          Escala do PNG (padrão: 2).
  -c, --check              Só valida. Aceita .mmd ou .md (checa cada bloco \`\`\`mermaid).
  -h, --help

Exemplos:
  pele fluxo.mmd -o fluxo.svg
  echo 'flowchart LR
    A --> B' | pele -o fluxo.png --theme dark
  pele --check pr-body.md`;

const THEMES = {
  light: {},
  dark: {
    '--pele-bg': '#0d1117',
    '--pele-fg': '#e6edf3',
    '--pele-muted': '#8d96a0',
    '--pele-line': '#c9d1d9',
    '--pele-surface': '#161b22',
    '--pele-surface-alt': '#21262d',
    '--pele-border': '#3d444d',
    '--pele-accent': '#4493f8',
    '--pele-critical': '#f85149',
  },
};

class UsageError extends Error {}

function loadTheme(name) {
  if (THEMES[name]) return THEMES[name];
  if (!name.endsWith('.css')) throw new UsageError(`tema desconhecido: ${name}`);
  const css = readFileSync(name, 'utf8');
  return Object.fromEntries([...css.matchAll(/(--pele-[\w-]+)\s*:\s*([^;}]+)/g)].map(([, k, v]) => [k, v.trim()]));
}

const VAR = /var\((--[\w-]+)(?:,([^()]*(?:\([^()]*\)[^()]*)*))?\)/g;

function applyTheme(svg, theme) {
  const themed = svg.replace(VAR, (match, name) => (name in theme ? `var(${name},${theme[name]})` : match));
  return themed.replace(/^(<svg[^>]*style=")/, '$1background-color:var(--_bg);');
}

// resvg ignores CSS custom properties, so a PNG needs every var() replaced by its value.
function resolveVars(svg) {
  for (let pass = 0; pass < 5 && svg.includes('var('); pass++) {
    const declared = Object.fromEntries([...svg.matchAll(/(--[\w-]+):([^;"]+)/g)].map(([, k, v]) => [k, v]));
    svg = svg.replace(VAR, (match, name, fallback) => declared[name] ?? fallback ?? match);
  }
  return svg;
}

async function toPng(svg, scale) {
  const { Resvg } = await import('@resvg/resvg-js');
  const flat = resolveVars(svg);
  const background = flat.match(/--_bg:([^;"]+)/)?.[1];
  const resvg = new Resvg(flat, {
    background,
    fitTo: { mode: 'zoom', value: scale },
    // Without defaultFontFamily, resvg maps sans-serif to the first font it finds (a serif one on Linux).
    font: { loadSystemFonts: true, defaultFontFamily: 'Liberation Sans', monospaceFamily: 'DejaVu Sans Mono' },
  });
  return resvg.render().asPng();
}

function mermaidBlocks(markdown) {
  const blocks = [];
  const lines = markdown.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const open = lines[i].match(/^(\s*)(`{3,}|~{3,})\s*mermaid\s*$/);
    if (!open) continue;
    const start = i + 1;
    while (++i < lines.length && !lines[i].trim().startsWith(open[2]));
    blocks.push({ source: lines.slice(start, i).join('\n'), offset: start });
  }
  return blocks;
}

function formatError(error, file, offset) {
  const where = error.line ? `${file}:${error.line + offset}:${error.column}` : file;
  const snippet = error.snippet && !error.message.includes(error.snippet) ? `\n${error.snippet}` : '';
  return `${where}: ${error.message}${snippet}`;
}

function check(text, file, options) {
  const blocks = file.endsWith('.md') ? mermaidBlocks(text) : [{ source: text, offset: 0 }];
  const errors = [];
  for (const { source, offset } of blocks) {
    try {
      render(source, options);
    } catch (error) {
      if (!(error instanceof PeleError)) throw error;
      errors.push(formatError(error, file, offset));
    }
  }
  if (errors.length) {
    console.error(errors.join('\n\n'));
    return 1;
  }
  console.error(`ok: ${blocks.length} diagrama(s) válido(s) em ${file}`);
  return 0;
}

function parseCli(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      output: { type: 'string', short: 'o' },
      theme: { type: 'string', short: 't', default: 'light' },
      width: { type: 'string', short: 'w' },
      font: { type: 'string' },
      scale: { type: 'string', default: '2' },
      check: { type: 'boolean', short: 'c' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (positionals.length > 1) throw new UsageError('passe só um arquivo de entrada');
  const number = (flag, value) => {
    const n = Number(value);
    if (!(n > 0)) throw new UsageError(`--${flag} precisa ser um número positivo`);
    return n;
  };
  const input = positionals[0] ?? '-';
  const format = values.output ? extname(values.output).slice(1) : 'svg';
  if (!['svg', 'png'].includes(format)) throw new UsageError('a saída precisa terminar em .svg ou .png');
  if (input.endsWith('.md') && !values.check) throw new UsageError('.md só com --check; para renderizar, passe um .mmd');
  return {
    help: values.help,
    check: values.check,
    input,
    output: values.output,
    format,
    theme: loadTheme(values.theme),
    scale: number('scale', values.scale),
    renderOptions: {
      ...(values.width && { maxWidth: number('width', values.width) }),
      ...(values.font && { fontFamily: values.font }),
    },
  };
}

async function main(argv) {
  let cli;
  try {
    cli = parseCli(argv);
  } catch (error) {
    if (!(error instanceof UsageError || error.code?.startsWith('ERR_PARSE_ARGS'))) throw error;
    console.error(`pele: ${error.message}\n\n${USAGE}`);
    return 2;
  }
  if (cli.help) {
    console.log(USAGE);
    return 0;
  }

  const text = readFileSync(cli.input === '-' ? 0 : cli.input, 'utf8');
  const file = cli.input === '-' ? '<stdin>' : cli.input;
  if (cli.check) return check(text, file, cli.renderOptions);

  let svg;
  try {
    svg = applyTheme(render(text, cli.renderOptions).svg, cli.theme);
  } catch (error) {
    if (!(error instanceof PeleError)) throw error;
    console.error(formatError(error, file, 0));
    return 1;
  }
  const out = cli.format === 'png' ? await toPng(svg, cli.scale) : svg;
  if (cli.output) writeFileSync(cli.output, out);
  else process.stdout.write(out);
  return 0;
}

process.exitCode = await main(process.argv.slice(2));
