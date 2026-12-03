// Deterministic before/after render using the production loader, decoder, paint styling and lighting.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile, access } from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';
import sharp from 'sharp';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), output = join(root, 'artifacts/browser-audit/hero-models');
const models = resolve(root, process.env.HERO_MODEL_CANDIDATES || 'artifacts/hero-models/candidate');
let originals = join(root, 'source-assets/hero-models');
try { await access(originals); } catch { originals = join(root, 'public/images/hero-light-3d/models'); }
const manifest = JSON.parse(await readFile(join(models, 'manifest.json'), 'utf8'));
const exports = {};
vm.runInNewContext(ts.transpileModule(await readFile(join(root, 'src/components/home/heroSlides.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports, require: name => name.endsWith('hero-model-assets.json') ? manifest : {} });
const configs = Object.fromEntries(['mercedes', 'bentley', 'rolls', 'porsche'].map((name, i) => [name, exports.heroSlides[i].car]));
const source = await readFile(join(root, 'src/components/home/HeroCar3D.tsx'), 'utf8');
const styling = ts.transpileModule(source.slice(source.indexOf('function isPaintMaterial'), source.indexOf('function setSceneEnvironment')), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#f7f5ef;color:#183b56;font:16px sans-serif}header{padding:10px;text-align:center}main{display:flex}main>div{width:50%;text-align:center}canvas{display:block;width:100%}p{margin:8px}</style><header id="title"></header><main><div><p>Original</p><div id="original"></div></div><div><p>Optimized</p><div id="optimized"></div></div></main>
<script type="importmap">{"imports":{"three":"/vendor/build/three.module.js","three/addons/":"/vendor/examples/jsm/"}}</script><script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
const FRONT_ANGLE=-Math.atan2(9,2), TURN_RADIANS=THREE.MathUtils.degToRad(65);
${styling}
const config=${JSON.stringify(configs)}, assets=${JSON.stringify(manifest)}, name=new URLSearchParams(location.search).get('car');
document.getElementById('title').textContent=config[name].modelLabel;
window.auditReady=false; const renderers=[], wrappers=[], scenes=[], cameras=[];
window.setAngle=angle=>{for(let i=0;i<2;i++){wrappers[i].rotation.y=FRONT_ANGLE+angle;renderers[i].render(scenes[i],cameras[i]);renderers[i].getContext().finish();}return renderers.map(renderer=>({...renderer.info.render,geometries:renderer.info.memory.geometries,textures:renderer.info.memory.textures}));};
try {
const hdr=await new RGBELoader().loadAsync('/studio.hdr');
for(const side of ['original','optimized']){
 const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});renderer.setSize(640,420);renderer.setPixelRatio(1);renderer.setClearColor(0xffffff,0);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=.95;
 document.getElementById(side).appendChild(renderer.domElement);
 const scene=new THREE.Scene(),pmrem=new THREE.PMREMGenerator(renderer);scene.environment=pmrem.fromEquirectangular(hdr).texture;scene.environmentIntensity=.85;
 scene.add(new THREE.HemisphereLight(0xdbe7ff,0x745139,.55));const key=new THREE.DirectionalLight(0xffeddd,1.6);key.position.set(3,7,5);scene.add(key);const fill=new THREE.DirectionalLight(0xc8d9ff,.8);fill.position.set(-5,3,-4);scene.add(fill);
 const camera=new THREE.PerspectiveCamera(34,640/420,.1,100);camera.position.set(2,2.6,9);camera.lookAt(0,.65,0);camera.updateProjectionMatrix();
 const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);const path=side==='original'?'/source/'+name+'-hq.glb':'/candidate/'+assets[name].path.split('/').pop();
 const gltf=await loader.loadAsync(path),prepared=prepareModel(gltf.scene,config[name]);scene.add(prepared.wrapper);wrappers.push(prepared.wrapper);renderers.push(renderer);scenes.push(scene);cameras.push(camera);pmrem.dispose();
}
window.setAngle(0);window.auditReady=true;
}catch(error){window.auditError=String(error);console.error(error);}
</script>`;
const mime = { '.js': 'application/javascript', '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream' };
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/') { response.setHeader('content-type', 'text/html'); return response.end(html); }
    let path;
    if (url.pathname.startsWith('/vendor/')) { const base = join(root, 'node_modules/three'); path = resolve(base, decodeURIComponent(url.pathname.slice(8))); assert(path.startsWith(base + sep)); }
    else if (url.pathname.startsWith('/source/')) path = join(originals, basename(url.pathname));
    else if (url.pathname.startsWith('/candidate/')) path = join(models, basename(url.pathname));
    else if (url.pathname === '/studio.hdr') path = join(root, 'public/images/hero-light-3d/assets/studio.hdr');
    else { response.statusCode = 404; return response.end(); }
    response.setHeader('content-type', mime['.' + path.split('.').pop()] || 'application/octet-stream'); response.end(await readFile(path));
  } catch (error) { response.statusCode = 500; response.end(String(error)); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--enable-unsafe-swiftshader'] });
const results = [];
await mkdir(output, { recursive: true });
try {
  for (const name of Object.keys(configs)) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 480 }, deviceScaleFactor: 1 });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/?car=${name}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.auditReady || window.auditError, null, { timeout: 180000 });
    assert.equal(await page.evaluate(() => window.auditError), undefined);
    for (const [label, angle] of [['left', -Math.PI * 65 / 180], ['front', 0], ['right', Math.PI * 65 / 180]]) {
      const render = await page.evaluate(angle => window.setAngle(angle), angle);
      const a = await sharp(await page.locator('canvas').nth(0).screenshot()).ensureAlpha().raw().toBuffer();
      const b = await sharp(await page.locator('canvas').nth(1).screenshot()).ensureAlpha().raw().toBuffer();
      let difference = 0; for (let i = 0; i < a.length; i++) difference += Math.abs(a[i] - b[i]);
      const meanPixelDifference = difference / a.length;
      await page.screenshot({ path: join(output, `${name}-${label}.png`) });
      results.push({ name, label, meanPixelDifference, render, errors });
      assert(meanPixelDifference < 4, `${name}/${label}: unexpected visible change (${meanPixelDifference.toFixed(2)}/255)`);
      assert(render[1].triangles < render[0].triangles, 'Rendered geometry must also be reduced.');
      console.log(`PASS ${name}/${label}: rendered ${render[0].triangles} -> ${render[1].triangles} triangles; pixel difference ${meanPixelDifference.toFixed(3)}/255`);
    }
    assert.deepEqual(errors, []); await page.close();
  }
} finally { await writeFile(join(output, 'results.json'), JSON.stringify(results, null, 2)); await browser.close(); await new Promise(resolve => server.close(resolve)); }
