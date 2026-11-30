// The shared game core is a UMD/CommonJS file; load it once for the ESM server.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../public/core.js');

export default Core;
export const { NAME_MAX } = Core;
