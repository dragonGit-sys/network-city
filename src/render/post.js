import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/**
 * Rantai post-processing: render → GTAO (opsional) → bloom → output
 * (tone mapping + sRGB). Dibangun ulang saat kamera atau kualitas berganti
 * karena GTAO mengunci jenis kamera di shader-nya.
 */
export function createPost(renderer, scene, camera, { ao = true, bloom = true } = {}) {
  const size = renderer.getSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType,
    samples: 4,
  });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));

  let gtao = null;
  if (ao) {
    // AO dihitung setengah resolusi: sudut gedung dan kaki pohon tetap gelap
    // tapi biayanya jauh lebih murah.
    gtao = new GTAOPass(scene, camera, Math.max(1, size.x >> 1), Math.max(1, size.y >> 1));
    gtao.output = GTAOPass.OUTPUT.Default;
    gtao.blendIntensity = 0.85;
    gtao.updateGtaoMaterial({ radius: 7, distanceExponent: 1.6, thickness: 6, scale: 1.2, samples: 12, screenSpaceRadius: false });
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    composer.addPass(gtao);
  }

  let bloomPass = null;
  if (bloom) {
    // Ambang tinggi: hanya kabel fiber, lampu jendela malam dan matahari yang berpendar.
    bloomPass = new UnrealBloomPass(new THREE.Vector2(size.x >> 1, size.y >> 1), 0.32, 0.55, 0.92);
    composer.addPass(bloomPass);
  }

  composer.addPass(new OutputPass());

  return {
    composer,
    render(dt) {
      composer.render(dt);
    },
    setSize(w, h, pixelRatio) {
      composer.setPixelRatio(pixelRatio);
      composer.setSize(w, h);
      gtao?.setSize(Math.max(1, (w * pixelRatio) >> 1), Math.max(1, (h * pixelRatio) >> 1));
    },
    setBloom(strength) {
      if (bloomPass) bloomPass.strength = strength;
    },
    dispose() {
      composer.passes.forEach((pass) => pass.dispose?.());
      composer.dispose();
      target.dispose();
    },
  };
}
