import test from 'node:test';
import assert from 'node:assert/strict';
import { appArguments, squirrelAction } from '../src/main/launch.js';

test('the first installed app argument reaches the app on every platform', () => {
  for (const flag of ['--background', '--dev-window=320x180', '/c', '/s', '/p', '--squirrel-install']) {
    assert.deepEqual(appArguments(['screensaver', flag], true), [flag]);
    assert.deepEqual(appArguments(['electron', '.', flag], false), [flag]);
  }
});

test('Squirrel creates and removes shortcuts only for installer events', () => {
  const exe = 'C:\\Programs\\Screensaver\\app-1.0.0\\screensaver.exe';
  const updater = 'C:\\Programs\\Screensaver\\Update.exe';
  for (const flag of ['--squirrel-install', '--squirrel-updated']) {
    assert.deepEqual(squirrelAction(flag, exe), { updater, args: ['--createShortcut', 'screensaver.exe'] });
  }
  assert.deepEqual(squirrelAction('--squirrel-uninstall', exe), { updater, args: ['--removeShortcut', 'screensaver.exe'] });
  assert.equal(squirrelAction('--squirrel-obsolete', exe), 'quit');
  for (const flag of [undefined, '/s', '--squirrel-firstrun', '--squirrel-other']) {
    assert.equal(squirrelAction(flag, exe), undefined);
  }
});
