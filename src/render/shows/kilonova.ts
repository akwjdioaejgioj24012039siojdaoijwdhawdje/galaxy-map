import { AdditiveBlending, Color, ConeGeometry, DoubleSide, Group, Mesh, Scene, ShaderMaterial, Vector3 } from 'three';
import { apart, loudness, MEET_S, pitch, turned } from '../../core/collision';
import { StarGlow } from '../localSky';
import { Nebula, NebulaPass } from '../nebula';
import { BEAM_F, BEAM_V } from '../objectView';
import type { MakeShow } from '../showView';

const HOT = new Color(0.66, 0.82, 1);
const BLUE = new Color(0.45, 0.68, 1);
const GOLD = new Color(1, 0.62, 0.24);
const RED = new Color(0.95, 0.2, 0.1);
const ease = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};

/** Two neutron stars merging, as seen on 17 August 2017. */
export const kilonovaShow: MakeShow = (sky, renderer, camera) => {
  const scene = new Scene();
  scene.background = sky;
  const stars = [new StarGlow(HOT, 0.5, 1.7), new StarGlow(HOT, 0.47, 1.6)];
  const flash = new StarGlow(new Color(1, 1, 1), 0.01, 1);
  const cloud = new Nebula({ pos: [0, 0, -1], radiusPc: 1, look: { shape: 'blast', inner: [1, 1, 1], outer: [1, 1, 1] } }, 41);
  cloud.mesh.position.set(0, 0, 0);
  const pass = new NebulaPass();
  const jets = new Group();
  const beam = new ConeGeometry(1.1, 1, 48, 24, true);
  const jetMat = new ShaderMaterial({ vertexShader: BEAM_V, fragmentShader: BEAM_F, uniforms: { uColor: { value: new Color() } }, side: DoubleSide, transparent: true, depthWrite: false, blending: AdditiveBlending });
  for (const s of [1, -1]) {
    const m = new Mesh(beam, jetMat);
    m.rotation.x = s > 0 ? Math.PI : 0;
    m.userData.s = s;
    jets.add(m);
  }
  scene.add(...stars.map((s) => s.group), cloud.mesh, pass.quad, jets, flash.group);
  const inner = new Color();
  const outer = new Color();
  const tint = new Color();
  return {
    name: 'Neutron stars merging', seconds: 46, scene, from: new Vector3(-0.2, -0.3, -1), bangs: [MEET_S],
    distance: (t) => 17 - 6 * ease((t - 6) / 15) + 20 * ease((t - MEET_S) / 20),
    facts: [
      { label: 'Before', value: '1.5 and 1.3 Suns', gen: false },
      { label: 'Each is', value: 'about 24 km wide', gen: false },
      { label: 'Distance', value: '130 million light-years', gen: false },
      { label: 'Seen on', value: '17 August 2017', gen: false },
    ],
    stages: [
      { at: 0, title: 'Two dead stars', text: 'Both are what was left when a heavy star exploded: more matter than the Sun, squeezed into a ball the size of a city. A teaspoon of it weighs billions of tonnes.' },
      { at: 9, title: 'Spiralling in', text: 'They’ve been circling for billions of years, slowly losing energy to waves in space. LIGO heard the last 100 seconds of this pair.' },
      { at: 18, title: 'Pulled out of shape', text: 'Each one’s gravity stretches the other, until they start to tear.' },
      { at: MEET_S, title: 'They crash', text: 'Two beams of matter shoot out at almost the speed of light. A telescope in space saw their flash of gamma rays 1.7 seconds after the waves arrived.' },
      { at: 28, title: 'A cloud of new metal', text: 'What was thrown out is making gold, platinum and uranium as it flies apart, probably several times the weight of the Earth in gold alone. Its glow starts out blue.' },
      { at: 36, title: 'Red, and gone', text: 'Within days the glow turned red and faded. What was left probably fell in on itself and became a black hole. Much of the gold on Earth probably comes from a crash like this.' },
    ],
    notes: ['The masses, times and distances are the measured ones. The sky behind them is our own galaxy’s, not theirs, and the shape of the cloud is invented.'],
    tone: (t) => ({ hz: pitch(t, 14), gain: 0.55 * (t < MEET_S ? loudness(t) : 0) * Math.min(1, t / 2) }),
    frame(t, time) {
      const d = apart(t) * 0.8;
      const a = turned(t);
      const met = t - MEET_S;
      const pull = ease((3.2 - d) / 1.8) * 0.45;
      stars.forEach((s, i) => {
        const side = i ? -0.53 : 0.47;
        s.group.visible = met < 0.1;
        s.group.position.set(Math.cos(a) * d * side, 0, -Math.sin(a) * d * side);
        s.group.rotation.y = a;
        s.group.scale.set(1 + pull, 1 - pull * 0.35, 1 - pull * 0.3);
        s.update(time);
      });
      const f = met < 0 ? 0 : Math.exp(-met * 1.1);
      flash.group.visible = f > 0.004;
      flash.set(tint.setRGB(1, 1, 1).multiplyScalar(Math.min(1.6, f * 2.4)), 0.01, 5 + 13 * f);
      const j = met < 0 ? 0 : ease(met / 0.6) * (1 - ease((met - 7) / 8));
      jets.visible = j > 0.01;
      (jetMat.uniforms.uColor.value as Color).setRGB(0.75, 0.86, 1).multiplyScalar(1.05 * j);
      for (const m of jets.children) {
        const long = 3 + 34 * ease(met / 9);
        m.scale.set(1 + 0.06 * long, long, 1 + 0.06 * long);
        m.position.y = (long / 2 + 0.25) * (m.userData.s as number);
      }
      const age = Math.max(0, met);
      const red = ease((age - 5) / 9);
      inner.copy(BLUE).lerp(GOLD, ease((age - 3) / 7)).lerp(RED, 0.5 * red);
      outer.copy(BLUE).lerp(RED, ease((age - 1.5) / 8));
      const glow = met < 0 ? 0 : (0.5 + 2.2 * Math.exp(-age * 0.45)) * (1 - 0.93 * ease((age - 11) / 11));
      cloud.become(0.4 + 11 * (1 - Math.exp(-age / 9)), Math.min(0.62, age / 34), glow, inner, outer);
      cloud.update(camera, renderer.domElement.height);
      cloud.mesh.visible &&= glow > 0.01;
      pass.sort([cloud]);
      pass.quad.visible &&= glow > 0.01;
      pass.render(renderer, camera);
      renderer.render(scene, camera);
    },
    dispose() {
      for (const s of [...stars, flash]) s.dispose();
      cloud.dispose();
      pass.dispose();
      beam.dispose();
      jetMat.dispose();
      scene.clear();
    },
  };
};
