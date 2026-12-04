import { readFileSync, writeFileSync } from 'node:fs';
import { safetyAssertions } from '../server/scripts/lib/author-safety-assertions.js';

const candidate = 'server/candidates/json-repair-truncated-trailing-comma.candidate.ts';
const modelPart = readFileSync(candidate, 'utf8');
const targetFile = 'src/utils/json-repair.ts';
const merged = `${modelPart.trim()}\n${safetyAssertions(targetFile)}\n`;
writeFileSync(candidate, merged, 'utf8');
console.log('merged; lines=' + merged.split('\n').length);