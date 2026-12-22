// SPDX-License-Identifier: BSD-3-Clause
import {writeFile} from 'node:fs/promises';
import {types,typeName,aiName,aiGuide} from '../docs/synth-cps1/reference.js';
const root=new URL('../docs/synth-cps1/',import.meta.url);
await writeFile(new URL(typeName,root),types);
await writeFile(new URL(aiName,root),aiGuide());
