import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../..');
const SOURCE_DIRS = ['app', 'components', 'constants', 'hooks', 'lib', 'types'];

interface Import {
  from: string;
  isLazy: boolean;
}

function listSources(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : listSources(file);
    return /\.tsx?$/.test(entry.name) ? [file] : [];
  });
}

function parse(file: string): ts.SourceFile {
  const text = readFileSync(path.join(ROOT, file), 'utf8');
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

function isErased(node: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
  if (ts.isExportDeclaration(node)) return node.isTypeOnly;
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  const named = clause.namedBindings;
  if (clause.name || !named || !ts.isNamedImports(named)) return false;
  return named.elements.length > 0 && named.elements.every((element) => element.isTypeOnly);
}

function runtimeImports(source: ts.SourceFile): Import[] {
  const found: Import[] = [];
  const visit = (node: ts.Node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      !isErased(node)
    ) {
      found.push({ from: node.moduleSpecifier.text, isLazy: false });
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [target] = node.arguments;
      if (target && ts.isStringLiteral(target)) found.push({ from: target.text, isLazy: true });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function resolveLocal(importer: string, from: string): string | null {
  const base = from.startsWith('@/')
    ? from.slice(2)
    : from.startsWith('.')
      ? path.posix.join(path.posix.dirname(importer), from)
      : null;
  if (base === null) return null;
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`];
  return (
    candidates.find((file) => {
      const full = path.join(ROOT, file);
      return existsSync(full) && statSync(full).isFile();
    }) ?? null
  );
}

const files = SOURCE_DIRS.flatMap(listSources);
const sources = new Map(files.map((file) => [file, parse(file)]));
const imports = new Map([...sources].map(([file, source]) => [file, runtimeImports(source)]));

function importersOf(matches: (from: string, importer: string) => boolean): string[] {
  return files.filter((file) => imports.get(file)?.some(({ from }) => matches(from, file)));
}

function pathToServerOnly(file: string, seen: Set<string>): string[] | null {
  if (seen.has(file)) return null;
  seen.add(file);
  for (const { from } of imports.get(file) ?? []) {
    if (from === 'server-only') return [file, from];
    const next = resolveLocal(file, from);
    const rest = next && pathToServerOnly(next, seen);
    if (rest) return [file, ...rest];
  }
  return null;
}

function isClientFile(file: string): boolean {
  const [first] = sources.get(file)?.statements ?? [];
  return (
    !!first &&
    ts.isExpressionStatement(first) &&
    ts.isStringLiteral(first.expression) &&
    first.expression.text === 'use client'
  );
}

describe('module boundaries', () => {
  it('finds the source files', () => {
    expect(files.length).toBeGreaterThan(150);
    expect(files.filter(isClientFile).length).toBeGreaterThan(20);
  });

  it('keeps server-only code out of the client bundle, template builders included', () => {
    const clientSide = files.filter(
      (file) => isClientFile(file) || file.startsWith('lib/sequencer/templates/'),
    );
    const leaks = clientSide.flatMap((file) => {
      const trail = pathToServerOnly(file, new Set());
      return trail ? [trail.join(' -> ')] : [];
    });
    expect(leaks).toEqual([]);
  });

  it('keeps React Flow inside components/sequenceBuilder/canvas', () => {
    const outside = importersOf((from) => from.startsWith('@xyflow/')).filter(
      (file) => !file.startsWith('components/sequenceBuilder/canvas/'),
    );
    expect(outside).toEqual([]);
  });

  it('loads the canvas lazily, so React Flow stays out of the dashboard chunk', () => {
    const eager = files
      .filter((file) => !file.startsWith('components/sequenceBuilder/canvas/'))
      .filter((file) =>
        imports
          .get(file)
          ?.some(
            ({ from, isLazy }) =>
              !isLazy &&
              resolveLocal(file, from) === 'components/sequenceBuilder/canvas/SequenceCanvas.tsx',
          ),
      );
    expect(eager).toEqual([]);
  });

  it('keeps lib/sequenceBuilder free of React', () => {
    const withReact = importersOf((from) => /^react(-dom)?(\/|$)/.test(from)).filter((file) =>
      file.startsWith('lib/sequenceBuilder/'),
    );
    expect(withReact).toEqual([]);
  });

  it('reaches the database only through the repositories in lib/data', () => {
    const direct = importersOf((from, importer) =>
      Boolean(resolveLocal(importer, from)?.startsWith('lib/db/')),
    ).filter((file) => !file.startsWith('lib/data/') && !file.startsWith('lib/db/'));
    expect(direct).toEqual([]);
  });
});
