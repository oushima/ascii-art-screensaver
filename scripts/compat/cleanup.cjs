// temp@0.9 passes a callback and the old retry option name to rimraf.
const { callbackify } = require('node:util');
const { rimraf, rimrafSync } = require('rimraf');

const options = legacy => ({ maxRetries: legacy.maxBusyTries, glob: false });
const remove = callbackify((file, legacy) => rimraf(file, options(legacy)));
remove.sync = (file, legacy) => rimrafSync(file, options(legacy));
module.exports = remove;
