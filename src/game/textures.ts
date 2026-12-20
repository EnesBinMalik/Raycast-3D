/**
 * Procedural In-Memory Texture Atlas (64x64)
 * Generates RGB + Emissive maps for walls, floor, ceiling, and dynamic sprites.
 * Zero external image dependencies.
 * Developed & Engineered by Enes Öztürk
 */

export const TEX_SIZE = 64;
const TEX_PIXELS = TEX_SIZE * TEX_SIZE;

export interface ProceduralTexture {
  /** Packed ABGR 32-bit pixels (for fast Uint32Array little-endian writes) */
  r: Uint8Array;
  g: Uint8Array;
  b: Uint8Array;
  /** Emissive intensity 0..255 so neon circuitry and portals resist distance fog */
  emissive: Uint8Array;
  /** Alpha channel 0..255 (used for sprites) */
  a: Uint8Array;
}

function createEmptyTexture(): ProceduralTexture {
  return {
    r: new Uint8Array(TEX_PIXELS),
    g: new Uint8Array(TEX_PIXELS),
    b: new Uint8Array(TEX_PIXELS),
    emissive: new Uint8Array(TEX_PIXELS),
    a: new Uint8Array(TEX_PIXELS).fill(255),
  };
}

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : n | 0;
}

function setPx(
  tex: ProceduralTexture,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  em = 0,
  a = 255,
): void {
  if (x < 0 || x >= TEX_SIZE || y < 0 || y >= TEX_SIZE) return;
  const idx = y * TEX_SIZE + x;
  tex.r[idx] = clampByte(r);
  tex.g[idx] = clampByte(g);
  tex.b[idx] = clampByte(b);
  tex.emissive[idx] = clampByte(em);
  tex.a[idx] = clampByte(a);
}

/** Deterministic spatial hash for subtle brushed metal grain & wear */
function hash2(x: number, y: number, seed = 13): number {
  let n = x * 374761393 + y * 668265263 + seed * 1442695041;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function drawCircuitWall(): ProceduralTexture {
  const tex = createEmptyTexture();
  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const grain = (hash2(x, y, 1) - 0.5) * 14;
      const brush = (hash2(Math.floor(x / 3), y, 2) - 0.5) * 10;

      // Base slate-titanium armor plate
      let r = 28 + grain + brush * 0.6;
      let g = 38 + grain + brush * 0.8;
      let b = 52 + grain + brush;
      let em = 0;

      // Heavy outer seam bevel
      const isBorder = x <= 1 || x >= 62 || y <= 1 || y >= 62;
      const isInnerFrame = x === 3 || x === 60 || y === 3 || y === 60;
      const isMidSeam = y === 31 || y === 32;

      if (isBorder) {
        r = 12;
        g = 17;
        b = 26;
      } else if (isInnerFrame) {
        r = 46;
        g = 62;
        b = 82;
      } else if (isMidSeam) {
        r = 16;
        g = 23;
        b = 34;
      }

      // Top & bottom architectural trim bands
      if ((y >= 5 && y <= 7) || (y >= 56 && y <= 58)) {
        r += 10;
        g += 14;
        b += 18;
      }

      // Corner rivets
      const corners = [
        [6, 6],
        [57, 6],
        [6, 57],
        [57, 57],
        [6, 27],
        [57, 27],
        [6, 36],
        [57, 36],
      ];
      for (let i = 0; i < corners.length; i++) {
        const dx = x - corners[i][0];
        const dy = y - corners[i][1];
        if (dx * dx + dy * dy <= 2) {
          r = 76;
          g = 96;
          b = 118;
        }
      }

      // Etched PCB cyan circuit traces
      const traceA =
        (y === 14 && x >= 10 && x <= 28) ||
        (x === 28 && y >= 14 && y <= 23) ||
        (y === 23 && x >= 28 && x <= 53);
      const traceB =
        (y === 42 && x >= 11 && x <= 34) ||
        (x === 34 && y >= 42 && y <= 50) ||
        (y === 50 && x >= 34 && x <= 52);
      const traceC =
        (x === 16 && y >= 14 && y <= 49) ||
        (y === 31 && x >= 16 && x <= 46);
      const traceD =
        (x === 46 && y >= 12 && y <= 23) ||
        (y === 12 && x >= 46 && x <= 54);

      if (traceA || traceB || traceC || traceD) {
        r = 22;
        g = 188;
        b = 214;
        em = 185;
      }

      // Glowing circuit nodes
      const nodes = [
        [10, 14],
        [53, 23],
        [11, 42],
        [52, 50],
        [16, 49],
        [46, 31],
        [54, 12],
      ];
      for (let i = 0; i < nodes.length; i++) {
        const dx = x - nodes[i][0];
        const dy = y - nodes[i][1];
        const d2 = dx * dx + dy * dy;
        if (d2 <= 1) {
          r = 165;
          g = 243;
          b = 252;
          em = 245;
        } else if (d2 <= 4 && em === 0) {
          r = Math.max(r, 24);
          g = Math.max(g, 92);
          b = Math.max(b, 118);
          em = 90;
        }
      }

      // Subtle glowing base strip near floor
      if (y === 60 && x >= 10 && x <= 53) {
        r = 20;
        g = 148;
        b = 178;
        em = 130;
      }

      setPx(tex, x, y, r, g, b, em);
    }
  }
  return tex;
}

function drawServerWall(): ProceduralTexture {
  const tex = createEmptyTexture();
  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const grain = (hash2(x, y, 17) - 0.5) * 12;
      let r = 22 + grain;
      let g = 29 + grain;
      let b = 40 + grain;
      let em = 0;

      // Vertical rack pillars
      const pillar = x < 6 || x > 57 || (x >= 30 && x <= 33);
      if (pillar) {
        r = 38 + grain;
        g = 48 + grain;
        b = 64 + grain;
        if (x === 5 || x === 58 || x === 30 || x === 33) {
          r = 14;
          g = 19;
          b = 28;
        }
      } else {
        // Horizontal rack blade dividers
        if (y % 8 === 0 || y % 8 === 7) {
          r = 10;
          g = 14;
          b = 22;
        } else if (y % 8 === 1) {
          r = 46;
          g = 58;
          b = 76;
        } else if (y % 8 >= 3 && y % 8 <= 5) {
          // Vent louvers
          const insideBay = (x >= 9 && x <= 26) || (x >= 37 && x <= 54);
          if (insideBay && (x + y) % 2 === 0) {
            r = 8;
            g = 12;
            b = 18;
          }
        }

        // Status indicator micro-LEDs on each blade
        const bayRow = Math.floor(y / 8);
        const rowOffset = y % 8;
        if (rowOffset === 4 && (x === 10 || x === 12 || x === 38 || x === 40)) {
          const h = hash2(bayRow, x, 99);
          if (h > 0.62) {
            r = 34;
            g = 211;
            b = 238;
            em = 220;
          } else if (h < 0.22) {
            r = 245;
            g = 158;
            b = 11;
            em = 210;
          } else if (h > 0.45) {
            r = 16;
            g = 185;
            b = 129;
            em = 170;
          }
        }
      }

      // Top/bottom steel frame
      if (y <= 2 || y >= 61) {
        r = 15;
        g = 21;
        b = 31;
      } else if (y === 3 || y === 60) {
        r = 56;
        g = 72;
        b = 92;
      }

      setPx(tex, x, y, r, g, b, em);
    }
  }
  return tex;
}

function drawHazardWall(): ProceduralTexture {
  const tex = createEmptyTexture();
  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const grain = (hash2(x, y, 42) - 0.5) * 16;
      const concrete = (hash2(Math.floor(x / 2), Math.floor(y / 2), 43) - 0.5) * 10;
      let r = 42 + grain + concrete;
      let g = 46 + grain + concrete;
      let b = 54 + grain + concrete;
      let em = 0;

      // Armored horizontal ribbing
      if (y === 12 || y === 46) {
        r = 18;
        g = 22;
        b = 28;
      } else if (y === 13 || y === 47) {
        r = 78;
        g = 86;
        b = 98;
      }

      // Vertical panel joint
      if (x === 0 || x === 63 || x === 32) {
        r = 16;
        g = 19;
        b = 25;
      }

      // Diagonal amber hazard stripe band near floor (y 49..58)
      if (y >= 49 && y <= 58) {
        const stripe = ((x + y) >> 3) & 1;
        if (stripe === 0) {
          r = 196 + grain * 0.5;
          g = 128 + grain * 0.4;
          b = 20;
          em = 45;
        } else {
          r = 20;
          g = 22;
          b = 26;
        }
      }

      // Recessed amber beacon bar near top
      if (y >= 7 && y <= 8 && x >= 18 && x <= 45) {
        r = 245;
        g = 158;
        b = 11;
        em = 200;
      }

      setPx(tex, x, y, r, g, b, em);
    }
  }
  return tex;
}

function drawCoreWall(): ProceduralTexture {
  const tex = createEmptyTexture();
  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const grain = (hash2(x, y, 77) - 0.5) * 10;
      let r = 16 + grain;
      let g = 24 + grain;
      let b = 36 + grain;
      let em = 0;

      // Obsidian monolith framing
      const inGlass = x >= 8 && x <= 55 && y >= 6 && y <= 57;
      if (!inGlass) {
        r = 34 + grain;
        g = 46 + grain;
        b = 62 + grain;
        if (x === 7 || x === 56 || y === 5 || y === 58) {
          r = 74;
          g = 98;
          b = 122;
        }
      } else {
        // Luminous fiber conduits inside dark glass
        const cols = [18, 26, 32, 38, 46];
        for (let i = 0; i < cols.length; i++) {
          const dist = Math.abs(x - cols[i]);
          if (dist === 0) {
            r = 125;
            g = 236;
            b = 250;
            em = 235;
          } else if (dist === 1) {
            r = 20;
            g = 148;
            b = 186;
            em = 140;
          } else if (dist === 2) {
            r = 14;
            g = 62;
            b = 88;
            em = 60;
          }
        }
        // Horizontal glass braces
        if (y === 22 || y === 41) {
          r = 24;
          g = 34;
          b = 48;
          em = 0;
        }
      }

      setPx(tex, x, y, r, g, b, em);
    }
  }
  return tex;
}

function drawGateWall(unlocked: boolean): ProceduralTexture {
  const tex = createEmptyTexture();
  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const grain = (hash2(x, y, unlocked ? 102 : 101) - 0.5) * 10;
      const isFrame = x < 9 || x > 54 || y < 8 || y > 57;

      if (isFrame) {
        let r = 34 + grain;
        let g = 44 + grain;
        let b = 56 + grain;
        let em = 0;
        // Edge trim lights
        if (
          (x === 9 || x === 54) &&
          y >= 8 &&
          y <= 57
        ) {
          if (unlocked) {
            r = 16;
            g = 215;
            b = 152;
            em = 225;
          } else {
            r = 245;
            g = 158;
            b = 11;
            em = 215;
          }
        }
        setPx(tex, x, y, r, g, b, em);
      } else {
        // Interior portal chevron field
        const cx = x - 31.5;
        const cy = y - 32.5;
        const d = Math.hypot(cx, cy);
        const ring = Math.sin(d * 0.65) > 0.25;
        const chev = Math.abs(Math.abs(cx) - ((y + 4) % 16)) < 2;

        if (unlocked) {
          const glow = Math.max(0, 1 - d / 30);
          let r = 10 + glow * 45;
          let g = 90 + glow * 155;
          let b = 80 + glow * 125;
          let em = 140 + glow * 110;
          if (ring || chev) {
            r += 50;
            g = Math.min(255, g + 60);
            b = Math.min(255, b + 50);
            em = 245;
          }
          setPx(tex, x, y, r, g, b, em);
        } else {
          // Locked amber security grid
          const grid = x % 6 === 0 || y % 6 === 0;
          const diag = Math.abs(((x + y) % 16) - 8) < 1.5;
          let r = 42;
          let g = 24;
          let b = 12;
          let em = 60;
          if (grid || diag) {
            r = 235;
            g = 142;
            b = 18;
            em = 185;
          }
          setPx(tex, x, y, r, g, b, em);
        }
      }
    }
  }
  return tex;
}

function drawFloorTexture(): ProceduralTexture {
  const tex = createEmptyTexture();
  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const grain = (hash2(x, y, 200) - 0.5) * 9;
      let r = 20 + grain;
      let g = 26 + grain;
      let b = 36 + grain;
      let em = 0;

      // Modular deck tile seams
      if (x === 0 || y === 0 || x === 32 || y === 32) {
        r = 10;
        g = 14;
        b = 20;
      } else if (x === 1 || y === 1 || x === 33 || y === 33) {
        r = 28;
        g = 38;
        b = 52;
      }

      // Subtle anti-slip diamond plate ticks
      const tx = x % 16;
      const ty = y % 16;
      if ((tx === 6 && ty >= 5 && ty <= 8) || (ty === 11 && tx >= 9 && tx <= 12)) {
        r += 7;
        g += 9;
        b += 12;
      }

      // Faint cyan floor guide cross at tile center
      if (
        (x >= 14 && x <= 18 && y === 16) ||
        (y >= 14 && y <= 18 && x === 16) ||
        (x >= 46 && x <= 50 && y === 48) ||
        (y >= 46 && y <= 50 && x === 48)
      ) {
        r = 18;
        g = 72;
        b = 92;
        em = 55;
      }

      setPx(tex, x, y, r, g, b, em);
    }
  }
  return tex;
}

function drawCeilingTexture(): ProceduralTexture {
  const tex = createEmptyTexture();
  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const grain = (hash2(x, y, 300) - 0.5) * 7;
      let r = 13 + grain;
      let g = 18 + grain;
      let b = 26 + grain;
      let em = 0;

      // Coffered ceiling structural ribs
      if (x <= 3 || x >= 60 || y <= 3 || y >= 60) {
        r = 22;
        g = 29;
        b = 40;
      } else if (x === 4 || x === 59 || y === 4 || y === 59) {
        r = 8;
        g = 11;
        b = 17;
      }

      // Recessed overhead strip diffuser
      if (x >= 28 && x <= 35 && y >= 14 && y <= 49) {
        if (x === 31 || x === 32) {
          r = 152;
          g = 212;
          b = 232;
          em = 150;
        } else {
          r = 46;
          g = 88;
          b = 110;
          em = 85;
        }
      }

      setPx(tex, x, y, r, g, b, em);
    }
  }
  return tex;
}

function drawKeySprite(): ProceduralTexture {
  const tex = createEmptyTexture();
  tex.a.fill(0);
  const cx = 31.5;
  const cy = 31.5;

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const dx = x - cx;
      const dy = (y - cy) * 0.78;
      const manhattan = Math.abs(dx) + Math.abs(dy);
      const dist = Math.hypot(dx, dy);

      // Soft outer holographic aura
      if (dist < 23) {
        const aura = Math.pow(1 - dist / 23, 2.2) * 115;
        if (aura > 14) {
          setPx(tex, x, y, 34, 211, 238, 170, aura);
        }
      }

      // Tilted orbit ring
      const ringDist = Math.abs(Math.hypot(dx * 0.92, (y - cy) * 2.15) - 18);
      if (ringDist < 1.35) {
        setPx(tex, x, y, 165, 243, 252, 235, ringDist < 0.7 ? 235 : 145);
      }

      // Faceted octahedron quantum crystal
      if (manhattan <= 13.5) {
        const leftFacet = dx < 0;
        const topFacet = dy < 0;
        let r = 24;
        let g = 185;
        let b = 225;
        if (topFacet && leftFacet) {
          r = 165;
          g = 248;
          b = 255;
        } else if (topFacet && !leftFacet) {
          r = 56;
          g = 220;
          b = 242;
        } else if (!topFacet && leftFacet) {
          r = 22;
          g = 172;
          b = 212;
        } else {
          r = 14;
          g = 112;
          b = 158;
        }
        // Bright inner spine
        if (Math.abs(dx) <= 1.2 && Math.abs(dy) <= 9) {
          r = 225;
          g = 252;
          b = 255;
        }
        // Dark crisp edge outline
        if (manhattan > 12.1) {
          r = 8;
          g = 86;
          b = 118;
        }
        setPx(tex, x, y, r, g, b, 240, 255);
      }
    }
  }
  return tex;
}

function drawRepairSprite(): ProceduralTexture {
  const tex = createEmptyTexture();
  tex.a.fill(0);
  const cx = 31.5;
  const cy = 31.5;

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy);

      if (d < 22) {
        const aura = Math.pow(1 - d / 22, 2.2) * 105;
        if (aura > 12) {
          setPx(tex, x, y, 16, 185, 129, 150, aura);
        }
      }

      // Octagonal housing
      const oct = Math.max(Math.abs(dx), Math.abs(dy), (Math.abs(dx) + Math.abs(dy)) * 0.72);
      if (oct <= 13.5) {
        const isEdge = oct > 11.4;
        const isCross =
          (Math.abs(dx) <= 2.6 && Math.abs(dy) <= 7.8) ||
          (Math.abs(dy) <= 2.6 && Math.abs(dx) <= 7.8);

        if (isEdge) {
          setPx(tex, x, y, 42, 224, 162, 220, 255);
        } else if (isCross) {
          setPx(tex, x, y, 220, 255, 242, 245, 255);
        } else {
          setPx(tex, x, y, 14, 52, 42, 90, 245);
        }
      }
    }
  }
  return tex;
}

function drawDroneSprite(alert: boolean): ProceduralTexture {
  const tex = createEmptyTexture();
  tex.a.fill(0);
  const cx = 31.5;
  const cy = 30;

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);

      // Soft bottom thruster glow
      const thrusterDist = Math.hypot(dx, (y - 47) * 0.85);
      if (thrusterDist < 12 && y >= 40) {
        const glow = Math.pow(1 - thrusterDist / 12, 1.8) * 190;
        if (glow > 14) {
          if (alert) {
            setPx(tex, x, y, 252, 110, 110, 230, glow);
          } else {
            setPx(tex, x, y, 56, 212, 242, 195, glow);
          }
        }
      }

      // Twin side stabilizer wings
      const leftWing = dx >= -23 && dx <= -13 && Math.abs(dy + (dx + 18) * 0.25) <= 4.5;
      const rightWing = dx >= 13 && dx <= 23 && Math.abs(dy - (dx - 18) * 0.25) <= 4.5;
      if (leftWing || rightWing) {
        const shade = dy < 0 ? 78 : 34;
        setPx(tex, x, y, shade, shade + 10, shade + 22, 0, 255);
      }

      // Armored spherical core shell
      if (dist <= 15.5) {
        const nz = Math.sqrt(Math.max(0, 15.5 * 15.5 - dist * dist)) / 15.5;
        const light = Math.max(0.22, nz * 0.78 - dy * 0.025 + dx * 0.012);
        let r = 38 * light + 12;
        let g = 46 * light + 16;
        let b = 58 * light + 22;
        let em = 0;

        // Horizontal visor trench
        if (Math.abs(dy) <= 4.2 && Math.abs(dx) <= 13.5) {
          r = 10;
          g = 12;
          b = 18;
        }

        // Armor plate trim band
        if (Math.abs(dy - 5.2) < 1 || Math.abs(dy + 5.2) < 1) {
          r = 76;
          g = 90;
          b = 110;
        }

        // Glowing central optical scanner eye
        const eyeDist = Math.hypot(dx * 0.85, dy);
        if (eyeDist <= 6.2) {
          if (alert) {
            if (eyeDist <= 2.4) {
              r = 255;
              g = 225;
              b = 225;
              em = 255;
            } else {
              r = 239;
              g = 48;
              b = 48;
              em = 245;
            }
          } else {
            if (eyeDist <= 2.2) {
              r = 255;
              g = 244;
              b = 200;
              em = 245;
            } else {
              r = 245;
              g = 158;
              b = 11;
              em = 220;
            }
          }
        }

        setPx(tex, x, y, r, g, b, em, 255);
      }

      // Top sensor antenna
      if (Math.abs(dx) <= 1.2 && y >= 8 && y <= 16) {
        setPx(tex, x, y, 86, 102, 122, 0, 255);
      }
      if (Math.hypot(dx, y - 8) <= 2.2) {
        if (alert) {
          setPx(tex, x, y, 255, 70, 70, 255, 255);
        } else {
          setPx(tex, x, y, 245, 178, 40, 200, 255);
        }
      }
    }
  }
  return tex;
}

export class ProceduralTextureAtlas {
  public readonly walls: Record<number, ProceduralTexture>;
  public readonly gateUnlocked: ProceduralTexture;
  public readonly floor: ProceduralTexture;
  public readonly ceiling: ProceduralTexture;
  public readonly keySprite: ProceduralTexture;
  public readonly repairSprite: ProceduralTexture;
  public readonly dronePatrol: ProceduralTexture;
  public readonly droneAlert: ProceduralTexture;

  constructor() {
    this.walls = {
      1: drawCircuitWall(),
      2: drawServerWall(),
      3: drawHazardWall(),
      4: drawCoreWall(),
      5: drawGateWall(false),
    };
    this.gateUnlocked = drawGateWall(true);
    this.floor = drawFloorTexture();
    this.ceiling = drawCeilingTexture();
    this.keySprite = drawKeySprite();
    this.repairSprite = drawRepairSprite();
    this.dronePatrol = drawDroneSprite(false);
    this.droneAlert = drawDroneSprite(true);
  }
}
