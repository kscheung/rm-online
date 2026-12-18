#!/usr/bin/env node
/**
 * Mixamo FBX -> single merged GLB (character mesh + skeleton + all clips).
 *
 * Input folder (default: assets/mixamo/):
 *   character.fbx   Mixamo character, With Skin, T-pose
 *   idle.fbx, run.fbx, ...   one animation per file, Without Skin, In Place
 *                            clip name = file basename (idle, run, ...)
 *
 * Output (default: public/models/hunter.glb):
 *   one GLB with the character mesh/skins and every clip merged in,
 *   ready for THREE.GLTFLoader + AnimationMixer.
 *
 * Conversion: FBX2glTF (fbx2gltf npm package, bundled native binary)
 * converts each FBX to GLB (Mixamo cm -> m, mixamorig: bone names kept),
 * then @gltf-transform copies each clip's channels/samplers into the
 * character document, remapping channel targets by node name.
 *
 * Raw Mixamo FBX must not be redistributed (licence), so the input
 * folder is gitignored. The merged GLB is a game asset and ships.
 */
import { readdir, mkdir, mkdtemp, rm, stat, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const opts = {
    input: path.join(repoRoot, 'assets', 'mixamo'),
    output: path.join(repoRoot, 'public', 'models', 'hunter.glb'),
    character: 'character.fbx',
    lockRootXZ: true,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--input') opts.input = path.resolve(argv[++i]);
    else if (a === '--output') opts.output = path.resolve(argv[++i]);
    else if (a === '--character') opts.character = argv[++i];
    else if (a === '--no-lock-root-xz') opts.lockRootXZ = false;
    else if (a === '--help' || a === '-h') {
      console.log(`Usage: node tools/mixamo-to-glb.mjs [--input DIR] [--output FILE.glb]
       [--character character.fbx] [--no-lock-root-xz]

Defaults: --input assets/mixamo --output public/models/hunter.glb
First run: cd tools && npm install`);
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${a} (try --help)`);
      process.exit(2);
    }
  }
  return opts;
}

async function loadDeps() {
  try {
    const [{ default: convert }, core] = await Promise.all([
      import('fbx2gltf'),
      import('@gltf-transform/core'),
    ]);
    return { convert, NodeIO: core.NodeIO };
  } catch (e) {
    console.error('Missing tool dependencies. Run once:\n  cd tools && npm install');
    console.error(`(${e.message})`);
    process.exit(2);
  }
}

const fmtBytes = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)} MB` : `${(n / 1e3).toFixed(0)} KB`);

/** Clone an accessor (with its array) from a source doc into the target doc. */
function cloneAccessor(targetDoc, src) {
  const buffer = targetDoc.getRoot().listBuffers()[0];
  const dst = targetDoc
    .createAccessor(src.getName())
    .setType(src.getType())
    .setArray(src.getArray().slice())
    .setNormalized(src.getNormalized())
    .setBuffer(buffer);
  return dst;
}

/**
 * Copy one animation from srcDoc into targetDoc under `clipName`,
 * remapping channel targets to target nodes with the same name.
 * Returns stats; throws listing any channel target not found.
 */
function copyClip(targetDoc, nodesByName, srcAnim, clipName, { lockRootXZ }) {
  const anim = targetDoc.createAnimation(clipName);
  const samplerMap = new Map();
  for (const srcSampler of srcAnim.listSamplers()) {
    const sampler = targetDoc
      .createAnimationSampler()
      .setInterpolation(srcSampler.getInterpolation())
      .setInput(cloneAccessor(targetDoc, srcSampler.getInput()))
      .setOutput(cloneAccessor(targetDoc, srcSampler.getOutput()));
    anim.addSampler(sampler);
    samplerMap.set(srcSampler, sampler);
  }

  const missing = [];
  let rootDrift = 0;
  for (const srcChannel of srcAnim.listChannels()) {
    const srcNode = srcChannel.getTargetNode();
    const targetNode = srcNode ? nodesByName.get(srcNode.getName()) : null;
    if (!targetNode) {
      missing.push(srcNode ? srcNode.getName() : '(null)');
      continue;
    }
    const sampler = samplerMap.get(srcChannel.getSampler());

    // In Place clips should not travel, but hips XZ still wanders a
    // little (and a non-In-Place download travels metres). Lock hips
    // XZ to the first keyframe so the game controller owns position;
    // Y (bob/jump/fall) is kept. --no-lock-root-xz disables this.
    const isHips = /(^|:)Hips$/.test(targetNode.getName());
    if (isHips && srcChannel.getTargetPath() === 'translation') {
      const out = sampler.getOutput();
      const arr = out.getArray();
      const x0 = arr[0];
      const z0 = arr[2];
      for (let i = 0; i < arr.length; i += 3) {
        rootDrift = Math.max(rootDrift, Math.hypot(arr[i] - x0, arr[i + 2] - z0));
        if (lockRootXZ) {
          arr[i] = x0;
          arr[i + 2] = z0;
        }
      }
      if (lockRootXZ) out.setArray(arr);
    }

    const channel = targetDoc
      .createAnimationChannel()
      .setTargetNode(targetNode)
      .setTargetPath(srcChannel.getTargetPath())
      .setSampler(sampler);
    anim.addChannel(channel);
  }

  if (missing.length) {
    throw new Error(
      `clip "${clipName}": ${missing.length} channel target(s) not in character skeleton: ` +
        [...new Set(missing)].slice(0, 8).join(', ') +
        '\nWere the clips downloaded for the same character/skeleton?',
    );
  }

  let duration = 0;
  for (const s of anim.listSamplers()) {
    const times = s.getInput().getArray();
    if (times.length) duration = Math.max(duration, times[times.length - 1]);
  }
  return { channels: anim.listChannels().length, duration, rootDrift };
}

/** Character height from mesh POSITION bounds (bind pose, metres). */
function meshHeight(doc) {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      minY = Math.min(minY, pos.getMin([])[1]);
      maxY = Math.max(maxY, pos.getMax([])[1]);
    }
  }
  return { minY, maxY, height: maxY - minY };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { convert, NodeIO } = await loadDeps();
  const io = new NodeIO();

  if (!existsSync(opts.input)) {
    console.error(`Input folder not found: ${opts.input}`);
    console.error('Put character.fbx + animation FBX files there (see tools/README.md).');
    process.exit(2);
  }
  const files = (await readdir(opts.input)).filter((f) => f.toLowerCase().endsWith('.fbx'));
  const characterFile = files.find((f) => f.toLowerCase() === opts.character.toLowerCase());
  if (!characterFile) {
    console.error(`No ${opts.character} in ${opts.input} (found: ${files.join(', ') || 'no .fbx files'})`);
    process.exit(2);
  }
  const clipFiles = files.filter((f) => f !== characterFile).sort();
  if (!clipFiles.length) {
    console.error('No animation FBX files next to the character (expected idle.fbx, run.fbx, ...).');
    process.exit(2);
  }

  const tmp = await mkdtemp(path.join(tmpdir(), 'mixamo-to-glb-'));
  try {
    const toGlb = async (fbxName) => {
      const out = path.join(tmp, fbxName.replace(/\.fbx$/i, '.glb'));
      await convert(path.join(opts.input, fbxName), out, ['--binary']);
      return io.read(out);
    };

    console.log(`Character: ${characterFile}`);
    const doc = await toGlb(characterFile);
    const root = doc.getRoot();

    // Character download should be a T-pose with no clip; drop any
    // baked animation so only the named clips ship.
    for (const anim of root.listAnimations()) {
      console.log(`  dropping baked character animation "${anim.getName()}"`);
      anim.dispose();
    }

    const nodesByName = new Map(root.listNodes().map((n) => [n.getName(), n]));
    const skins = root.listSkins();
    if (!skins.length) {
      console.error('Character has no skin/skeleton. Was it downloaded With Skin?');
      process.exit(2);
    }
    const joints = skins[0].listJoints().length;
    let { minY, height } = meshHeight(doc);
    console.log(
      `  ${root.listMeshes().length} mesh(es), ${skins.length} skin(s), ${joints} joints, ` +
        `height ${height.toFixed(2)} m (feet at y=${minY.toFixed(3)})`,
    );
    if (height > 10) {
      // FBX2glTF normally converts Mixamo cm -> m. If a future export
      // arrives in cm, scale the scene root rather than shipping a
      // 180 m character. Animation translations are in the same unit
      // and live under the root, so they scale with it.
      console.warn('  WARNING: height looks like centimetres; scaling scene root x0.01');
      for (const scene of root.listScenes()) {
        for (const node of scene.listChildren()) {
          const s = node.getScale();
          node.setScale([s[0] * 0.01, s[1] * 0.01, s[2] * 0.01]);
        }
      }
      height *= 0.01;
    }

    const report = [];
    for (const clipFile of clipFiles) {
      const clipName = path.basename(clipFile, path.extname(clipFile));
      const clipDoc = await toGlb(clipFile);
      const srcAnims = clipDoc.getRoot().listAnimations();
      if (!srcAnims.length) {
        console.error(`${clipFile}: no animation inside, skipping`);
        continue;
      }
      if (srcAnims.length > 1) {
        console.warn(`${clipFile}: ${srcAnims.length} animations inside, using the first`);
      }
      const stats = copyClip(doc, nodesByName, srcAnims[0], clipName, opts);
      report.push({ clipName, ...stats });
      console.log(
        `  clip ${clipName.padEnd(8)} ${stats.duration.toFixed(2)}s  ` +
          `${stats.channels} channels  hips XZ drift ${stats.rootDrift.toFixed(3)} m` +
          (opts.lockRootXZ && stats.rootDrift > 0.001 ? ' (locked)' : ''),
      );
      if (!opts.lockRootXZ && stats.rootDrift > 0.5) {
        console.warn(`    WARNING: ${clipName} travels ${stats.rootDrift.toFixed(2)} m — downloaded In Place?`);
      }
    }
    if (!report.length) {
      console.error('No clips merged.');
      process.exit(2);
    }

    await mkdir(path.dirname(opts.output), { recursive: true });
    await io.write(opts.output, doc);
    /* GitHub snapshot pushes are UTF-8 only, so also write a base64
       text copy; the game falls back to it on the live site. */
    await writeFile(opts.output + '.b64',
      (await readFile(opts.output)).toString('base64') + '\n');
    const { size } = await stat(opts.output);
    const shown = opts.output.startsWith(repoRoot)
      ? path.relative(repoRoot, opts.output)
      : opts.output;
    console.log(
      `\nWrote ${shown} (${fmtBytes(size)}): ` +
        `character + ${report.length} clips [${report.map((r) => r.clipName).join(', ')}]`,
    );
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(`\nFailed: ${e.message}`);
  process.exit(1);
});
