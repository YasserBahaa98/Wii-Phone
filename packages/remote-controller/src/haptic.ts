// A short buzz. Android: the Vibration API. iPhone Safari has no Vibration API, but since iOS 18
// toggling a native switch control (<input type="checkbox" switch>) plays a system haptic tick,
// so we keep a hidden one and click its label. Silently does nothing where neither works.
let label: HTMLLabelElement | undefined;

function iosSwitch(): HTMLLabelElement {
  if (label) return label;
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  input.id = 'wii-phone-haptic';
  label = document.createElement('label');
  label.htmlFor = input.id;
  label.setAttribute('aria-hidden', 'true');
  label.style.cssText = 'position:fixed;left:-100px;top:-100px;width:1px;height:1px;opacity:0;pointer-events:none';
  label.append(input);
  document.body.append(label);
  return label;
}

/** Buzz for about `ms` milliseconds (iPhone: one fixed-length tick; longer asks give two). */
export function buzz(ms = 20) {
  try {
    if (typeof navigator.vibrate === 'function' && navigator.vibrate(ms)) return;
  } catch {}
  try {
    const l = iosSwitch();
    l.click();
    if (ms >= 60) setTimeout(() => l.click(), 70);
  } catch {}
}
