// Electron Forge packaging. `npm run make` builds installers for the platform it runs on.
require('./scripts/installer-apis.cjs');
const keep = ['/package.json', '/dist', '/assets', '/LICENSE', '/CREDIT.txt'];
const executableName = 'screensaver';
// KEEP: Linux makers default to the npm package name. The binary on disk
// is screensaver. test/distribution.test.mjs checks both installer targets.
const linux = { bin: executableName, categories: ['Utility'], icon: 'assets/icons/icon.png' };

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
    executableName,
    appBundleId: 'dev.oushima.screensaver',
    asar: true,
    extraResource: ['LICENSE', 'CREDIT.txt'],
    icon: 'assets/icons/icon',
    appCategoryType: 'public.app-category.utilities',
    // Ship only the built app, never sources, tests or node_modules (everything is bundled by esbuild).
    ignore: (file) => file.endsWith('.map') || (file !== '' && !keep.some((k) => file === k || file.startsWith(`${k}/`))),
    extendInfo: { LSUIElement: true }, // menu bar app: no Dock icon until Settings is open
    // KEEP: the packaged arm64 app retained a linker-only signature and failed
    // strict verification. Seal nested code before making the disk image.
    // Public builders have no private identity. The release job runs codesign --verify.
    osxSign: {
      identity: '-', identityValidation: false, preAutoEntitlements: false,
      preEmbedProvisioningProfile: false, continueOnError: false,
      // Ad hoc signatures have no team ID. The default hardened library check
      // refused the embedded framework even after codesign --verify passed.
      optionsForFile: () => ({
        hardenedRuntime: false, timestamp: 'none',
        entitlements: require('node:path').join(__dirname, 'scripts', 'macos.plist'),
      }),
    },
  },
  makers: [
    { name: '@electron-forge/maker-zip', platforms: ['darwin', 'linux', 'win32'] },
    { name: '@electron-forge/maker-dmg', config: { format: 'ULFO' }, platforms: ['darwin'] },
    { name: '@electron-forge/maker-squirrel', config: { name: 'Screensaver', setupIcon: 'assets/icons/icon.ico' }, platforms: ['win32'] },
    // KEEP: both Fedora installs failed to load libasound.so.2 without ALSA.
    // Require it even when suggested packages are skipped (tools/release.test.mjs).
    { name: '@electron-forge/maker-deb', config: { options: {
      ...linux, depends: ['libasound2t64 | libasound2'], maintainer: 'oushima <27223330+oushima@users.noreply.github.com>',
    } }, platforms: ['linux'] },
    { name: '@electron-forge/maker-rpm', config: { options: {
      ...linux, requires: ['alsa-lib'], license: 'LicenseRef-ASCII-Art-Screensaver-1.0',
    } }, platforms: ['linux'] },
  ],
};
