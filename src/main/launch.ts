import { win32 } from 'node:path';

// KEEP: only a development launch includes the app path after Electron.
// Dropping argv[1] in an installed app loses /s and --background (launch.test.ts).
export function appArguments(argv: string[], packaged: boolean) {
  return argv.slice(packaged ? 1 : 2);
}

export function squirrelAction(event: string | undefined, exe: string) {
  if (event === '--squirrel-obsolete') return 'quit';
  if (event !== '--squirrel-install' && event !== '--squirrel-updated' && event !== '--squirrel-uninstall') return;
  const command = event === '--squirrel-uninstall' ? '--removeShortcut' : '--createShortcut';
  return { updater: win32.resolve(win32.dirname(exe), '..', 'Update.exe'), args: [command, win32.basename(exe)] };
}
