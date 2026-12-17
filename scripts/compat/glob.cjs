// The Linux installers promisify the former callable glob API.
const { callbackify } = require('node:util');
const { glob } = require('glob');

module.exports = callbackify(glob);
