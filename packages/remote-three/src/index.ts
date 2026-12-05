import * as THREE from 'three';
import QRCode from 'qrcode';
import { Host } from 'remote-core';

export { SLOT_COLORS, type Player, type Path, type HostOptions, type Button, type Layout, type LayoutButton, type Synth } from 'remote-core';

export class ThreeRemote extends Host {
  /**
   * Player `slot`'s phone rotation since its last recenter, as a THREE.Quaternion.
   * Axes match a default three.js camera: x right, y up, z towards you.
   */
  quaternion(slot: number, target = new THREE.Quaternion()): THREE.Quaternion {
    const p = this.players[slot - 1];
    return p ? target.fromArray(p.quaternion) : target.identity();
  }

  /** A join card: QR code + room code. The QR is also a link, handy for testing in a desktop tab. */
  qr(): HTMLElement {
    const card = document.createElement('a');
    card.href = this.joinUrl;
    card.target = '_blank';
    card.style.cssText = 'display:inline-flex;flex-direction:column;align-items:center;gap:6px;padding:10px;background:#fff;color:#111;border-radius:12px;font:700 22px system-ui;text-decoration:none;letter-spacing:4px';
    const img = new Image(180, 180);
    img.alt = 'Scan to join';
    QRCode.toDataURL(this.joinUrl, { margin: 1, width: 360 }).then((u) => (img.src = u));
    card.append(img, this.room);
    return card;
  }
}
