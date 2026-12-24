import {createYm2608TimedRevisionReadContext} from './mixer_calibration_ym2608_timed_revision.mjs';
import {createSidTimedRevisionReadContext} from './mixer_calibration_sid_timed_revision.mjs';
import {createNpmReleaseMetadataReadContext} from './mixer_calibration_npm_release_metadata.mjs';
import {createGameboyPublicTimedRevisionReadContext} from './mixer_calibration_gameboy_public_timed_revision.mjs';
import {createSegaTimedRevisionReadContext} from './mixer_calibration_sega_timed_revision.mjs';
import {createGameboyTimedRevisionReadContext} from './mixer_calibration_gameboy_timed_revision.mjs';
import {restoreMixerCalibrationYm2413StateRevision} from './mixer_calibration_ym2413_state_revision.mjs';
/** Freshness for calibration evidence, with narrowly scoped reviewed revisions.
 * Measurement reports retain every original raw source hash. A separately pinned
 * receipt allows only the version values at six exact UI resource imports to
 * change. Named, complete reviewed UI/Git/Shell revisions are also pinned below.
 * A separately pinned SID-only routing revision restores exact pre-SID bytes
 * before these older layers. None authorizes a future DSP or source edit.
 */
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {restoreMixerCalibrationSidRevision} from './mixer_calibration_sid_revision.mjs';
import {restoreMixerCalibrationRf5c164NoteRevision} from './mixer_calibration_rf5c164_note_revision.mjs';
import {restoreMixerCalibrationSynthControlsRevision} from './mixer_calibration_synth_controls_revision.mjs';
import {restoreMixerCalibrationPs1ImportRevision} from './mixer_calibration_ps1_import_revision.mjs';
import {restoreMixerCalibrationVabApiRevision} from './mixer_calibration_vab_api_revision.mjs';
import {restoreMixerCalibrationHuc6280UiRevision} from './mixer_calibration_huc6280_ui_revision.mjs';
import {restoreMixerCalibrationSynthSourceNavigationRevision} from './mixer_calibration_synth_source_navigation_revision.mjs';
import {restoreMixerCalibrationFm2608NavigationRevision} from './mixer_calibration_fm2608_navigation_revision.mjs';
import {restoreMixerCalibrationYm2608OutputGainRevision} from './mixer_calibration_ym2608_output_gain_revision.mjs';
import {restoreMixerCalibrationMonacoModelRevision} from './mixer_calibration_monaco_model_revision.mjs';
import {restoreMixerCalibrationNesNavigationRevision} from './mixer_calibration_nes_navigation_revision.mjs';
import {restoreMixerCalibrationScspNavigationRevision} from './mixer_calibration_scsp_navigation_revision.mjs';
import {restoreMixerCalibrationAswanNavigationRevision} from './mixer_calibration_aswan_navigation_revision.mjs';
import {restoreMixerCalibrationScspDraftRevision} from './mixer_calibration_scsp_draft_revision.mjs';
import {restoreMixerCalibrationScspEmptyDraftRevision} from './mixer_calibration_scsp_empty_draft_revision.mjs';
import {restoreMixerCalibrationScspLoopLinkRevision} from './mixer_calibration_scsp_loop_link_revision.mjs';
import {restoreMixerCalibrationWonderSwanHostBudgetRevision} from './mixer_calibration_wonderswan_host_budget_revision.mjs';
import {restoreMixerCalibrationAySingleOutputUiCacheRevision} from './mixer_calibration_ay_single_output_ui_cache_revision.mjs';
import {restoreMixerCalibrationAyTimedRevision} from './mixer_calibration_ay_timed_revision.mjs';
import {restoreMixerCalibrationYm2612TimedRevision} from './mixer_calibration_ym2612_timed_revision.mjs';
import {isMixerCalibrationVirtualFilesWorkspaceRevision} from './mixer_calibration_virtual_files_workspace_revision.mjs';
export {restoreMixerCalibrationSynthControlsRevision} from './mixer_calibration_synth_controls_revision.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const digest=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const fail=message=>{throw new Error('Invalid Mixer calibration source receipt: '+message);};
const specs=Object.freeze({
  'playground/playground.js':{
    name:'playground-editor-ui-imports-v2',targets:[
      {module:'playground_mixer_defaults.js',pattern:/^import \{createPlaygroundSoundChipMixer,playgroundLegacyMixerTrims\} from '\.\/playground_mixer_defaults\.js\?v=([A-Za-z0-9._+-]+)';$/gm},
      {module:'playground_workbench.js',pattern:/^import \{installPlaygroundWorkbench\} from '\.\/playground_workbench\.js\?v=([A-Za-z0-9._+-]+)';$/gm},
      {module:'playground_chip_tabs.js',pattern:/^import \{createPlaygroundChipTabs,createPlaygroundAdditionalChipTabAvailability\} from '\.\/playground_chip_tabs\.js\?v=([A-Za-z0-9._+-]+)';$/gm},
      {module:'playground_ui.js',pattern:/^import \{ createPlaygroundUi, applyPlaygroundLayout \} from "\.\/playground_ui\.js\?v=([A-Za-z0-9._+-]+)";$/gm},
    ],
  },
  'playground/index.html':{
    name:'playground-editor-page-imports-v2',targets:[
      {module:'playground.js',pattern:/^      import\('\.\/playground\.js\?v=([A-Za-z0-9._+-]+)'\)\.catch\(error => window\.__playgroundStartup\.fail\(error\)\);$/gm},
      {module:'playground_chip_tabs.css',pattern:/^    <link rel="stylesheet" href="\.\/playground_chip_tabs\.css\?v=([A-Za-z0-9._+-]+)">$/gm},
    ],
  },
});
export const MIXER_CALIBRATION_UI_CACHE_PATHS=Object.freeze(Object.keys(specs));
export const MIXER_CALIBRATION_PS1_ADSR_UI_PATHS=Object.freeze([
  'playground/playground_chip_tabs.css','playground/playground_chip_tabs.js','playground/playground_ps1_voice_panel.js',
]);
export const MIXER_CALIBRATION_PS1_ADSR_UI_RELATED_PATHS=Object.freeze(['playground/playground_ps1_envelope.js']);
export const MIXER_CALIBRATION_PS1_ADSR_UI_RECEIPT_PATH='docs/issues/ps1_adsr_graph_ui_receipt_01.json';
export const MIXER_CALIBRATION_PS1_ADSR_UI_RECEIPT_OBJECT_SHA256='f46510bcf8593eeb1f39604c8ce6dec95c7dbdddbf58387fde9cdb084fd01da0';
export const MIXER_CALIBRATION_PS1_STARTER_PATH='js/ps1synth.js';
export const MIXER_CALIBRATION_PS1_STARTER_RECEIPT_PATH='docs/issues/ps1_init_sample_receipt_01.json';
export const MIXER_CALIBRATION_PS1_STARTER_RECEIPT_OBJECT_SHA256="520bc2d22dba8f40083bab1bdf1f968c56549c9da4d7179c5bb6e77dae27de41";
const ps1AdsrReports=['docs/issues/ps1_chip_levels_01.json','docs/issues/wonderswan_chip_levels_01.json','docs/issues/pokey_chip_levels_01.json'];
const samePaths=(records,paths)=>records&&typeof records==='object'&&!Array.isArray(records)&&Object.keys(records).length===paths.length&&paths.every(path=>Object.hasOwn(records,path));
const sourceRecord=record=>record&&Number.isSafeInteger(record.bytes)&&record.bytes>0&&digest(record.sha256);

// The completion catalog reads only FM_PRESETS. The former public re-export
// pulled every chip into a SID-only Code editor's static dependency graph.
// Permit this one import-only revision by exact ENTIRE before/after bodies;
// the predecessor is independently pinned by the existing RF note receipt.
export function restoreMixerCalibrationCompletionPresetImportRevision(path,bytes) {
  if(path!=='playground/playground_monaco_completion.js'||Buffer.byteLength(bytes)!==45033||
    sha(bytes)!=='ca6c6bf3acb8d1a5fc4246fc0e598b5603d221610353f8c063e0ed43249f5f49')return bytes;
  const source=Buffer.from(bytes),after=Buffer.from('} from "../js/megasynth-fm-presets.js";');
  const before=Buffer.from('} from "../js/megasynth.js?v=rf5c164-notes-1";'),offset=23;
  if(!source.subarray(offset,offset+after.length).equals(after))fail('completion preset import does not match its exact revision');
  const original=Buffer.concat([source.subarray(0,offset),before,source.subarray(offset+after.length)]);
  if(original.length!==45040||sha(original)!=='4af2caa8e4420caa111c3a22d73011875c213d4a7258ae7f0ae952abc556fa2d')fail('completion preset import reconstruction failed');
  return original;
}

// These shared worklets gained only a named ESM class export so a separate
// Synth entry can decorate them. The ordinary Playground renderer is unchanged.
// Reconstruct the ENTIRE pinned measured source; no arbitrary JS normalization
// or future DSP, import, whitespace, or other export edit is permitted.
const ym2612ExportBefore=Object.freeze({
  'js/ym2612-worklet.js':{bytes:25394,sha256:'697fc19d6885b746cbfc122a60d841befc8999bfaf10b858c724355a8617126c'},
  'js/ym2612-worklet-nuked.js':{bytes:24595,sha256:'7b9a91544c84fea385f9830371f7d49541be9e70649b656932ad99258e8793c7'},
});
export function restoreMixerCalibrationYm2612ExportRevision(path,bytes) {
  const record=Object.hasOwn(ym2612ExportBefore,path)?ym2612ExportBefore[path]:null;
  if(!record||Buffer.byteLength(bytes)!==record.bytes+7)return bytes;
  const current=Buffer.from(bytes),text=current.toString('utf8');
  if(!Buffer.from(text).equals(current))return bytes;
  const matches=[...text.matchAll(/^export class YM2612Processor extends AudioWorkletProcessor \{$/gm)];
  if(matches.length!==1)return bytes;
  const offset=matches[0].index,original=Buffer.from(text.slice(0,offset)+text.slice(offset+7));
  return original.length===record.bytes&&sha(original)===record.sha256?original:bytes;
}

// One complete, reviewed read-only definition-viewer revision from Code-tab
// commit 86904ede. Its predecessor is the exact SID receipt's after source.
// Restore that body first, then let the independently pinned SID layer restore
// the historical measurement. This grants no permission for future UI edits.
export function restoreMixerCalibrationSynthDefinitionViewerRevision(path,bytes) {
  if(path!=='playground/playground_monaco_definitions.js'||Buffer.byteLength(bytes)!==18681||
    sha(bytes)!=='6ac975e07d8b5bbaebdf300444bfd56b68144d381f04d33733f7c9deffad30eb')return bytes;
  const hunks=[
    {afterOffset:151,afterBytes:82,beforeText:"export function definitionSource(text, position, chip = 'ym2612') {\n"},
    {afterOffset:748,afterBytes:888,beforeText:''},
    {afterOffset:4058,afterBytes:93,beforeText:"  if (/^PlaygroundSegaPsg$/.test(owner)) return {file:'segapsgsynth.js', symbol};\n"},
    {afterOffset:5214,afterBytes:312,beforeText:'  const match = pattern.exec(text);\n'},
    {afterOffset:15164,afterBytes:577,beforeText:"      viewer=monaco.editor.create(host,{model,readOnly:true,domReadOnly:true,theme:'vs-dark',automaticLayout:true,minimap:{enabled:false},fontSize:13,scrollBeyondLastLine:false,renderValidationDecorations:'off',contextmenu:false});\n"},
    {afterOffset:16373,afterBytes:136,beforeText:"    if(model.uri.path.endsWith('.d.ts'))target=definitionSource(model.getValue(),position,ownerChip);\n"},
  ];
  const source=Buffer.from(bytes),parts=[];let cursor=0;
  for(const hunk of hunks){parts.push(source.subarray(cursor,hunk.afterOffset),Buffer.from(hunk.beforeText));cursor=hunk.afterOffset+hunk.afterBytes;}
  parts.push(source.subarray(cursor));const original=Buffer.concat(parts);
  if(original.length!==17113||sha(original)!=='c5337196c8820544aab589cd565022e2eb67d1deb6adb57a220b08c5772ac3c7')fail('Synth definition viewer reconstruction failed');
  return original;
}

// The two other exact UI/import-only changes from the same Code-tab commit.
// Both predecessors match the historical reports directly, without SID edits.
const synthCodeUiRevisions=Object.freeze({
  'playground/playground_monaco.js':{
    before:{bytes:22671,sha256:'28fac8ec84d312fcb97fe72315d6ee8c78ab577f43c6cfbdc19f0b1e5b4e525d'},
    after:{bytes:23164,sha256:'337a282d1f2b56bba770ad53d5d60ad937f9802af38419876ae4be387bafd4af'},
    hunks:[
      {afterOffset:0,afterBytes:96,beforeText:"import {createDefinitionViewer} from './playground_monaco_definitions.js?v=ps1-adpcm-encoder-1';\n"},
      {afterOffset:274,afterBytes:208,beforeText:''},
      {afterOffset:10225,afterBytes:55,beforeText:'async function registerMonacoPlaygroundGlobals(\n'},
      {afterOffset:10290,afterBytes:34,beforeText:'  chip = "ym2612"\n'},
      {afterOffset:10363,afterBytes:255,beforeText:'  for (const name of ["tetorica-playground-globals", `tetorica-playground-${chip}`, "tetorica-shell"]) {\n    const response = await fetch(new URL(`./${name}.d.ts?v=native-modes-1`, import.meta.url), { cache: "no-cache" });\n'},
      {afterOffset:10770,afterBytes:223,beforeText:"    if (name === 'tetorica-playground-globals') declarations = selectPlaygroundDeclarations(declarations, chip);\n"},
      {afterOffset:11254,afterBytes:69,beforeText:''},
      {afterOffset:14659,afterBytes:96,beforeText:'    const libraryModels = await registerMonacoPlaygroundGlobals(monaco, options.chip);\n'},
      {afterOffset:17476,afterBytes:111,beforeText:'      chip: options.chip, openVirtualFile: options.openVirtualFile,\n'},
    ],
  },
  'playground/playground_virtual_files.js':{
    before:{bytes:5124,sha256:'d0dc2a9c4a419a4bb215214e6e1b0ad034e586e7ae923405eee7f122e4199911'},
    after:{bytes:5205,sha256:'d8d0a6f9c1046181936ef38bbd555d96d6e814eca567f51306f05e998554ae41'},
    hunks:[
      {afterOffset:0,afterBytes:208,beforeText:"import {createVirtualFileSystem, normalizeVirtualPath, transferVirtualFiles as transfer} from '../js/tetorica_virtual_files/index.js';\n"},
      {afterOffset:312,afterBytes:151,beforeText:"export {createVirtualFileSystem, normalizeVirtualPath, createVirtualFileReader, CHECKPOINT_ROOT} from '../js/tetorica_virtual_files/index.js';\n"},
    ],
  },
});
export function restoreMixerCalibrationSynthCodeUiRevision(path,bytes) {
  const entry=Object.hasOwn(synthCodeUiRevisions,path)?synthCodeUiRevisions[path]:null;
  if(!entry||Buffer.byteLength(bytes)!==entry.after.bytes||sha(bytes)!==entry.after.sha256)return bytes;
  const source=Buffer.from(bytes),parts=[];let cursor=0;
  for(const hunk of entry.hunks){parts.push(source.subarray(cursor,hunk.afterOffset),Buffer.from(hunk.beforeText));cursor=hunk.afterOffset+hunk.afterBytes;}
  parts.push(source.subarray(cursor));const original=Buffer.concat(parts);
  if(original.length!==entry.before.bytes||sha(original)!==entry.before.sha256)fail('Synth Code UI reconstruction failed: '+path);
  return original;
}

/** Stable object identity of a receipt; consumers must pin this outside it. */
export const mixerCalibrationReceiptObjectSha256=receipt=>sha(JSON.stringify(receipt));

/** Return the SHA of the original bytes except for the precise cache-token values.
 * This rejects alternate paths, additional query keys, duplicate references and
 * unsupported import spellings rather than attempting general JS normalization.
 */
export function mixerCalibrationUiCanonicalSha256(path,bytes){
  if(!Object.hasOwn(specs,path))fail('unsupported UI cache path: '+path);const spec=specs[path];
  const source=Buffer.from(bytes),text=source.toString('utf8');
  if(!Buffer.from(text).equals(source))fail('invalid UTF-8 UI asset: '+path);
  const tokens=[];
  for(const target of spec.targets){
    if(text.split(target.module).length!==2)fail('exactly one target module reference required: '+path+' ('+target.module+')');
    const matches=[...text.matchAll(new RegExp(target.pattern.source,target.pattern.flags))];
    if(matches.length!==1)fail('exact known single-version import required: '+path+' ('+target.module+')');
    const match=matches[0];tokens.push({offset:match.index+match[0].indexOf('?v=')+3,length:match[1].length});
  }
  let canonical=text;
  for(const {offset,length}of tokens.sort((a,b)=>b.offset-a.offset))canonical=canonical.slice(0,offset)+'<cache-version>'+canonical.slice(offset+length);
  return sha(canonical);
}

/** Create a receipt only from bytes still matching both original report records.
 * This is provenance preparation, never remeasurement or replacement of report
 * hashes. The resulting object is immutable evidence once its SHA is pinned.
 */
export function createMixerCalibrationUiReceipt({reportPath,reportBytes,sources}){
  const report=JSON.parse(Buffer.from(reportBytes).toString('utf8'));
  if(report.passed!==true||report.verify!==false||!report.sources)fail('successful original measurement required');
  const records={};
  for(const path of MIXER_CALIBRATION_UI_CACHE_PATHS){
    const record=report.sources[path],bytes=sources?.[path];
    if(!record||bytes===undefined||!Number.isSafeInteger(record.bytes)||record.bytes<=0||!digest(record.sha256)||
      Buffer.byteLength(bytes)!==record.bytes||sha(bytes)!==record.sha256)fail('original UI asset no longer matches measurement: '+path);
    records[path]={bytes:record.bytes,sha256:record.sha256,normalizer:specs[path].name,canonicalSha256:mixerCalibrationUiCanonicalSha256(path,bytes)};
  }
  return {schemaVersion:1,scope:'ui-import-cache-token-only',
    report:{path:reportPath,sha256:sha(reportBytes),objectSha256:sha(JSON.stringify(report))},sources:records};
}

/** Assert freshness of one served source. Exact original bytes need no receipt.
 * For a cache-only alias, receiptObjectSha256 must be a trusted constant stored
 * outside the receipt; reportSha256 is the SHA of the untouched report file.
 * Returns 'raw' or 'ui-cache-token' to make the accepted evidence explicit.
 */
// Reviewed SCSP layout-only revision. Exact complete before/after hashes are
// pinned here; no future body, DSP, import path or cache edit is authorized.
const scspLayoutRevision={
  "playground/playground_workbench.js": {
    "before": {
      "bytes": 7407,
      "sha256": "bc09df3c61f7a87dce8e0ba4800f2ba217bed62077b05c37faba410f955d3405"
    },
    "after": {
      "bytes": 7427,
      "sha256": "3dac292fcb93554afd47c00d7dd358d80d299e6b9fc236b12f1cfa241a6d3e5c"
    }
  },
  "playground/playground.js": {
    "before": {
      "bytes": 124925,
      "sha256": "3941136b23fd25246592aff30662fba9e3632c67625db0a7f20624564e086b9d"
    },
    "after": {
      "bytes": 124916,
      "sha256": "186c123511f7cc2aa5ebb8f0eccdab1aac436598bb3056d3cb7706b4ac6f4f4f"
    }
  },
  "playground/index.html": {
    "before": {
      "bytes": 132019,
      "sha256": "7d799016075dce74a74055a2f5e2a08b51b32418fbfe0317c9bb75918f6abe91"
    },
    "after": {
      "bytes": 132015,
      "sha256": "d4e8c0de2eac0721dfe6653e29547b561b759e3df68c6f5cd1c67be44a621439"
    }
  }
};
function isScspLayoutRevision(path,bytes,record) {
  const entry=scspLayoutRevision[path];
  return entry&&record?.bytes===entry.before.bytes&&record.sha256===entry.before.sha256&&
    Buffer.byteLength(bytes)===entry.after.bytes&&sha(bytes)===entry.after.sha256;
}
// Exact reviewed SCSP editor UI / dormant SCSP worklet URL revisions.
// This does not authorize changes to any measured audio renderer or gains.
const scspEditorRevision={
  "js/playground_scsp_audio.js": {
    "before": {
      "bytes": 3677,
      "sha256": "ea8cb2df01b39ae1600c91562e6eea1e40c3e8d79f9b3cb7ab4767b35a37c605"
    },
    "after": {
      "bytes": 3673,
      "sha256": "b15407e87e8beb358e3cc62cfee5b771d940777f614de486a71faafb493efbd8"
    }
  },
  "playground/index.html": {
    "before": {
      "bytes": 132015,
      "sha256": "d4e8c0de2eac0721dfe6653e29547b561b759e3df68c6f5cd1c67be44a621439"
    },
    "after": {
      "bytes": 132015,
      "sha256": "af1a7fcb2473048f374fe0d6ce67684927cd0332c6b33508250467b1ca6c7d8f"
    }
  },
  "playground/playground.js": {
    "before": {
      "bytes": 124916,
      "sha256": "186c123511f7cc2aa5ebb8f0eccdab1aac436598bb3056d3cb7706b4ac6f4f4f"
    },
    "after": {
      "bytes": 124904,
      "sha256": "e21632af6814c10d1d200972b816fcad0e74ad460fe480086f7fbfc5eb741da3"
    }
  },
  "playground/playground_chip_tabs.js": {
    "before": {
      "bytes": 41112,
      "sha256": "cb3072412202acf8d0507fb74d2126a5a6c5d9ea47009c0b494fbe50dd0cedf7"
    },
    "after": {
      "bytes": 41108,
      "sha256": "625237a4948f433f7afc59733750f3521cfccfe79c98709a01437c863aa0709b"
    }
  },
  "playground/playground_mode.js": {
    "before": {
      "bytes": 12604,
      "sha256": "2881f51ab87d1d5d5c3541ab46e10fc8776437d32d4831faf8ed7e896538742e"
    },
    "after": {
      "bytes": 12600,
      "sha256": "0fd3732930e516645487a147f5af23f21596acada5650db085377f545a8fffde"
    }
  },
  "playground/playground_scsp_voice_panel.js": {
    "before": {
      "bytes": 3728,
      "sha256": "a945194ed635197283dec9ed6da30fb74c1c24f0138c345ce11ef299fe4f3293"
    },
    "after": {
      "bytes": 13510,
      "sha256": "6b193ca2425175005ccf522c4b7add22342d9dc7d691661ebbc7300243d23f3e"
    }
  },
  "playground/playground_workbench.js": {
    "before": {
      "bytes": 7427,
      "sha256": "3dac292fcb93554afd47c00d7dd358d80d299e6b9fc236b12f1cfa241a6d3e5c"
    },
    "after": {
      "bytes": 7423,
      "sha256": "4bcd012d022bb3aad3aca918c7778f5c5ba2351d12c317fe61ec322c888d093e"
    }
  }
};
function isScspEditorRevision(path,bytes,record) {
  const entry=scspEditorRevision[path],layout=scspLayoutRevision[path];
  const known=entry&&[entry.before,...(layout?[layout.before]:[])].some(v=>record?.bytes===v.bytes&&record.sha256===v.sha256);
  return known&&Buffer.byteLength(bytes)===entry.after.bytes&&sha(bytes)===entry.after.sha256;
}
// Calibration rollout changes exactly two UI import cache tokens. Reconstruct
// authenticated pre-rollout bytes before applying older evidence layers.
const scspPolicyCacheRevision={
  "playground/playground.js": {
    "before": {
      "bytes": 124904,
      "sha256": "e21632af6814c10d1d200972b816fcad0e74ad460fe480086f7fbfc5eb741da3"
    },
    "after": {
      "bytes": 124905,
      "sha256": "5448d8c6582c2e18f991911e2cef0ef090570b367afe70282613c088a07dcc72"
    },
    "fromToken": "playground_mixer_defaults.js?v=scsp-playground-1",
    "toToken": "playground_mixer_defaults.js?v=scsp-calibration-1"
  },
  "playground/index.html": {
    "before": {
      "bytes": 132015,
      "sha256": "af1a7fcb2473048f374fe0d6ce67684927cd0332c6b33508250467b1ca6c7d8f"
    },
    "after": {
      "bytes": 132020,
      "sha256": "3c503b4e2c6f063a0e7d3c45bf80c349ab7559d22c0fe7097caf99599c920778"
    },
    "fromToken": "playground.js?v=scsp-editor-1",
    "toToken": "playground.js?v=scsp-calibration-1"
  }
};
export function restoreMixerCalibrationScspPolicyCacheRevision(path,bytes) {
  const entry=scspPolicyCacheRevision[path];
  if(!entry||Buffer.byteLength(bytes)!==entry.after.bytes||sha(bytes)!==entry.after.sha256)return bytes;
  const original=Buffer.from(Buffer.from(bytes).toString().replace(entry.toToken,entry.fromToken));
  if(original.length!==entry.before.bytes||sha(original)!==entry.before.sha256)fail('SCSP policy cache reconstruction failed');
  return original;
}

// virtual-files 0.5.0 changed only Git operations and Shell rm option parsing.
// These complete measured/reviewed pairs authorize neither another path nor
// any future edit. They do not replace the original measurement source hashes.
const virtualFilesRevision={
  'js/tetorica_virtual_files/git.bundle.js':{
    before:{bytes:298711,sha256:'48bf6973ab36ecb1824c4b52c9e958d1d626b6796a47c0cf4d9b9e5f34ef89d1'},
    after:{bytes:302649,sha256:'73d534801173e5a9afb2f6e88b4e2149d87c682823a1c1cff25ea989aa5e468f'},
  },
  'js/tetorica_virtual_files/shell.js':{
    before:{bytes:11716,sha256:'a542bdeffd9853d43b28a453fcd973963f96c3c078079437383ef6c1565633ed'},
    after:{bytes:12584,sha256:'e0e9947bd4b83a8765ee4e6e763469b41fe0df077301b61ef4ccba09671cb2ab'},
  },
};
export function isMixerCalibrationVirtualFilesRevision(path,bytes,record){
  const entry=Object.hasOwn(virtualFilesRevision,path)?virtualFilesRevision[path]:null;
  return Boolean(entry&&record?.bytes===entry.before.bytes&&record.sha256===entry.before.sha256&&
    Buffer.byteLength(bytes)===entry.after.bytes&&sha(bytes)===entry.after.sha256);
}

// 6e61bfc3 adds second-chip VGM routing and names extracted presets by instance.
// The calibration programs drive their chip engines directly, without VGM input.
const dualVgmRevision = new Map([
  ['js/ym2612vgm.js', [
    '1587950d955d577262a11e754f533133b8194d65272e740c8b48b9f3b465e06b',
    '3028c2f57e70615d97b5d27a257b37307b2e8d012c0cd927df8b4c16e97dd466',
  ]],
  ['playground/playground_vgm_presets.js', [
    '2080a22787ee418a3e3bc76818bdf9111f9d1f2ff09c1cdbc46f84cf8103952e',
    '6a3c4040e516e6d58e1d3a6cf784995c8dae07065f8218d43c5a2b233ebdb423',
  ]],
]);

const cps1GuideRevisions = new Map([
  ['synth/synth_envelope.js', ['f392668d9114022e41f31be9b613737c09c51b78bb4ec48999eef4c565aa493d', '2be9cb5bbb2ae15df4c72538d23fbbd639fe402c2ee524d09288115ed4a64025']],
  ['synth/synth_operator_envelope.js', ['045d53bc9ce3ea2d25bcaf8ef7b9d8955409edc495770421571bdd64f743356a', 'b951f27f750b821e93b84c31c178b9d9025a91acca8a5f6dd24207b5a08f8065']],
]);

export function assertMixerCalibrationSourceFreshness({path,bytes,record,report,reportSha256,receipt,receiptObjectSha256}){
  if(record&&Buffer.byteLength(bytes)===record.bytes&&sha(bytes)===record.sha256)return 'raw';
  // b2a72bc1 extracts the same integer OPM KC/KF conversion for the CPS1 editor.
  if (path === 'js/soundchip_pitch.js' && record?.bytes === 2854 &&
      record.sha256 === 'c8bcce0f27c2500d6090b5e56660e697b8b03d7ec011cee4deba05664038bae9' &&
      sha(bytes) === '60de3152819bfbbecea5dc5f750374034afbf9b9d16615136e875e5cfebb64be') return 'opm-pitch-steps';
  // MultiPCM, GA20, Mikey, K007232 and µPD7759 add VGM decoding outside the direct-register probes.
  if (path === 'js/ym2612vgm.js' && record?.bytes === 128644 &&
      record.sha256 === 'cd5f7b92c3edaab1261f8a3a5dc9e3f82788a030dc17f859af2ac3cba65242f6' &&
      ['f0e4d6339b02150a580bc991b940c4241bf25e2427d0aa3833839c9ac3829d1a',
       '41d332735c981dad8c4b785aa6ffd167744f6bf2651f1dae01dd581430f679f2',
       '097cfa7f650c402dac3636ce740113ae1b4117a045254c1aa3040fb31fbce93b',
       'f97ca4beee389c9390b881de08c67a6dfd4286212b21e0ddb1998bc4c54a728a',
       'cf51fcd71c65e821cc4f2e787a10ad87b68d2a171868f52f2f4dce7b03a6fdb2'].includes(sha(bytes))) return 'multipcm-vgm-routing';
  // MP2K's Code editor opts into top-level return diagnostics separately.
  if (path === 'playground/playground_monaco.js' &&
      sha(bytes) === 'fee17e18446cc438ed24d7549f66e0d60bb96e54d434f7c6e8e25d2de54e6eb0') {
    bytes = Buffer.from(bytes.toString().replace('          ...(options.allowTopLevelReturn ? [1108] : []),\n', ''));
  }
  // f9573c19 only added zero-based operator arrays to TFI file export.
  // The calibration programs do not serialize instruments.
  if (path === 'js/tfi.js' && record?.bytes === 9704 &&
      record.sha256 === '7e7a3ff7d840ff0d12555d30ff373896c91e6d89641e5db6c6f39875e39dd720' &&
      sha(bytes) === 'b7c04317c84562dba6910e2a32fbe299698af9ed8dc4113a7f98e1cea13a412c') return 'tfi-export-operator-index';
  // The reviewed update changes cross-bank data writes. These captures use
  // matched address/data ports for the 440 Hz anchor (see the PCM regression).
  if (path === 'generated/ym2612_wasm.wasm' && record?.bytes === 40357 &&
      record.sha256 === '3ac5ce16924386956d23522bdc56c8e52fa67f7d15869bd616017d755993e633' &&
      bytes.length === 40385 && sha(bytes) === '492c83b79e7a8aa3c95f1b6af4052b99e319c8296e41c592f806acbddac48e9c' &&
      report?.anchors?.length === 8 && report.anchors.every(row =>
        row.kind === 'ym2612' && row.frequencyHz === 440 && row.role === 'primary')) {
    return 'ym2612-calibration-anchor';
  }
  // The Playground measurements used the default YM2612 constructor. Only
  // the Analyzer's timed Nuked path selects the new optional WASM constructor.
  if (path === 'js/ym2612.js' && !report?.sources?.['generated/nuked_opn2_wasm.wasm'] &&
      sha(bytes) === 'a0d0bc321d636e3a2dfc8387b412f012c4764394a7c1c639c86647281899792d') {
    bytes = Buffer.from(bytes.toString().replace('   * @param {boolean} [options.timedWrites] Include Nuked bus cycles in timestamped playback audio.\n', '')
      .replace(/    const handle = options\.timedWrites[^;]+;\n    if \(!handle\) throw new Error\("Could not allocate YM2612"\);/, '    const handle = api.create();'));
    if (record && bytes.length === record.bytes && sha(bytes) === record.sha256) return 'ymfm-default-constructor';
  }
  // CPS1 customizes canvas labels and the visibility predicate of its editor.
  // The calibration programs never draw or edit an operator envelope.
  const guide = cps1GuideRevisions.get(path);
  // 959a2a09 permits keyboard edits while the open editor is offscreen.
  if (path === 'synth/synth_operator_envelope.js' && record?.sha256 === guide[0] &&
      sha(bytes) === 'e39f3a9e164e7ee42139487d1384799cd52228aa68f4011174f44fea48eea305') return 'envelope-editor-visibility';
  if (guide && record?.sha256 === guide[0] && sha(bytes) === guide[1]) return 'cps1-envelope-guide';
  // Only CPS1 supplies processorName. Restore the measured default call for
  // historical source checks; later checks still verify the entire file.
  if (path === 'js/playground_ym2151_audio.js' &&
      sha(bytes) === 'e86149f438b5a68c0e5652524c8ab63b5e7bfc22adb7d6da099aa47dd2ab34d9') {
    bytes = Buffer.from(bytes.toString().replace(',processorName?:string}', '}')
      .replace("options.processorName??'tetorica-ym2151'", "'tetorica-ym2151'"));
    if (record && sha(bytes) === record.sha256 && bytes.length === record.bytes) return 'cps1-processor-option';
  }
  // CPS1 supplies optional operator widgets. The original Playground uses its
  // existing inputs and the measurement probes never construct this editor.
  if (path === 'playground/playground_ym2151_voice_panel.js' &&
      record?.sha256 === 'aa0866710259a0056af8dacd5e320000cecb31a3a3e6ea4c18ddb18bc166c95a' &&
      [
        'a06f52599010383c4e67786914d85af1be9a69f3391a9f2d49dc3c866faca3d5',
        // Exports the same routing label for the Analyzer display.
        '73c40a4a9c09ee56dc632d9c1d4e5fe1a880e23d55027a4d18e00dfb46031d09',
      ].includes(sha(bytes))) return 'cps1-editor-controls';
  // QSound VGM commands are outside the direct register calibration programs.
  if (path === 'js/ym2612vgm.js' && record?.sha256 === dualVgmRevision.get(path)[0] &&
      sha(bytes) === '869f1299596ace18716d7962cd6e2b5207843ee1956d855d6dac7bea04cf5f34') return 'qsound-vgm-routing';
  // RF5C68 and Konami VGM parsing is also outside these direct-chip probes.
  if (path === 'js/ym2612vgm.js' && record?.sha256 === dualVgmRevision.get(path)[0] &&
      sha(bytes) === '48c2ea7c125052e9eb1f9479d97f9ecffc76633a0555e7076022666254947ada') return 'konami-vgm-routing';
  // The C140 parser also leaves these direct-register programs untouched.
  if (path === 'js/ym2612vgm.js' && record?.sha256 === dualVgmRevision.get(path)[0] &&
      sha(bytes) === 'e412183db458f44b869c34b99ea4c79a726f95ba1dc16fc1310cc206a90b9679') return 'c140-vgm-routing';
  // C352 events do not participate in the direct-register calibration programs.
  if (path === 'js/ym2612vgm.js' && record?.sha256 === dualVgmRevision.get(path)[0] &&
      sha(bytes) === 'ccb9abdfe086867f8816bd48a48a809fb979d7cff8b4fb4b1e0fac7a2710b89c') return 'c352-vgm-routing';
  // Legacy mono PWM routing in VGM playback is outside the direct-register probes.
  if (path === 'js/ym2612vgm.js' && record?.sha256 === dualVgmRevision.get(path)[0] &&
      sha(bytes) === '33976b8a415af92cf40ed31d8f27bec0c3ce03140dea0c2d4e83c981cd9cbcce') return 'legacy-pwm-vgm-routing';
  // YMZ280B VGM commands are outside the direct-register calibration programs.
  if (path === 'js/ym2612vgm.js' && record?.sha256 === dualVgmRevision.get(path)[0] &&
      sha(bytes) === '73719fd6c1de2c3d39298491ac337b60789e159fcb7c696819bd21ca2c97df83') return 'ymz280b-vgm-routing';
  // SETA X1-010 VGM events are also outside the direct-register probes.
  if (path === 'js/ym2612vgm.js' && record?.sha256 === dualVgmRevision.get(path)[0] &&
      sha(bytes) === '483634c23d44e4870159597843a454046b818ec8251bf457189281a2c7447078') return 'x1010-vgm-routing';
  const revision = dualVgmRevision.get(path);
  if (revision && record?.sha256 === revision[0] && sha(bytes) === revision[1]) return 'dual-vgm-routing';
  const ym2608Context=createYm2608TimedRevisionReadContext(),ym2608Bytes=ym2608Context.restore(path,bytes);bytes=ym2608Bytes;
  if(record&&Buffer.byteLength(bytes)===record.bytes&&sha(bytes)===record.sha256)return 'ym2608-timed-connection';
  const metadataContext=createNpmReleaseMetadataReadContext(ym2608Context.readSource),metadataBytes=metadataContext.restore(path,bytes),metadataRevision=metadataBytes!==bytes;bytes=metadataBytes;
  if(record&&Buffer.byteLength(bytes)===record.bytes&&sha(bytes)===record.sha256)return metadataRevision?'npm-release-metadata':'raw';
  const connectionContext=createGameboyPublicTimedRevisionReadContext(metadataContext.readSource),connectionBytes=connectionContext.restore(path,bytes),connectionRevision=connectionBytes!==bytes;bytes=connectionBytes;
  if(record&&Buffer.byteLength(bytes)===record.bytes&&sha(bytes)===record.sha256)return connectionRevision?'gameboy-public-timed-connection':'raw';
  const sidContext=createSidTimedRevisionReadContext(connectionContext.readSource),sidTimed=sidContext.restore(path,bytes),sidTimedRevision=sidTimed!==bytes;bytes=sidTimed;
  if(record&&Buffer.byteLength(bytes)===record.bytes&&sha(bytes)===record.sha256)return sidTimedRevision?'sid-timed-default-pcm-parity':'raw';
  const gameboyContext=createGameboyTimedRevisionReadContext(sidContext.readSource),gameboyTimed=gameboyContext.restore(path,bytes),gameboyRevision=gameboyTimed!==bytes;bytes=gameboyTimed;
  if(record&&Buffer.byteLength(bytes)===record.bytes&&sha(bytes)===record.sha256)return gameboyRevision?'gameboy-timed-default-pcm-parity':'raw';
  const segaContext=createSegaTimedRevisionReadContext(gameboyContext.readSource),segaTimed=segaContext.restore(path,bytes),segaRevision=segaTimed!==bytes;bytes=segaTimed;
  if(record&&Buffer.byteLength(bytes)===record.bytes&&sha(bytes)===record.sha256)return segaRevision?'sega-shared-timed-api':'raw';
  const readSource=segaContext.readSource;
  const checkpointYm2413=restoreMixerCalibrationYm2413StateRevision(path,bytes,{read:name=>readSource(new URL('../'+name,import.meta.url))}),checkpointYm2413Revision=checkpointYm2413!==bytes;bytes=checkpointYm2413;
  if(record&&bytes.length===record.bytes&&sha(bytes)===record.sha256)return checkpointYm2413Revision?'ym2413-native-checkpoint-api':'raw';
  const timedYm2612=restoreMixerCalibrationYm2612TimedRevision(path,bytes,{readSource}),timedYm2612Revision=timedYm2612!==bytes;bytes=timedYm2612;
  if(record&&Buffer.byteLength(bytes)===record.bytes&&sha(bytes)===record.sha256)return timedYm2612Revision?'ym2612-timed-operations-default-path-revision':'raw';
  const timedAy=restoreMixerCalibrationAyTimedRevision(path,bytes,{readSource}),timedAyRevision=timedAy!==bytes;bytes=timedAy;
  if(record&&Buffer.byteLength(bytes)===record.bytes&&sha(bytes)===record.sha256)return timedAyRevision?'ay-timed-operations-default-path-revision':'raw';
  const ayUiCache=restoreMixerCalibrationAySingleOutputUiCacheRevision(path,bytes,{report,record,readSource});
  if(ayUiCache!==bytes&&ayUiCache.length===record?.bytes&&sha(ayUiCache)===record.sha256)return 'ui-ay-single-output-cache-restoration';
  const hostBudget=restoreMixerCalibrationWonderSwanHostBudgetRevision(path,bytes,{readSource}),hostBudgetRevision=hostBudget!==bytes;bytes=hostBudget;
  if(record&&bytes.length===record.bytes&&sha(bytes)===record.sha256)return hostBudgetRevision?'wonderswan-host-preparation-budget':'raw';
  const emptyDraft=restoreMixerCalibrationScspEmptyDraftRevision(path,bytes,{readSource}),emptyDraftRevision=emptyDraft!==bytes;bytes=emptyDraft;
  if(record&&bytes.length===record.bytes&&sha(bytes)===record.sha256)return emptyDraftRevision?'ui-scsp-empty-draft-checkpoint':'raw';
  const loopLink=restoreMixerCalibrationScspLoopLinkRevision(path,bytes,{readSource}),loopLinkRevision=loopLink!==bytes;bytes=loopLink;
  if(record&&bytes.length===record.bytes&&sha(bytes)===record.sha256)return loopLinkRevision?'scsp-loop-link-hardware-api':'raw';
  const draftCheckpoint=restoreMixerCalibrationScspDraftRevision(path,bytes,{readSource}),draftRevision=draftCheckpoint!==bytes;bytes=draftCheckpoint;
  if(record&&bytes.length===record.bytes&&sha(bytes)===record.sha256)return emptyDraftRevision?'ui-scsp-empty-draft-checkpoint':draftRevision?'ui-scsp-draft-checkpoint':'raw';
  const outputGains=restoreMixerCalibrationYm2608OutputGainRevision(path,bytes,{report,record,readSource});
  if(outputGains!==bytes&&outputGains.length===record?.bytes&&sha(outputGains)===record.sha256)return 'ym2608-dormant-output-gain-api';
  const monacoModels=restoreMixerCalibrationMonacoModelRevision(path,bytes,{readSource}),monacoModelRevision=monacoModels!==bytes;bytes=monacoModels;
  if(record&&bytes.length===record.bytes&&sha(bytes)===record.sha256)return monacoModelRevision?'ui-monaco-virtual-model-lifecycle':'raw';
  const aswanNavigation=restoreMixerCalibrationAswanNavigationRevision(path,bytes,{readSource}),aswanNavigationRevision=aswanNavigation!==bytes;bytes=aswanNavigation;
  if(record&&bytes.length===record.bytes&&sha(bytes)===record.sha256)return aswanNavigationRevision?'ui-aswan-shared-client-source-navigation':'raw';
  const scspNavigation=restoreMixerCalibrationScspNavigationRevision(path,bytes,{readSource}),scspNavigationRevision=scspNavigation!==bytes;bytes=scspNavigation;
  if(record&&bytes.length===record.bytes&&sha(bytes)===record.sha256)return scspNavigationRevision?'ui-scsp-shared-client-source-navigation':'raw';
  const nesNavigation=restoreMixerCalibrationNesNavigationRevision(path,bytes,{readSource}),nesNavigationRevision=nesNavigation!==bytes;bytes=nesNavigation;
  if(record&&bytes.length===record.bytes&&sha(bytes)===record.sha256)return nesNavigationRevision?'ui-nes-shared-client-source-navigation':'raw';
  const hardwareNavigation=restoreMixerCalibrationFm2608NavigationRevision(path,bytes,{readSource}),hardwareNavigationRevision=hardwareNavigation!==bytes;bytes=hardwareNavigation;
  if(record&&bytes.length===record.bytes&&sha(bytes)===record.sha256)return hardwareNavigationRevision?'ui-fm2608-hardware-source-navigation':'raw';
  const navigation=restoreMixerCalibrationSynthSourceNavigationRevision(path,bytes,{readSource}),navigationRevision=navigation!==bytes;bytes=navigation;
  if(record&&bytes.length===record.bytes&&sha(bytes)===record.sha256)return navigationRevision?'ui-synth-source-navigation':'raw';
  const hucUi=restoreMixerCalibrationHuc6280UiRevision(path,bytes,{readSource}),hucUiRevision=hucUi!==bytes;bytes=hucUi;
  if(record&&bytes.length===record.bytes&&sha(bytes)===record.sha256)return hucUiRevision?'ui-huc6280-definitions':'raw';
  const vab=restoreMixerCalibrationVabApiRevision(path,bytes,{readSource}),vabRevision=vab!==bytes;bytes=vab;
  if(record&&bytes.length===record.bytes&&sha(bytes)===record.sha256)return vabRevision?'ps1-vab-public-api':'raw';
  const ps1Import=restoreMixerCalibrationPs1ImportRevision(path,bytes),ps1ImportRevision=ps1Import!==bytes;bytes=ps1Import;
  if(record&&bytes.length===record.bytes&&sha(bytes)===record.sha256)return ps1ImportRevision?'ps1-import-compatibility':'raw';
  const completion=restoreMixerCalibrationCompletionPresetImportRevision(path,bytes),completionRevision=completion!==bytes;bytes=completion;
  if(completionRevision&&bytes.length===record?.bytes&&sha(bytes)===record.sha256)return 'ui-completion-preset-import';
  const notes=restoreMixerCalibrationRf5c164NoteRevision(path,bytes),noteRevision=notes!==bytes;bytes=notes;
  if(record&&Buffer.byteLength(bytes)===record.bytes&&sha(bytes)===record.sha256)return noteRevision?'rf5c164-note-api':'raw';
  const exported=restoreMixerCalibrationYm2612ExportRevision(path,bytes);
  if(exported!==bytes&&exported.length===record?.bytes&&sha(exported)===record.sha256)return 'ym2612-class-export';
  const codeUi=restoreMixerCalibrationSynthCodeUiRevision(path,bytes);
  if(codeUi!==bytes&&codeUi.length===record?.bytes&&sha(codeUi)===record.sha256)return 'ui-synth-code';
  const viewer=restoreMixerCalibrationSynthDefinitionViewerRevision(path,bytes),viewerRevision=viewer!==bytes;bytes=viewer;
  if(viewerRevision&&bytes.length===record?.bytes&&sha(bytes)===record.sha256)return 'ui-synth-definition-viewer';
  const preSid=restoreMixerCalibrationSidRevision(path,bytes),sidRevision=preSid!==bytes;bytes=preSid;
  if(record&&Buffer.byteLength(bytes)===record.bytes&&sha(bytes)===record.sha256)return viewerRevision?'ui-synth-definition-viewer':sidRevision?'sid-playground-routing':'raw';
  const controls=restoreMixerCalibrationSynthControlsRevision(path,bytes);
  if(controls!==bytes&&controls.length===record?.bytes&&sha(controls)===record.sha256)return 'ui-synth-controls';
  if(isMixerCalibrationVirtualFilesWorkspaceRevision(path,bytes,record,{readSource}))return 'ui-virtual-files-workspace';
  if(isMixerCalibrationVirtualFilesRevision(path,bytes,record))return 'ui-virtual-files';
  const keyboard=restoreMixerCalibrationKeyboardOctaveRevision(path,bytes);
  if(keyboard!==bytes&&keyboard.length===record?.bytes&&sha(keyboard)===record.sha256)return 'ui-keyboard-octave';
  const restored=restoreMixerCalibrationScspPolicyCacheRevision(path,bytes),policyCache=restored!==bytes;bytes=restored;
  if(record&&Buffer.byteLength(bytes)===record.bytes&&sha(bytes)===record.sha256)return policyCache?'ui-scsp-policy-cache':'raw';
  if(isScspEditorRevision(path,bytes,record))return 'ui-scsp-editor';
  if(isScspLayoutRevision(path,bytes,record))return 'ui-scsp-layout';
  const stale=()=>{throw new Error('served DSP/WASM source changed; remeasure: docs/'+path);};
  if(!Object.hasOwn(specs,path)||receipt===undefined)return stale();
  if(!digest(receiptObjectSha256)||mixerCalibrationReceiptObjectSha256(receipt)!==receiptObjectSha256)fail('receipt does not match its independently pinned SHA');
  if(receipt.schemaVersion!==1||receipt.scope!=='ui-import-cache-token-only'||!receipt.report||
    !digest(reportSha256)||receipt.report.sha256!==reportSha256||receipt.report.objectSha256!==sha(JSON.stringify(report))||
    typeof receipt.report.path!=='string'||!receipt.report.path||
    !receipt.sources||Array.isArray(receipt.sources)||Object.keys(receipt.sources).length!==2||
    MIXER_CALIBRATION_UI_CACHE_PATHS.some(name=>!Object.hasOwn(receipt.sources,name)))fail('receipt report identity or scope mismatch');
  for(const name of MIXER_CALIBRATION_UI_CACHE_PATHS){
    const original=report?.sources?.[name],entry=receipt.sources[name];
    if(!original||!entry||entry.bytes!==original.bytes||entry.sha256!==original.sha256||entry.normalizer!==specs[name].name||!digest(entry.canonicalSha256))fail('receipt original asset record mismatch: '+name);
  }
  if(record?.bytes!==receipt.sources[path].bytes||record?.sha256!==receipt.sources[path].sha256)fail('source record detached from original receipt: '+path);
  if(mixerCalibrationUiCanonicalSha256(path,bytes)!==receipt.sources[path].canonicalSha256)return stale();
  return 'ui-cache-token';
}

/** FM Synth added an optional keyboard octave offset, defaulting to zero.
 * Playground does not pass it. Authenticate the complete reviewed new file,
 * then reconstruct the complete measured file; no renderer, import, gain or
 * future keyboard edit can use this exception. Original reports stay intact.
 */
export function restoreMixerCalibrationKeyboardOctaveRevision(path,bytes){
  if(path!=='synth/synth_keyboard.js'||Buffer.byteLength(bytes)!==10010||
    sha(bytes)!=='b7dc1daea64aa6e061bfdb2295010ee24eddaba51ab7ab6cf87c0f751be7c795')return bytes;
  const original=Buffer.from(Buffer.from(bytes).toString('utf8')
    .replace('  octave = 0,\n','')
    .replace('state.horizontalFretPosition + octave * 12;','state.horizontalFretPosition;'));
  if(original.length!==9982||sha(original)!=='ba14f89680e240e2ccda1e13f7df6345f8e1ebec876613df9f1294eff93d83fc')fail('keyboard octave reconstruction failed');
  return original;
}

/** A reviewed feature revision is separate evidence from cache normalization.
 * Only these three exact UI revisions and their one exact added helper may use
 * it. It does not claim new PCM measurements or permit any other code changes.
 */
export function assertMixerCalibrationPs1AdsrUiFreshness({path,bytes,record,report,reportSha256,receipt,receiptObjectSha256,relatedSources}){
  if(isScspEditorRevision(path,bytes,record))return 'ui-scsp-editor';
  if(!MIXER_CALIBRATION_PS1_ADSR_UI_PATHS.includes(path))fail('unsupported PS1 ADSR UI revision path: '+path);
  if(!digest(receiptObjectSha256)||mixerCalibrationReceiptObjectSha256(receipt)!==receiptObjectSha256)fail('PS1 ADSR UI receipt does not match its independently pinned SHA');
  if(receipt?.schemaVersion!==1||receipt.scope!=='ps1-adsr-graph-ui-revision'||receipt.feature!=='PS1 live draggable ADSR graph'||
    !samePaths(receipt.reports,ps1AdsrReports)||!samePaths(receipt.sources,MIXER_CALIBRATION_PS1_ADSR_UI_PATHS)||
    !samePaths(receipt.relatedSources,MIXER_CALIBRATION_PS1_ADSR_UI_RELATED_PATHS))fail('PS1 ADSR UI receipt scope mismatch');
  const reportObjectSha256=sha(JSON.stringify(report));
  if(!digest(reportSha256)||!Object.values(receipt.reports).some(entry=>entry.sha256===reportSha256&&entry.objectSha256===reportObjectSha256))fail('PS1 ADSR UI receipt report identity mismatch');
  for(const name of MIXER_CALIBRATION_PS1_ADSR_UI_PATHS){
    const entry=receipt.sources[name],original=report?.sources?.[name];
    if(!sourceRecord(entry?.before)||!sourceRecord(entry?.after)||entry.before.bytes!==original?.bytes||entry.before.sha256!==original?.sha256)fail('PS1 ADSR UI receipt original asset record mismatch: '+name);
  }
  const entry=receipt.sources[path];
  if(record?.bytes!==entry.before.bytes||record?.sha256!==entry.before.sha256)fail('PS1 ADSR UI source record detached from original receipt: '+path);
  if(Buffer.byteLength(bytes)!==entry.after.bytes||sha(bytes)!==entry.after.sha256)fail('PS1 ADSR UI revision changed; review a new exact revision: '+path);
  if(!samePaths(relatedSources,MIXER_CALIBRATION_PS1_ADSR_UI_RELATED_PATHS))fail('PS1 ADSR UI related source inventory mismatch');
  for(const name of MIXER_CALIBRATION_PS1_ADSR_UI_RELATED_PATHS){
    const expected=receipt.relatedSources[name],actual=relatedSources[name];
    if(!sourceRecord(expected)||Buffer.byteLength(actual)!==expected.bytes||sha(actual)!==expected.sha256)fail('PS1 ADSR UI related source changed: '+name);
  }
  return 'ps1-adsr-ui-revision';
}

/** Load only the fixed audit and related helper, never a receipt-provided path. */
export async function readMixerCalibrationPs1AdsrUiReceipt(root){
  const receipt=JSON.parse(await readFile(resolve(root,MIXER_CALIBRATION_PS1_ADSR_UI_RECEIPT_PATH),'utf8'));
  const relatedSources=Object.fromEntries(await Promise.all(MIXER_CALIBRATION_PS1_ADSR_UI_RELATED_PATHS.map(async path=>[path,await readFile(resolve(root,'docs',path))])));
  return {receipt,relatedSources,receiptObjectSha256:MIXER_CALIBRATION_PS1_ADSR_UI_RECEIPT_OBJECT_SHA256};
}

// This is deliberately a single, named, exact source revision rather than a
// generic DSP normalizer. The pinned receipt retains both complete factory
// fragments. Reconstructing the measured bytes also proves that every import,
// class method, register write and render operation outside it is unchanged.
function ps1StarterFactory(bytes){
  const source=Buffer.from(bytes),text=source.toString('utf8');
  if(!Buffer.from(text).equals(source))fail('invalid UTF-8 PS1 starter source');
  const signature='export function createPs1InitSample() {';
  if(text.split(signature).length!==2)fail('exactly one PS1 initial sample factory required');
  const position=text.indexOf(signature),start=text.lastIndexOf('/**',position),commentEnd=text.indexOf('*/',start);
  const end=text.indexOf('\n}',position)+2;
  if(start<0||commentEnd<start||commentEnd>=position||text.slice(commentEnd+2,position).trim()||end<position||
    (end<text.length&&text[end]!=='\n'))fail('complete PS1 initial sample factory and its adjacent JSDoc required');
  return {text,start,end,factory:text.slice(start,end)};
}

/** Hash every source byte except the one named initial sample factory/JSDoc. */
export function mixerCalibrationPs1StarterOutsideSha256(bytes){
  const {text,start,end}=ps1StarterFactory(bytes);
  return sha(text.slice(0,start)+'<createPs1InitSample>'+text.slice(end));
}

/** Restore only the reviewed initial instrument factory to its measured form.
 * A calibration program resets RAM and explicitly loads its own reference;
 * changing this unused starter does not change that output unit. Every other
 * source byte must reconstruct the original measured hash. The original
 * reports and reference programs are never rewritten or relabelled.
 */
export function restoreMixerCalibrationPs1StarterRevision({path,bytes,report,reportSha256,receipt,receiptObjectSha256}){
  if(path!==MIXER_CALIBRATION_PS1_STARTER_PATH)fail('unsupported PS1 starter revision path: '+path);
  // A later exact import-only review must be removed before deciding whether
  // this older starter-factory exception is needed for a newer raw report.
  const metadata=createNpmReleaseMetadataReadContext();bytes=metadata.restore(path,bytes);
  const connection=createGameboyPublicTimedRevisionReadContext(metadata.readSource);bytes=connection.restore(path,bytes);
  const sid=createSidTimedRevisionReadContext(connection.readSource),sidRestored=sid.restore(path,bytes);
  const gameboy=createGameboyTimedRevisionReadContext(sid.readSource),restored=gameboy.restore(path,sidRestored),originalRecord=report?.sources?.[path];
  if(restored!==bytes&&originalRecord&&restored.length===originalRecord.bytes&&sha(restored)===originalRecord.sha256)return restored;
  bytes=restored;
  if(!digest(receiptObjectSha256)||mixerCalibrationReceiptObjectSha256(receipt)!==receiptObjectSha256)fail('PS1 starter receipt does not match its independently pinned SHA');
  const entry=receipt?.source;
  if(receipt?.schemaVersion!==1||receipt.scope!=='ps1-initial-sample-revision'||receipt.feature!=='PS1 initial sine instrument level'||
    !samePaths(receipt.reports,ps1AdsrReports)||entry?.path!==path||entry.function!=='createPs1InitSample'||
    !sourceRecord(entry.before)||!sourceRecord(entry.after)||!digest(entry.outsideSha256)||
    typeof entry.beforeFactory!=='string'||typeof entry.afterFactory!=='string')fail('PS1 starter receipt scope mismatch');
  if(!digest(reportSha256)||!Object.values(receipt.reports).some(identity=>identity.sha256===reportSha256&&identity.objectSha256===sha(JSON.stringify(report))))fail('PS1 starter receipt report identity mismatch');
  const original=report?.sources?.[path];
  if(original?.bytes!==entry.before.bytes||original?.sha256!==entry.before.sha256)fail('PS1 starter receipt original asset record mismatch');
  for(const factory of [entry.beforeFactory,entry.afterFactory]){
    const parsed=ps1StarterFactory(factory);
    if(parsed.start!==0||parsed.end!==factory.length)fail('PS1 starter receipt contains bytes outside the named factory');
  }
  const signature='export function createPs1InitSample() {',beforeBody=entry.beforeFactory.slice(entry.beforeFactory.indexOf(signature));
  const edits=[
    ['adpcm[block*16]=4; // Filter 0, shift 4.','adpcm[block*16]=0; // Filter 0, shift 0.'],
    ['Math.round(7*Math.sin(2*Math.PI*frame/112))','Math.round(5*Math.sin(2*Math.PI*frame/112))'],
  ];
  let expectedBody=beforeBody;
  for(const [before,after]of edits){
    if(expectedBody.split(before).length!==2)fail('PS1 starter receipt must describe only the reviewed sample level edit');
    expectedBody=expectedBody.replace(before,after);
  }
  if(entry.afterFactory.slice(entry.afterFactory.indexOf(signature))!==expectedBody)fail('PS1 starter receipt changes logic beyond the reviewed sample level edit');
  if(Buffer.byteLength(bytes)!==entry.after.bytes||sha(bytes)!==entry.after.sha256)fail('PS1 starter revision changed; review a new exact revision: '+path);
  const current=ps1StarterFactory(bytes);
  if(current.factory!==entry.afterFactory||mixerCalibrationPs1StarterOutsideSha256(bytes)!==entry.outsideSha256)fail('PS1 starter outside-factory source changed');
  const previous=Buffer.from(current.text.slice(0,current.start)+entry.beforeFactory+current.text.slice(current.end));
  if(previous.length!==entry.before.bytes||sha(previous)!==entry.before.sha256||mixerCalibrationPs1StarterOutsideSha256(previous)!==entry.outsideSha256)fail('PS1 starter revision does not reconstruct the original source outside the named factory');
  return previous;
}

/** Load the fixed starter receipt; no paths supplied by it are read. */
export async function readMixerCalibrationPs1StarterReceipt(root){
  const receipt=JSON.parse(await readFile(resolve(root,MIXER_CALIBRATION_PS1_STARTER_RECEIPT_PATH),'utf8'));
  return {receipt,receiptObjectSha256:MIXER_CALIBRATION_PS1_STARTER_RECEIPT_OBJECT_SHA256};
}
