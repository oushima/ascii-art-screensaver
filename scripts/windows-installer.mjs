// Build an installer from a packaged Windows app without running the Windows binary.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkCredit } from './check-credit.mjs';

export function uninstallList(folder) {
  const commands = [];
  function visit(relative) {
    for (const entry of readdirSync(join(folder, relative), { withFileTypes: true })) {
      if (/[$"\\:*?<>|\r\n]/.test(entry.name) || entry.isSymbolicLink()) throw new Error('Unsupported installer entry');
      const path = join(relative, entry.name);
      const target = '"$INSTDIR\\' + path.split(sep).join('\\') + '"';
      if (entry.isDirectory()) {
        visit(path);
        commands.push('RMDir ' + target);
      } else if (entry.isFile() && path !== 'screensaver.exe') {
        commands.push('Delete ' + target);
      }
    }
  }
  visit('');
  return commands.join('\r\n') + '\r\n';
}

function make() {
  checkCredit();
  const { version, productName } = JSON.parse(readFileSync('package.json', 'utf8'));
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Expected a numeric release version');
  const app = resolve('out', productName + '-win32-x64');
  for (const name of ['CREDIT.txt', 'LICENSE']) {
    if (!readFileSync(join(app, 'resources', name)).equals(readFileSync(name))) throw new Error('Check installed ' + name);
  }
  if (!existsSync(join(app, 'screensaver.exe'))) throw new Error('Package the Windows x64 app first');
  const target = resolve('out', 'make', 'nsis', 'x64');
  const manifest = resolve('out', 'uninstall.nsh');
  const output = join(target, productName + '-' + version + ' Setup.exe');
  const fileList = uninstallList(app);
  mkdirSync(target, { recursive: true });
  writeFileSync(manifest, fileList);
  const win = process.platform === 'win32';
  const nsis = join(process.env['ProgramFiles(x86)'] || '', 'NSIS', 'makensis.exe');
  const options = ['V3', 'DVERSION=' + version, 'DAPP=' + app, 'DOUTPUT=' + output,
    'DICON=' + resolve('assets/icons/icon.ico'), 'DFILELIST=' + manifest];
  execFileSync(win && existsSync(nsis) ? nsis : 'makensis',
    [...options.map(option => (win ? '/' : '-') + option), resolve('scripts/windows-installer.nsi')],
    { stdio: 'inherit', windowsHide: true });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) make();
