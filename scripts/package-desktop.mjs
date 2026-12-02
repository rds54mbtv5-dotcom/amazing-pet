import { createRequire } from 'node:module';
import { packager } from '@electron/packager';

const require = createRequire(import.meta.url);
const checksums = require('electron/checksums.json');
const platform = process.argv[2];
const arch = { win32: 'x64', darwin: 'arm64' }[platform];
if (!arch) throw new Error('Expected win32 or darwin');

const osxSign = {
  identity: '-',
  identityValidation: false,
  preAutoEntitlements: false,
  continueOnError: false,
  // Ad-hoc signatures have no Developer Team ID. Electron's app
  // processes need to load the bundled framework after download.
  optionsForFile: filePath => ({
    timestamp: 'none',
    entitlements: filePath.endsWith('.app') ? [
      'com.apple.security.cs.allow-jit',
      'com.apple.security.cs.disable-library-validation'
    ] : []
  })
};

await packager({
  dir: '.',
  name: 'amazing-pet',
  out: 'dist',
  overwrite: true,
  asar: true,
  ignore: [/^\/dist/, /^\/\.github/, /^\/tests/],
  platform,
  arch,
  // Verify Electron against the manifest shipped with the locked npm package.
  download: { checksums },
  osxSign: platform === 'darwin' ? osxSign : undefined
});
