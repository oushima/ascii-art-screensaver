// appdmg passes a background file path and a Node callback. The current
// image-size API separates file access from its synchronous buffer parser.
const { callbackify } = require('node:util');
const { imageSizeFromFile } = require('image-size/fromFile');

module.exports = callbackify(imageSizeFromFile);
