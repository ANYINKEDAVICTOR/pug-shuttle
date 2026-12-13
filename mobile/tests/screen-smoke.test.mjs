import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';

const screens = [
  { name: 'Home', path: '../app/(tabs)/index.tsx', marker: "title={adminMode ? 'Transport desk'" },
  { name: 'Map', path: '../app/(tabs)/map.tsx', marker: 'title="Campus map"' },
  { name: 'Stops', path: '../app/(tabs)/stops.tsx', marker: 'title="Campus stops"' },
  { name: 'History', path: '../app/(tabs)/history.tsx', marker: 'title="Trip history"' },
  { name: 'Profile', path: '../app/(tabs)/profile.tsx', marker: 'title="Profile"' },
  { name: 'Login', path: '../app/login.tsx', marker: 'Welcome aboard' },
  { name: 'Notifications', path: '../app/notifications.tsx', marker: 'title="Notifications"' },
  { name: 'Shared ride', path: '../app/share/[token].tsx', marker: 'title="Shared shuttle ride"' },
  { name: 'Not found', path: '../app/+not-found.tsx', marker: "title: 'Oops!'" },
];

for (const screen of screens) {
  test(`${screen.name} screen route smoke`, () => {
    const path = fileURLToPath(new URL(screen.path, import.meta.url));
    const source = readFileSync(path, 'utf8');
    const parsed = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const hasDefaultFunction = parsed.statements.some((statement) =>
      ts.isFunctionDeclaration(statement)
      && ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword),
    );

    assert.equal(parsed.parseDiagnostics.length, 0, `${screen.name} route must parse as TSX`);
    assert.ok(hasDefaultFunction, `${screen.name} route must export its screen component`);
    assert.ok(source.includes(screen.marker), `${screen.name} route must retain its primary UI marker`);
  });
}
