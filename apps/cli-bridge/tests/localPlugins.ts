import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The two plugins are separate repositories that sit next to brand-studio-app on the owner's PC. GitHub checks out
// only this repository, so tests that need the real plugin files are skipped there and always run on the PC.
const WORKSPACE = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
export const HAS_NERDIT_PLUGIN = existsSync(resolve(WORKSPACE, 'nerdit-plugin-json-generator'));
export const HAS_BRAND_PLUGIN = existsSync(resolve(WORKSPACE, 'brand-studio-plugin'));
