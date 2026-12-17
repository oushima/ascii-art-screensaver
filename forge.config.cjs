// Electron Forge packaging. `npm run make` builds installers for the platform it runs on.
require('./scripts/installer-apis.cjs');
const keep = ['/package.json', '/dist', '/assets', '/LICENSE', '/CREDIT.txt'];

// KEEP: direct Forge calls can skip the npm build, including when reusing
// a package. Check both stages. See tools/publication.test.mjs.
async function checkAttribution() {
  const { checkCredit } = await import('./scripts/check-credit.mjs');
  checkCredit();
}

module.exports = {
  hooks: { prePackage: checkAttribution, preMake: checkAttribution },
  packagerConfig: {
    name: 'Screensaver',
    executableName: 'screensaver',
    appBundleId: 'dev.oushima.screensaver',
    asar: true,
    extraResource: ['LICENSE', 'CREDIT.txt'],
    icon: 'assets/icons/icon',
    appCategoryType: 'public.app-category.utilities',
    // Ship only the built app, never sources, tests or node_modules (everything is bundled by esbuild).
    ignore: (file) => file !== '' && !keep.some((k) => file === k || file.startsWith(`${k}/`)),
    extendInfo: { LSUIElement: true }, // menu bar app: no Dock icon until Settings is open
    osxSign: undefined,
  },
  makers: [
    { name: '@electron-forge/maker-zip', platforms: ['darwin', 'linux', 'win32'] },
    { name: '@electron-forge/maker-dmg', config: { format: 'ULFO' }, platforms: ['darwin'] },
    { name: '@electron-forge/maker-squirrel', config: { name: 'Screensaver', setupIcon: 'assets/icons/icon.ico' }, platforms: ['win32'] },
    { name: '@electron-forge/maker-deb', config: { options: { categories: ['Utility'], icon: 'assets/icons/icon.png' } }, platforms: ['linux'] },
    { name: '@electron-forge/maker-rpm', config: {}, platforms: ['linux'] },
  ],
};
