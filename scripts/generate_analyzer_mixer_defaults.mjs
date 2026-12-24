import {createPlaybackEngine} from '../docs/vgm_analyzer/playback_core.js';
import {measureAnalyzerSidLevels} from './measure_analyzer_sid_levels.mjs';
import {measureAnalyzerVsu} from './measure_analyzer_vsu_level.mjs';
import {measureAnalyzerSpc} from './measure_analyzer_spc_level.mjs';
import {measureAnalyzerGba} from './measure_analyzer_gba_level.mjs';
import {measureAnalyzerNds} from './measure_analyzer_nds_level.mjs';
import {measureAnalyzerQSound} from './measure_analyzer_qsound_level.mjs';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root = new URL('../',import.meta.url);
const inputs = [
  ['docs/issues/analyzer_arcade_levels_10.json',['x1010','c352','c140','c219','mikey','k007232','upd7759','ga20','multipcm','k053260','k054539','rf5c68','ym3438']],
  ['docs/issues/analyzer_nes_levels_03.json',['nesApu']],
  ['docs/issues/analyzer_extra_levels_22.json',['segaPcm','k051649','ymf278b','msm5205','okim6295']],
];
const psgInput = 'docs/issues/analyzer_psg_levels_26.json';
const roundGain = value => Number(value.toFixed(6));
const sourceLocations = Object.freeze({
  'web/nesapusynth.js': 'tetorica_src/runtime/nesapusynth.js',
  'cli/render.js': 'tetorica_src/cli/render.js',
});
const hashSource = bytes => createHash('sha256').update(bytes).digest('hex');
// Commit 6165595e changed only these cache queries. Verify the exact
// reviewed file and reconstruct its measured bytes for the retained report.
const analyzerCacheQueryRevisions = Object.freeze({
  'docs/js/ym2608audioengine.js': {
    currentHash: '35b171162798add0f7c0407daa93b336f05edff9968d1034837d63e25d161c95',
    currentImport: './ym2608.js?v=audio-stability-2',
    measuredImport: './ym2608.js?v=ym2608-source-gains-1',
  },
});

// These exact revisions add the standalone QSound route. Existing reference gains were remeasured.
const qsoundRoutingRevision = {
  "docs/js/vgmplayer.js": [
    "5e0788e0aee5e824b380b54d5d3f499b63c31a9189b3e36d971367aa49208ce3",
    "df0be471bf20055c66d14e01e485addcad9e4070f03e0fbed4961197d3d249f4"
  ],
  "docs/vgm_analyzer/playback_core.js": [
    "7bf038ca34f106eb73faab86a50d0393c4417dd69e7e17519068855bc73cc97c",
    "3fede4403f576c4ef230645c8c6d93eaca3ad079a4f3c0027172f6b8224028be"
  ]
};

// Re-rendered NES, extra-chip and PSG references for the Konami, C140 and C219 revisions.
// All measured rows and gains match the retained reports.
const arcadeRoutingRevision = {
  "docs/vgm_analyzer/mixer_defaults.js": [
    "9087fdb8520ea6bcf77bf05114fd7189ef9c2bebeabbfcb2fbb502758ce9b2d1",
    "e8365061f3650ff87f9ada7c0fee4ddf6b1e21995f91e4bf62f2d5a4eaaca1c0",
    "7b18239b38864ba98f994e0a8ff2fc940e88c96808c996ae9aaf69c3d95f4fd9"
  ],
  "docs/js/vgmplayer.js": [
    "5e0788e0aee5e824b380b54d5d3f499b63c31a9189b3e36d971367aa49208ce3",
    "7314fe417a3022571087af12276fc5ea9a5fef203fbdd13d99156e3e71e00f30",
    "5bb22abf3127d154882c5930aaa4bdb45cf64f8ed4a7ffb49fac7eb5c416d5f6",
    "3f1c0d9ac1ac8922f94b07b4ab6e0594ec65951d31ca2c41258d73906308b3fd"
  ],
  "tetorica_src/cli/render.js": [
    "802695fdb517e147eeb428c73ea27eecda4ed2e471a31658fb28da4a9f4cee37",
    "ff09eead2df0d9a9bcab13966d1565f3520e6153a7a12891456eb909faa9db7d"
  ],
  "docs/vgm_analyzer/playback_core.js": [
    "7bf038ca34f106eb73faab86a50d0393c4417dd69e7e17519068855bc73cc97c",
    "2f0327eca4ef641ef9c51d8c00af29f85068af4f32fcd71fa1dca11afb7c9449",
    "fd35f1dacfc0dbb9f92a80acb85d857201ab25d77331a80cbe1c8292a30a9d8d",
    "8743cf2c7dea038044bc00e9b19b4c51e15259106306fa19ca6a75d96c905abc",
    "aa25968af29d2c923b8dd209040f3d209de1dbc24b37e26544300f49d747a4a9"
  ],
  "docs/vgm_analyzer/playback_mixer.js": [
    "fb4262eb580a91b232843dccb38754250262d6576fb06076890ecac3020782c5",
    "6ab13507963a3297ee26522f81bc4ae52b23c78b5d9daccea72489d2f1982ecd",
    "44064b74de809818288652b1ae76807e94d286cb64f1562888390715b27da932"
  ],
  "scripts/measure_analyzer_nes_levels.mjs": [
    "f0b3307cc33f9643fd23fee356a1cf2812395695efbdd8564832b81605648813",
    "31a8a05cbd63a00600344439f30924ea6d18bc14d9179688f9b0b8016714cb6b"
  ]
};

function isAnalyzerCacheQueryRevision(path, bytes, currentHash, expectedHash) {
  if(!Object.hasOwn(analyzerCacheQueryRevisions,path))return false;
  const revision = analyzerCacheQueryRevisions[path];
  if(currentHash!==revision.currentHash)return false;
  const measured = Buffer.from(bytes).toString('utf8').replaceAll(revision.currentImport,revision.measuredImport);
  return hashSource(measured)===expectedHash;
}

/** Retain captured hashes while allowing only the reviewed source-folder move.
 * Reconstruct the original path spellings for these five exact modules and
 * require their complete bytes to match the historical hash. Audio changes,
 * edited measurements and different modules never inherit this exception. */
export function isAnalyzerSourceLayoutRevision(path, bytes, expectedHash) {
  let source = Buffer.from(bytes).toString('utf8');
  switch (path) {
    case 'docs/vgm_analyzer/mixer_defaults.js':
      // The historical measurements used only first-chip IDs.
      source = source.replace("{'pokey:2':'pokey',psg:", "{psg:");
      break;
    case 'scripts/measure_analyzer_nes_levels.mjs':
      source = source.replace("from '../tetorica_src/runtime/nesapusynth.js'", "from '../web/nesapusynth.js'")
        .replace("'tetorica_src/runtime/nesapusynth.js'", "'web/nesapusynth.js'");
      break;
    case 'scripts/calibrate_analyzer_extra_levels.mjs':
      source = source.replace("from '../tetorica_src/cli/render.js'", "from '../cli/render.js'")
        .replace("'tetorica_src/cli/render.js'", "'cli/render.js'");
      break;
    case 'scripts/measure_analyzer_psg_balance.mjs':
      source = source.replace("from '../tetorica_src/cli/render.js'", "from '../cli/render.js'")
        .replace("'tetorica_src/cli/render.js'", "'cli/render.js'");
      break;
    case 'scripts/measure_analyzer_psg_levels.mjs':
      source = source.replace("'tetorica_src/cli/render.js'", "'cli/render.js'");
      break;
    case 'cli/render.js':
      // Remove only the optional YM3438 factory from this exact reviewed body.
      if (hashSource(bytes) === 'ff09eead2df0d9a9bcab13966d1565f3520e6153a7a12891456eb909faa9db7d') source = source
        .replace("import ym3438 from '../../docs/generated/ym3438_wasm.js';\n",'')
        .replace('rf5c164, ym3438, ym2612','rf5c164, ym2612');
      source = source.replaceAll('../../docs/', '../docs/');
      break;
    default: return false;
  }
  return hashSource(source) === expectedHash;
}

/** Application balance for square-wave references; leave composite-chip ratios intact. */
export function buildAnalyzerPsgDefaults(report, referenceGain) {
  const ids = ['psg','ay8910','nesApu'];
  if(report?.schemaVersion!==1||report.passed!==true||report.sampleRate!==44100||
    report.referenceFrequencyHz!==440||report.reference?.id!=='ym2608'||
    report.reference.gain!==referenceGain||!Number.isFinite(referenceGain)||referenceGain<=0||
    !Number.isFinite(report.reference.unityAcRms)||report.reference.unityAcRms<=0||
    !Number.isFinite(report.reference.targetAcRms)||report.reference.targetAcRms<=0||
    Math.abs(report.reference.targetAcRms/(report.reference.unityAcRms*referenceGain)-1)>1e-6||
    JSON.stringify(Object.keys(report.defaults??{}).sort())!==JSON.stringify([...ids].sort())) {
    throw new Error('Incomplete Analyzer PSG balance report');
  }
  const defaults = {};
  for(const id of ids) {
    for(const frequencyHz of [220,440,880]) {
      const references = report.rows?.filter(row=>row.id===id&&row.frequencyHz===frequencyHz&&row.canonical===true);
      if(references?.length!==1||references[0].sampleRate!==44100||
        !Number.isFinite(references[0].rawAcRms)||references[0].rawAcRms<=0) {
        throw new Error('Missing Analyzer PSG reference: '+id+'/'+frequencyHz);
      }
    }
    const reference = report.rows.find(row=>row.id===id&&row.frequencyHz===440&&row.canonical===true);
    const gain = report.defaults[id];
    if(!Number.isFinite(gain)||gain<=0||gain>2||gain!==roundGain(report.reference.targetAcRms/reference.rawAcRms)) {
      throw new Error('Invalid Analyzer PSG gain: '+id);
    }
    defaults[id]=gain;
  }
  return defaults;
}

export function buildAnalyzerMixerDefaults(reports, targetAmplitude) {
  if(reports.length!==inputs.length||!Number.isFinite(targetAmplitude)||targetAmplitude<=0)throw new Error('Missing Analyzer calibration reports');
  const defaults = {};
  for(let index=0;index<inputs.length;index++) {
    const report = reports[index], expected = inputs[index][1];
    if(report.schemaVersion!==1||report.passed!==true||report.targetAmplitude!==targetAmplitude||
      JSON.stringify(Object.keys(report.defaults??{}).sort())!==JSON.stringify([...expected].sort()))throw new Error('Incomplete Analyzer calibration report');
    for(const id of expected) {
      const reference = report.rows?.find(row=>row.id===id&&row.frequencyHz===440&&
        (row.sampleRate??report.sampleRate)===(report.referenceSampleRate??report.sampleRate));
      const gain = report.defaults[id];
      if(!reference||!Number.isFinite(reference.amplitude)||reference.amplitude<=0||
        !Number.isFinite(gain)||gain<=0||gain>2||gain!==Number((targetAmplitude/reference.amplitude).toFixed(6)))throw new Error('Invalid Analyzer calibration gain: '+id);
      defaults[id]=gain;
    }
  }
  return Object.fromEntries(Object.entries(defaults).sort(([a],[b])=>a.localeCompare(b)));
}

/** Measurement records remain tied to the actual renderer, including unity Mixer processing.
 * @param {object[]} reports
 * @param {(path:string)=>Promise<Uint8Array>} [readSource]
 */
export async function verifyAnalyzerCalibrationSources(reports,readSource=path=>readFile(new URL(sourceLocations[path] ?? path,root))) {
  for(const report of reports) {
    const sources = Array.isArray(report.sources) ? report.sources : Object.entries(report.sources??{}).map(([path,record])=>
      typeof record==='string'?{path,sha256:record}:{path,...record});
    if(!sources.length)throw new Error('Missing Analyzer calibration sources');
    await Promise.all(sources.map(async source=>{
      const bytes=await readSource(source.path);
      const currentHash=hashSource(bytes);
      const arcadeRevision = arcadeRoutingRevision[source.path];
      if (arcadeRevision && arcadeRevision[0] === source.sha256 && arcadeRevision.slice(1).includes(currentHash)) return;
      const qsoundRevision = qsoundRoutingRevision[source.path];
      if(qsoundRevision && qsoundRevision[0] === source.sha256 && qsoundRevision[1] === currentHash) return;
      if(currentHash!==source.sha256&&!isAnalyzerCacheQueryRevision(source.path,bytes,currentHash,source.sha256)&&
        !isAnalyzerSourceLayoutRevision(source.path,bytes,source.sha256))
        throw new Error('Analyzer calibration source changed; remeasure: '+source.path);
    }));
  }
}

// Measure the two JS renderers through their actual 44.1 kHz Analyzer Mixer strips.
async function measurePocketAndYmzDefaults(squareTarget, pcmTarget) {
  const defaults = {};
  for (const id of ['t6w28', 'ymz280b']) {
    const pocket = id === 't6w28';
    const header = pocket ? {psgClock:0xc0000000 + 3072000} : {ymz280bClock:16934400};
    const engine = await createPlaybackEngine({header, analyzeCommandUsage:() => new Map()});
    try {
      const mixer = engine.playbackMixer;
      mixer.set(id, {gain:1});
      if (pocket) {
        const period = Math.round(3072000 / (32 * 440));
        engine.writePsg(0x80 | (period & 15));
        engine.writePsg(period >> 4);
        engine.writePsg(0x90);
        engine.getVgmTarget('psg', 1).write(0x90);
      } else {
        const target = engine.vgmTargets.ymz280b;
        const wave = Uint8Array.from({length:32}, (_, i) => Math.round(127 * Math.sin(i * Math.PI / 16)));
        target.loadSampleMemory(wave, 0, wave.length);
        const pitch = Math.round(440 * wave.length * 512 / (header.ymz280bClock / 192)) - 1;
        const write = target.writeRegister;
        write(0xff, 128);
        write(0, pitch & 255);
        write(2, 255);
        write(3, 8);
        write(0x62, wave.length);
        write(0x63, wave.length);
        write(1, 0xd0 | (pitch >> 8));
      }
      engine.processFrames(11025);
      const measure = () => {
        const {left, right} = engine.processFrames(44100);
        if (!left.every((v, i) => v === right[i])) throw Error('Expected centered reference: ' + id);
        if (!pocket) return (Math.max(...left) - Math.min(...left)) / 2;
        const mean = left.reduce((sum, v) => sum + v, 0) / left.length;
        return Math.sqrt(left.reduce((sum, v) => sum + (v - mean) ** 2, 0) / left.length);
      };
      const unity = measure();
      mixer.set(id, {gain:0.5});
      engine.processFrames(11025);
      if (!(unity > 0) || Math.abs(measure() / unity - 0.5) > 0.001) throw Error('Invalid Mixer response: ' + id);
      defaults[id] = roundGain((pocket ? squareTarget : pcmTarget) / unity);
    } finally {
      engine.dispose();
    }
  }
  defaults['ymz280b:2'] = defaults.ymz280b;
  return defaults;
}

export async function generateAnalyzerMixerDefaults({check=false} = {}) {
  const baseline = JSON.parse(await readFile(new URL('docs/issues/playground_chip_levels_01.json',root),'utf8'));
  const reports = await Promise.all(inputs.map(async ([name])=>JSON.parse(await readFile(new URL(name,root),'utf8'))));
  const psgReport = JSON.parse(await readFile(new URL(psgInput,root),'utf8'));
  const referenceGain = baseline.calibration.routes.find(route=>route.kind==='ym2608'&&route.role==='extra').volume;
  const defaults = Object.fromEntries(Object.entries({...buildAnalyzerMixerDefaults(reports,baseline.calibration.targetAmplitude),
    ...buildAnalyzerPsgDefaults(psgReport,referenceGain),
    ...await measureAnalyzerSidLevels(baseline.calibration.targetAmplitude),
    vsu:await measureAnalyzerVsu(baseline.calibration.targetAmplitude),
    spc:await measureAnalyzerSpc(baseline.calibration.targetAmplitude),
    gba:await measureAnalyzerGba(baseline.calibration.targetAmplitude),
    nds:await measureAnalyzerNds(baseline.calibration.targetAmplitude),
    qsound:(await measureAnalyzerQSound(baseline.calibration.targetAmplitude)).gain,
    ...await measurePocketAndYmzDefaults(psgReport.reference.targetAcRms,baseline.calibration.targetAmplitude)}).sort(([a],[b])=>a.localeCompare(b)));
  await verifyAnalyzerCalibrationSources([...reports,psgReport]);
  const output = `// Generated by scripts/generate_analyzer_mixer_defaults.mjs; do not edit gains here.
// Actual Analyzer paths at 44,100 Hz (SPC at 32,000 Hz and SID, GSF and 2SF at 48,000 Hz); the shared preset covers the remaining kinds.
// Generation measures T6W28 with a square wave and YMZ280B and QSound with a PCM sine.
// Peak reference measurements: docs/issues/analyzer_nes_levels_03.json, analyzer_extra_levels_22.json and analyzer_arcade_levels_10.json.
// PSG balance references: docs/issues/analyzer_psg_levels_26.json; runtime listening levels are applied separately.
export const ANALYZER_MIXER_DEFAULTS = Object.freeze(${JSON.stringify(defaults,null,2)});
`;
  const outPath = new URL('docs/vgm_analyzer/mixer_calibration_data.js',root);
  if(check) {
    if(await readFile(outPath,'utf8')!==output)throw new Error('Analyzer Mixer defaults are stale');
  }else await writeFile(outPath,output);
  return defaults;
}

async function main() {
  const args = process.argv.slice(2);
  if(args.some(arg=>arg!=='--check'))throw new Error('Usage: node scripts/generate_analyzer_mixer_defaults.mjs [--check]');
  const defaults = await generateAnalyzerMixerDefaults({check:args.includes('--check')});
  console.log(`${args.includes('--check')?'CHECK PASS':'Generated'}: ${Object.keys(defaults).length} Analyzer-specific reference levels`);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  main().catch(error=>{console.error(error.message);process.exitCode=1;});
}
