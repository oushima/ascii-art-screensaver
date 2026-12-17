// Only Electron Forge loads this file. These makers still call callback APIs.
// Match their exact import sites so normal imports retain the modern interfaces.
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

const adapters = [
  ['glob', '/node_modules/electron-installer-common/src/installer.js', 'glob'],
  ['glob', '/node_modules/electron-installer-common/src/readmetadata.js', 'glob'],
  ['image-size', '/node_modules/appdmg/lib/appdmg.js', 'dimensions'],
  ['rimraf', '/node_modules/temp/lib/temp.js', 'cleanup'],
].map(([name, parent, file]) => ({
  name, parent, url: pathToFileURL(path.join(__dirname, 'compat', file + '.cjs')).href,
}));

registerHooks({
  resolve(name, context, next) {
    for (const match of adapters) {
      if (name === match.name && context.parentURL?.endsWith(match.parent)) {
        return { url: match.url, shortCircuit: true };
      }
    }
    return next(name, context);
  },
});
