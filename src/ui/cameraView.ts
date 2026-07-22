// Left column: mirrored webcam view, landmark overlay, and the performance HUD
// (per-hand labels, active mode/voicing, detected pitch, output level, and a
// state banner that communicates what the app currently sees/hears/outputs).

import { el } from './widgets.ts';
import type { Store } from '../state/store.ts';
import type { Controller } from '../controller.ts';
import type { HandsAnalysis, HandAnalysis } from '../gesture/recognizer.ts';
import { AUDIO_MODE_LABELS } from '../types.ts';
import { deriveAppState } from './appState.ts';

// MediaPipe hand skeleton connections.
const CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export interface CameraViewHandle {
  root: HTMLElement;
  video: HTMLVideoElement;
  refresh: () => void;
}

export function cameraView(store: Store, controller: Controller): CameraViewHandle {
  const video = el('video', { class: 'cam-video', autoplay: true, muted: true, playsInline: true }) as HTMLVideoElement;
  video.setAttribute('playsinline', '');
  const canvas = el('canvas', { class: 'cam-overlay' }) as HTMLCanvasElement;
  const ctx = canvas.getContext('2d');

  // HUD elements
  const leftHud = handHud('Left hand', 'effects');
  const rightHud = handHud('Right hand', 'voicing');

  const modeReadout = el('div', { class: 'readout mode-readout' }, [
    el('span', { class: 'readout-label' }, ['Mode']),
    el('span', { class: 'readout-value', id: 'ro-mode' }, ['—']),
  ]);
  const voicingReadout = el('div', { class: 'readout voicing-readout' }, [
    el('span', { class: 'readout-label' }, ['Voicing']),
    el('span', { class: 'readout-value', id: 'ro-voicing' }, ['—']),
  ]);
  const pitchReadout = el('div', { class: 'readout' }, [
    el('span', { class: 'readout-label' }, ['Input pitch']),
    el('span', { class: 'readout-value', id: 'ro-pitch' }, ['—']),
  ]);
  const outReadout = el('div', { class: 'readout' }, [
    el('span', { class: 'readout-label' }, ['Output']),
    el('div', { class: 'mini-meter' }, [el('div', { class: 'mini-meter-fill', id: 'ro-out' })]),
  ]);

  const banner = el('div', { class: 'cam-banner hidden', role: 'status' }, [
    el('div', { class: 'banner-title', id: 'banner-title' }, ['']),
    el('div', { class: 'banner-msg', id: 'banner-msg' }, ['']),
  ]);

  const topHud = el('div', { class: 'cam-hud-top' }, [leftHud.root, rightHud.root]);
  const bottomHud = el('div', { class: 'cam-hud-bottom' }, [
    modeReadout,
    voicingReadout,
    pitchReadout,
    outReadout,
  ]);

  const stage = el('div', { class: 'cam-stage' }, [video, canvas, topHud, bottomHud, banner]);
  const root = el('div', { class: 'cam-column' }, [
    stage,
    el('p', { class: 'privacy-note' }, [
      '🔒 Video and audio are processed entirely on your device. No camera image or microphone recording is ever stored or uploaded.',
    ]),
  ]);

  function resize(): void {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  function draw(hands: HandsAnalysis): void {
    if (!ctx) return;
    resize();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (store.config.ui.showLandmarks) {
      if (hands.left) drawHand(ctx, canvas, hands.left, '#38bdf8');
      if (hands.right) drawHand(ctx, canvas, hands.right, '#f472b6');
    }
  }

  controller.setOverlayDrawer(draw);

  function refresh(): void {
    const s = store.status;
    leftHud.update(s.left, AUDIO_MODE_LABELS[s.activeMode]);
    rightHud.update(s.right, `Voicing ${s.activeVoicing}`);

    (modeReadout.querySelector('#ro-mode') as HTMLElement).textContent = AUDIO_MODE_LABELS[s.activeMode];
    const v = store.config.voicings[s.activeVoicing - 1];
    const roMode = modeReadout.querySelector('#ro-mode') as HTMLElement;
    roMode.style.color = s.activeMode === 'mute' ? '#f87171' : '';
    (voicingReadout.querySelector('#ro-voicing') as HTMLElement).textContent = v ? `${s.activeVoicing} · ${v.name}` : String(s.activeVoicing);
    voicingReadout.style.setProperty('--vc', v?.color ?? '#888');
    (pitchReadout.querySelector('#ro-pitch') as HTMLElement).textContent =
      s.detectedPitchHz && s.detectedPitchNote
        ? `${s.detectedPitchNote} · ${s.detectedPitchHz.toFixed(1)} Hz${s.pitchVoiced ? '' : ' (held)'}`
        : '—';
    const outFill = outReadout.querySelector('#ro-out') as HTMLElement;
    outFill.style.width = `${Math.round(s.outputLevel * 100)}%`;
    outFill.classList.toggle('clip', s.clipping);

    // State banner
    const st = deriveAppState(s, store.config);
    if (st.banner) {
      banner.classList.remove('hidden');
      banner.dataset.sev = st.severity;
      (banner.querySelector('#banner-title') as HTMLElement).textContent = st.title;
      (banner.querySelector('#banner-msg') as HTMLElement).textContent = st.message;
    } else {
      banner.classList.add('hidden');
    }
  }

  return { root, video, refresh };
}

function handHud(title: string, role: string): {
  root: HTMLElement;
  update: (h: import('../types.ts').HandStatus, activeText: string) => void;
} {
  const gestureEl = el('span', { class: 'hud-gesture' }, ['—']);
  const confFill = el('div', { class: 'conf-fill' });
  const candFill = el('div', { class: 'cand-fill' });
  const activeEl = el('span', { class: 'hud-active' }, ['—']);
  const dot = el('span', { class: 'hud-dot' });
  const root = el('div', { class: 'hand-hud', dataset: { role } }, [
    el('div', { class: 'hud-row' }, [dot, el('span', { class: 'hud-title' }, [title])]),
    gestureEl,
    el('div', { class: 'conf-bar' }, [confFill]),
    el('div', { class: 'cand-bar' }, [candFill]),
    activeEl,
  ]);
  return {
    root,
    update: (h, activeText) => {
      dot.classList.toggle('present', h.present);
      gestureEl.textContent = h.present ? prettyGesture(h.gesture) : 'not detected';
      confFill.style.width = `${Math.round(h.confidence * 100)}%`;
      confFill.classList.toggle('low', h.confidence < 0.6);
      candFill.style.width = `${Math.round(h.candidateProgress * 100)}%`;
      activeEl.textContent = activeText;
    },
  };
}

function prettyGesture(g: string): string {
  const map: Record<string, string> = {
    fist: '✊ Fist → Mute',
    five: '🖐 Five → Vocoder+Reverb',
    'four-thumb-tuck': 'four fingers → Vocoder',
    'thumb-only': '👍 Thumb → Mic+Reverb',
    one: '☝ 1 → Voicing 1',
    two: '✌ 2 → Voicing 2',
    three: '3 → Voicing 3',
    four: '4 → Voicing 4',
    unknown: 'unrecognised',
    none: '—',
  };
  return map[g] ?? g;
}

function drawHand(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  hand: HandAnalysis,
  color: string,
): void {
  const W = canvas.width;
  const H = canvas.height;
  // The preview is mirrored (CSS scaleX(-1)); mirror landmark x to match.
  const px = (x: number) => (1 - x) * W;
  const py = (y: number) => y * H;
  const lm = hand.landmarks;
  if (lm.length < 21) return;

  ctx.lineWidth = 3;
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.75;
  for (const [a, b] of CONNECTIONS) {
    ctx.beginPath();
    ctx.moveTo(px(lm[a].x), py(lm[a].y));
    ctx.lineTo(px(lm[b].x), py(lm[b].y));
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  for (const p of lm) {
    ctx.beginPath();
    ctx.arc(px(p.x), py(p.y), 4, 0, Math.PI * 2);
    ctx.fill();
  }
  // Label near the wrist.
  const wx = px(lm[0].x);
  const wy = py(lm[0].y);
  ctx.font = '600 14px system-ui, sans-serif';
  const label = hand.role === 'left' ? 'LEFT' : 'RIGHT';
  const tw = ctx.measureText(label).width;
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(wx - tw / 2 - 6, wy + 8, tw + 12, 20);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.fillText(label, wx, wy + 22);
  ctx.textAlign = 'start';
}
