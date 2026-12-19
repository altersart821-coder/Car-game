import * as THREE from 'three';

export function createAsphaltTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Crisp high-contrast slate asphalt with subtle tire lanes
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle sunlit tire lanes
  const trackGradL = ctx.createLinearGradient(70, 0, 190, 0);
  trackGradL.addColorStop(0, 'rgba(30,41,59,0)');
  trackGradL.addColorStop(0.5, 'rgba(15,23,42,0.34)');
  trackGradL.addColorStop(1, 'rgba(30,41,59,0)');
  ctx.fillStyle = trackGradL;
  ctx.fillRect(70, 0, 120, 512);

  const trackGradR = ctx.createLinearGradient(322, 0, 442, 0);
  trackGradR.addColorStop(0, 'rgba(30,41,59,0)');
  trackGradR.addColorStop(0.5, 'rgba(15,23,42,0.34)');
  trackGradR.addColorStop(1, 'rgba(30,41,59,0)');
  ctx.fillStyle = trackGradR;
  ctx.fillRect(322, 0, 120, 512);

  // Fine sunlit road aggregate
  for (let i = 0; i < 8500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 58 + Math.floor(Math.random() * 40);
    ctx.fillStyle = `rgba(${v}, ${v + 8}, ${v + 18}, 0.45)`;
    ctx.fillRect(x, y, 1.6, 1.6);
  }

  // Bright golden highway divider stripes
  ctx.fillStyle = '#facc15';
  ctx.fillRect(247, 20, 6, 196);
  ctx.fillRect(259, 20, 6, 196);
  ctx.fillRect(247, 276, 6, 196);
  ctx.fillRect(259, 276, 6, 196);

  // Crisp bright white shoulder lines
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.fillRect(14, 0, 9, 512);
  ctx.fillRect(489, 0, 9, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createAsphaltBumpTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6000; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const v = 96 + Math.floor(Math.random() * 75);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createGrassTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  // Rich sunlit emerald lawn base
  ctx.fillStyle = '#3b9b42';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const g = 128 + Math.floor(Math.random() * 72);
    ctx.fillStyle = `rgba(${Math.floor(g * 0.4)}, ${g}, ${Math.floor(g * 0.42)}, 0.55)`;
    ctx.fillRect(x, y, 2, 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createSandTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f5de9e';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 8) {
    ctx.fillStyle = 'rgba(217, 179, 108, 0.16)';
    ctx.fillRect(0, y, 256, 3);
  }
  for (let i = 0; i < 3800; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const v = 210 + Math.floor(Math.random() * 40);
    ctx.fillStyle = `rgba(${v}, ${Math.floor(v * 0.9)}, ${Math.floor(v * 0.66)}, 0.45)`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createWaterNormalTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(256, 256);

  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = (x / 256) * Math.PI * 2;
      const v = (y / 256) * Math.PI * 2;
      const dx =
        Math.cos(u * 4 + v * 2) * 0.45 +
        Math.cos(u * 9 - v * 5) * 0.25 +
        Math.sin(u * 14 + v * 11) * 0.12;
      const dy =
        Math.sin(v * 5 - u * 2) * 0.45 +
        Math.sin(v * 10 + u * 6) * 0.25 +
        Math.cos(v * 15 - u * 9) * 0.12;
      const idx = (y * 256 + x) * 4;
      img.data[idx] = Math.floor((dx * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.floor((dy * 0.5 + 0.5) * 255);
      img.data[idx + 2] = 240;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 18);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createSkyscraperFacadeTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Sleek steel-slate skyscraper mullion frame
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, 512, 512);

  const cols = 10;
  const rows = 24;
  const cellW = 512 / cols;
  const cellH = 512 / rows;

  for (let r = 0; r < rows; r++) {
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, r * cellH, 512, 3);

    for (let c = 0; c < cols; c++) {
      const rand = Math.random();
      const grad = ctx.createLinearGradient(0, r * cellH + 4, 0, (r + 1) * cellH - 3);
      if (rand > 0.42) {
        // Sky-reflecting sunlit curtain wall
        grad.addColorStop(0, '#bae6fd');
        grad.addColorStop(1, '#0284c7');
      } else if (rand > 0.16) {
        grad.addColorStop(0, '#7dd3fc');
        grad.addColorStop(1, '#1d4ed8');
      } else {
        grad.addColorStop(0, '#fef3c7');
        grad.addColorStop(1, '#38bdf8');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(c * cellW + 4, r * cellH + 4, cellW - 8, cellH - 7);

      // Sunlit glass highlight reflection
      ctx.fillStyle = 'rgba(255,255,255,0.34)';
      ctx.fillRect(c * cellW + 5, r * cellH + 5, 4, cellH - 9);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createPlazaTileTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Bright sunlit travertine / granite boulevard stone
  ctx.fillStyle = '#dbe4ee';
  ctx.fillRect(0, 0, 512, 512);

  const step = 64;
  for (let gx = 0; gx < 8; gx++) {
    for (let gy = 0; gy < 8; gy++) {
      const tone = (gx + gy) % 2 === 0 ? 226 : 210;
      ctx.fillStyle = `rgb(${tone}, ${tone + 4}, ${tone + 10})`;
      ctx.fillRect(gx * step + 1, gy * step + 1, step - 2, step - 2);
    }
  }

  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(100,116,139,0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.38)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 512; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createShowroomFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Luxury polished white Carrara marble with delicate warm gold veins
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 512, 512);

  const step = 64;
  for (let gx = 0; gx < 8; gx++) {
    for (let gy = 0; gy < 8; gy++) {
      ctx.fillStyle = (gx + gy) % 2 === 0 ? '#ffffff' : '#f1f5f9';
      ctx.fillRect(gx * step, gy * step, step, step);
    }
  }

  // Subtle marble veining
  ctx.strokeStyle = 'rgba(217, 179, 108, 0.2)';
  ctx.lineWidth = 1.4;
  for (let v = 0; v < 18; v++) {
    const sx = (v * 97) % 512;
    const sy = (v * 53) % 512;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.bezierCurveTo(sx + 40, sy + 24, sx + 80, sy - 18, sx + 120, sy + 36);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 512; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.48)');
  grad.addColorStop(0.6, 'rgba(0, 0, 0, 0.18)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSmokePuffTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(241, 245, 249, 0.78)');
  grad.addColorStop(0.55, 'rgba(226, 232, 240, 0.35)');
  grad.addColorStop(1, 'rgba(226, 232, 240, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function configureCrispTextTexture(tex: THREE.CanvasTexture): THREE.CanvasTexture {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export function createNameTagTexture(name: string, accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 168;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 768, 168);
  ctx.fillStyle = 'rgba(7, 12, 24, 0.92)';
  ctx.beginPath();
  ctx.roundRect(44, 28, 680, 112, 24);
  ctx.fill();

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 5;
  ctx.stroke();

  // Online presence indicator dot
  ctx.fillStyle = '#34d399';
  ctx.beginPath();
  ctx.arc(98, 84, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ecfdf5';
  ctx.beginPath();
  ctx.arc(98, 84, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 48px "Plus Jakarta Sans", Inter, system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 7;
  ctx.fillText(name.slice(0, 20), 412, 86, 540);

  return configureCrispTextTexture(new THREE.CanvasTexture(canvas));
}

export function createChatBubbleTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 1024, 320);

  const clean = text.trim().replace(/\s+/g, ' ').slice(0, 72);
  ctx.font = '800 52px "Plus Jakarta Sans", Inter, system-ui, -apple-system, sans-serif';

  // Wrap across at most 2 lines inside 860px width
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= 860) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (ctx.measureText(word).width > 860) {
        current = word.slice(0, 24);
      } else {
        current = word;
      }
      if (lines.length >= 2) break;
    }
  }
  if (current && lines.length < 2) {
    lines.push(current);
  }
  if (lines.length === 0) {
    lines.push(clean.slice(0, 26));
  }

  const lineHeight = 68;
  const maxTextW = Math.max(...lines.map((l) => ctx.measureText(l).width), 192);
  const bubbleW = Math.min(968, Math.max(300, maxTextW + 104));
  const bubbleH = lines.length === 1 ? 132 : 204;
  const bx = (1024 - bubbleW) / 2;
  const by = 256 - bubbleH;

  // Speech bubble body + downward pointer tail
  ctx.fillStyle = 'rgba(255, 255, 255, 0.98)';
  ctx.strokeStyle = '#0284c7';
  ctx.lineWidth = 8;

  ctx.beginPath();
  ctx.roundRect(bx, by, bubbleW, bubbleH, 38);
  ctx.fill();
  ctx.stroke();

  // Pointer tail triangle
  ctx.beginPath();
  ctx.moveTo(482, 252);
  ctx.lineTo(512, 302);
  ctx.lineTo(542, 252);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(482, 256);
  ctx.lineTo(512, 302);
  ctx.lineTo(542, 256);
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const startY = by + bubbleH / 2 - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, idx) => {
    ctx.fillText(line, 512, startY + idx * lineHeight);
  });

  return configureCrispTextTexture(new THREE.CanvasTexture(canvas));
}

export function createSignboardTexture(title: string, subtitle: string, accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 288;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#090f1d';
  ctx.fillRect(0, 0, 1280, 288);

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 1264, 272);

  ctx.fillStyle = accentHex;
  ctx.fillRect(8, 8, 28, 272);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 78px "Plus Jakarta Sans", Inter, system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title.slice(0, 24), 654, 108);

  ctx.fillStyle = '#bae6fd';
  ctx.font = '700 46px "Plus Jakarta Sans", Inter, system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle.slice(0, 36), 654, 204);

  return configureCrispTextTexture(new THREE.CanvasTexture(canvas));
}

export function createEarningsBoardTexture(
  ownerName: string,
  incomePerSecLabel: string,
  level: number,
  carsPlaced: number,
  accentHex: string,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#050b16';
  ctx.beginPath();
  ctx.roundRect(0, 0, 1024, 320, 28);
  ctx.fill();

  ctx.strokeStyle = '#34d399';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 1004, 300);

  ctx.fillStyle = accentHex;
  ctx.fillRect(10, 10, 24, 300);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = '#94a3b8';
  ctx.font = '800 32px "Plus Jakarta Sans", Inter, system-ui, -apple-system, sans-serif';
  ctx.fillText(`${ownerName.toUpperCase()} · SHOWROOM EARNINGS`, 520, 66);

  ctx.fillStyle = '#4ade80';
  ctx.font = '900 94px "Plus Jakarta Sans", Inter, system-ui, -apple-system, sans-serif';
  ctx.fillText(`${incomePerSecLabel}/s`, 520, 168);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 34px "Plus Jakarta Sans", Inter, system-ui, -apple-system, sans-serif';
  ctx.fillText(`FLOOR LV ${level} · ${carsPlaced} SHOWROOM CARS ACTIVE`, 520, 258);

  return configureCrispTextTexture(new THREE.CanvasTexture(canvas));
}

export function createLandPlotSignTexture(
  title: string,
  priceLine: string,
  statusLine: string,
  accentHex: string,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 840;
  canvas.height = 240;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(7, 13, 27, 0.95)';
  ctx.beginPath();
  ctx.roundRect(8, 8, 824, 224, 24);
  ctx.fill();

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 8;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 44px "Plus Jakarta Sans", Inter, system-ui, -apple-system, sans-serif';
  ctx.fillText(title.slice(0, 26), 420, 62);

  ctx.fillStyle = '#facc15';
  ctx.font = '900 50px "Plus Jakarta Sans", Inter, system-ui, -apple-system, sans-serif';
  ctx.fillText(priceLine.slice(0, 26), 420, 132);

  ctx.fillStyle = '#6ee7b7';
  ctx.font = '700 32px "Plus Jakarta Sans", Inter, system-ui, -apple-system, sans-serif';
  ctx.fillText(statusLine.slice(0, 34), 420, 194);

  return configureCrispTextTexture(new THREE.CanvasTexture(canvas));
}

export function createPopupTextTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 128);

  ctx.font = '900 66px "Plus Jakarta Sans", Inter, system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.lineWidth = 12;
  ctx.strokeStyle = 'rgba(4, 24, 15, 0.94)';
  ctx.strokeText(text, 256, 64);

  ctx.fillStyle = '#4ade80';
  ctx.fillText(text, 256, 64);

  return configureCrispTextTexture(new THREE.CanvasTexture(canvas));
}

export function createAvatarFaceTexture(skinHex = '#edb993'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = skinHex;
  ctx.fillRect(0, 0, 256, 256);

  // Sculpted forehead, nose-bridge, and cheekbone lighting gradient
  const faceGrad = ctx.createRadialGradient(128, 126, 14, 128, 130, 88);
  faceGrad.addColorStop(0, 'rgba(255, 232, 210, 0.34)');
  faceGrad.addColorStop(0.62, 'rgba(235, 180, 145, 0.1)');
  faceGrad.addColorStop(1, 'rgba(145, 92, 62, 0.22)');
  ctx.fillStyle = faceGrad;
  ctx.fillRect(0, 0, 256, 256);

  for (const sx of [-28, 28]) {
    const cg = ctx.createRadialGradient(128 + sx, 146, 2, 128 + sx, 146, 18);
    cg.addColorStop(0, 'rgba(225, 125, 108, 0.25)');
    cg.addColorStop(1, 'rgba(225, 125, 108, 0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(128 + sx, 146, 18, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const side of [-1, 1]) {
    const ex = 128 + side * 22;
    const ey = 118;

    ctx.strokeStyle = 'rgba(110, 68, 45, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ex, ey + 2, 12, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(ex, ey, 10.5, 6.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#472c1b';
    ctx.beginPath();
    ctx.arc(ex, ey, 4.9, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#090d16';
    ctx.beginPath();
    ctx.arc(ex, ey, 2.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ex + 1.6, ey - 1.5, 1.35, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#1e1410';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(ex, ey - 0.5, 11, 6, 0, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();

    ctx.strokeStyle = '#1f1916';
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ex - 11, ey - 12);
    ctx.quadraticCurveTo(ex, ey - 16, ex + 11, ey - 12.5);
    ctx.stroke();
  }

  const noseGrad = ctx.createLinearGradient(123, 120, 133, 146);
  noseGrad.addColorStop(0, 'rgba(255, 236, 220, 0.3)');
  noseGrad.addColorStop(1, 'rgba(155, 98, 68, 0.24)');
  ctx.fillStyle = noseGrad;
  ctx.beginPath();
  ctx.roundRect(123, 118, 10, 26, 4);
  ctx.fill();

  ctx.fillStyle = 'rgba(115, 65, 44, 0.48)';
  ctx.beginPath();
  ctx.ellipse(123.5, 145, 2.5, 1.8, 0, 0, Math.PI * 2);
  ctx.ellipse(132.5, 145, 2.5, 1.8, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#b9675f';
  ctx.beginPath();
  ctx.ellipse(128, 165, 12.5, 4.2, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(92, 42, 38, 0.72)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(116, 164.5);
  ctx.quadraticCurveTo(128, 166.5, 140, 164.5);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCarLabelTexture(
  line1: string,
  line2: string,
  accentHex = '#10b981',
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 840;
  canvas.height = 208;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 840, 208);

  ctx.fillStyle = 'rgba(7, 13, 27, 0.94)';
  ctx.beginPath();
  ctx.roundRect(16, 16, 808, 176, 24);
  ctx.fill();

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 6;
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 46px "Plus Jakarta Sans", Inter, system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(line1.slice(0, 38), 420, 72, 760);

  ctx.fillStyle = '#4ade80';
  ctx.font = '900 42px "Plus Jakarta Sans", Inter, system-ui, -apple-system, sans-serif';
  ctx.fillText(line2.slice(0, 38), 420, 140, 760);

  return configureCrispTextTexture(new THREE.CanvasTexture(canvas));
}

export function createPodiumLabelTexture(
  modelLine: string,
  priceAndIncomeLine: string,
  ownerLine: string,
  accentHex = '#10b981',
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 920;
  canvas.height = 264;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 920, 264);

  ctx.fillStyle = 'rgba(7, 13, 27, 0.96)';
  ctx.beginPath();
  ctx.roundRect(16, 14, 888, 236, 26);
  ctx.fill();

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 7;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 44px "Plus Jakarta Sans", Inter, system-ui, -apple-system, sans-serif';
  ctx.fillText(modelLine.slice(0, 44), 460, 68, 836);

  ctx.fillStyle = '#fbbf24';
  ctx.font = '900 42px "Plus Jakarta Sans", Inter, system-ui, -apple-system, sans-serif';
  ctx.fillText(priceAndIncomeLine.slice(0, 42), 460, 134, 836);

  ctx.fillStyle = '#6ee7b7';
  ctx.font = '800 34px "Plus Jakarta Sans", Inter, system-ui, -apple-system, sans-serif';
  ctx.fillText(ownerLine.slice(0, 42), 460, 198, 836);

  return configureCrispTextTexture(new THREE.CanvasTexture(canvas));
}


