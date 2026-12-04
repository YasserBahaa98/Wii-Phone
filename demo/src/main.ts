// 3x2 split screen, one cube per phone. Each cube turns with its phone.
import * as THREE from 'three';
import { ThreeRemote, SLOT_COLORS } from 'remote-three';

// The 3-line integration: create the remote, show the join card, read players each frame.
const remote = new ThreeRemote({
  server: import.meta.env.VITE_SERVER ?? 'ws://localhost:8787',
  controller: import.meta.env.VITE_CONTROLLER ?? 'http://localhost:5174/',
});
document.getElementById('join')!.append(remote.qr());

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(devicePixelRatio);
renderer.setScissorTest(true);
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xffffff, 0x333333, 2.5));

const views = SLOT_COLORS.map((color, i) => {
  const cube = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 0.3), new THREE.MeshStandardMaterial({ color }));
  cube.position.x = i * 10; // far apart, so each camera sees only its own cube
  scene.add(cube);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 50);
  camera.position.set(i * 10, 0, 5);
  const hud = document.createElement('div');
  hud.className = 'hud';
  // Top or bottom edge of each cell, so the join card in the middle never covers it.
  Object.assign(hud.style, { left: `${(i % 3) * 33.333}%` }, i % 3 === 2 && { textAlign: 'right' }, i < 3 ? { top: '0' } : { bottom: '0', alignContent: 'end' });
  document.body.append(hud);
  return { cube, camera, hud };
});

renderer.setAnimationLoop(() => {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  renderer.domElement.style.cssText = `width:${w}px;height:${h}px`;
  views.forEach(({ cube, camera, hud }, i) => {
    const p = remote.players[i];
    remote.quaternion(i + 1, cube.quaternion);
    (cube.material as THREE.MeshStandardMaterial).opacity = p?.connected ? 1 : 0.25;
    (cube.material as THREE.MeshStandardMaterial).transparent = !p?.connected;

    hud.textContent = !p
      ? `P${i + 1}  scan to join`
      : `P${i + 1}  ${p.connected ? p.path : 'left'}  ${Number.isNaN(p.rtt) ? '…' : p.rtt + ' ms'}\n` +
        `steer ${p.steer >= 0 ? '+' : ''}${p.steer.toFixed(2)}  ${[p.gas && 'GAS', p.brake && 'BRAKE', p.action && 'ACTION', p.drift && 'DRIFT', p.item && 'ITEM'].filter(Boolean).join(' ')}`;

    const x = (i % 3) * (w / 3), y = i < 3 ? h / 2 : 0; // 3x2 grid; WebGL y is bottom-up
    renderer.setViewport(x, y, w / 3, h / 2);
    renderer.setScissor(x, y, w / 3, h / 2);
    camera.aspect = (w / 3) / (h / 2);
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  });
});

remote.onpress = (p, button) => console.log(`P${p.slot} pressed ${button}`);
