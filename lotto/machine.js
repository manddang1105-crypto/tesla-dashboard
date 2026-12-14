// 로또 추첨기 물리 시뮬레이션
// 45개 공이 투명한 드럼 안에서 바람(송풍기)에 섞이고, 위쪽 배출구로 빨려 들어간 공이 실제로 당첨번호가 된다.
// 어떤 공이 나올지는 미리 정해 두지 않는다: 물리 시뮬레이션에서 배출구에 먼저 닿은 공이 뽑힌다.
(function () {
  'use strict';

  const W = 400, H = 470;
  const CX = 200, CY = 285, R = 168;       // 드럼
  const BR = 13;                            // 공 반지름
  const EXIT = { x: CX, y: CY - R };        // 배출구 (드럼 맨 위)
  const TUBE_Y = 34;                        // 배출 튜브 높이
  const TUBE_PATH = [                       // 배출구 → 위로 → 오른쪽으로 빠져나감
    { x: CX, y: CY - R + 4 },
    { x: CX, y: TUBE_Y + 18 },
    { x: CX + 18, y: TUBE_Y },
    { x: W + 30, y: TUBE_Y },
  ];

  function ballColor(n) {
    if (n <= 10) return ['#ffd84d', '#f2b100', '#b37f00'];
    if (n <= 20) return ['#8fd9ff', '#3fa9e0', '#1f6f9e'];
    if (n <= 30) return ['#ff9a9a', '#f05858', '#a62a2a'];
    if (n <= 40) return ['#d6d6d6', '#9a9a9a', '#5e5e5e'];
    return ['#cdf07a', '#94c62a', '#5c8410'];
  }

  // 암호학적 난수 (0~1)
  const rbuf = new Uint32Array(256);
  let ri = 256;
  function rand() {
    if (ri >= 256) { crypto.getRandomValues(rbuf); ri = 0; }
    return rbuf[ri++] / 4294967296;
  }

  function makeSprite(n, scale) {
    const s = Math.ceil((BR * 2 + 2) * scale);
    const c = document.createElement('canvas');
    c.width = c.height = s;
    const g = c.getContext('2d');
    g.scale(scale, scale);
    const [hi, mid, lo] = ballColor(n);
    const r = BR, o = BR + 1;
    const grad = g.createRadialGradient(o - r * 0.35, o - r * 0.4, r * 0.1, o, o, r);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.18, hi);
    grad.addColorStop(0.7, mid);
    grad.addColorStop(1, lo);
    g.fillStyle = grad;
    g.beginPath(); g.arc(o, o, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.92)';
    g.beginPath(); g.arc(o, o, r * 0.56, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1b1b1b';
    g.font = `bold ${n >= 10 ? 10.5 : 11.5}px "Pretendard", "Apple SD Gothic Neo", sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(n), o, o + 0.5);
    return c;
  }

  class LottoMachine {
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.onBallOut = opts.onBallOut || (() => {});
      this.onCapture = opts.onCapture || (() => {});
      this.balls = [];
      this.blower = 0;          // 0~1 송풍 세기 (부드럽게 변함)
      this.blowerTarget = 0;
      this.suction = false;
      this.suckTime = 0;
      this.timeScale = 1;
      this.busy = false;
      this.fanAngle = 0;
      this.resize();
      this.reset();
      this._last = performance.now();
      const loop = (t) => {
        const dt = Math.min(0.05, (t - this._last) / 1000);
        this._last = t;
        this.step(dt * this.timeScale);
        this.render();
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
      window.addEventListener('resize', () => this.resize());
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const cssW = this.canvas.clientWidth || W;
      this.scale = cssW / W;
      this.canvas.width = Math.round(cssW * dpr);
      this.canvas.height = Math.round(cssW * H / W * dpr);
      this.pix = this.scale * dpr;
      this.sprites = [];
      for (let n = 1; n <= 45; n++) this.sprites[n] = makeSprite(n, this.pix);
    }

    reset() {
      // 공을 드럼 바닥에 무작위 순서로 쌓아 둔다
      const order = [];
      for (let n = 1; n <= 45; n++) order.push(n);
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      this.balls = [];
      let k = 0;
      for (let row = 0; k < 45; row++) {
        const y = CY + R - BR - 4 - row * (BR * 1.8);
        const half = Math.sqrt(Math.max(0, (R - BR - 2) ** 2 - (y - CY) ** 2));
        const count = Math.floor((half * 2) / (BR * 2.05));
        for (let i = 0; i < count && k < 45; i++) {
          const x = CX - half + BR + i * BR * 2.05 + (row % 2) * BR * 0.5;
          this.balls.push({ n: order[k++], x, y, vx: 0, vy: 0, state: 'drum', p: 0 });
        }
      }
      this.suction = false;
      this.blowerTarget = 0;
    }

    inDrum() { return this.balls.filter(b => b.state === 'drum'); }

    step(dt) {
      const sub = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / sub;
      for (let s = 0; s < sub; s++) this.substep(h);
    }

    substep(h) {
      this.blower += (this.blowerTarget - this.blower) * Math.min(1, h * 2.5);
      this.fanAngle += h * this.blower * 40;
      const G = 980;
      const drum = this.balls;
      if (this.suction) this.suckTime += h;

      for (const b of drum) {
        if (b.state !== 'drum') continue;
        b.vy += G * h;
        if (this.blower > 0.01) {
          // 아래쪽 송풍구에서 올라오는 바람: 바닥 가까울수록 강하다
          const depth = Math.max(0, (b.y - (CY - R)) / (2 * R)); // 0(위) ~ 1(바닥)
          const centerBias = 1 - Math.min(1, Math.abs(b.x - CX) / (R * 0.9));
          // 가운데로 강하게 솟구치고, 벽을 따라 떨어지는 순환 흐름
          b.vy -= this.blower * (900 + 4200 * centerBias) * depth * depth * 2 * h;
          b.vx += this.blower * (CX - b.x) * 6 * depth * h;
          // 난류 (가끔 강한 돌풍)
          const gust = rand() < 0.02 ? 6 : 1;
          b.vx += (rand() - 0.5) * 9000 * gust * this.blower * h;
          b.vy += (rand() - 0.5) * 6000 * gust * this.blower * h;
        }
        if (this.suction) {
          // 배출구 근처 공을 빨아들인다 (시간이 지날수록 강해짐)
          const dx = EXIT.x - b.x, dy = EXIT.y - b.y;
          const d = Math.hypot(dx, dy);
          const reach = 90 + this.suckTime * 40;
          if (d < reach) {
            const f = (2400 + this.suckTime * 1500) * (1 - d / reach);
            b.vx += dx / d * f * h;
            b.vy += dy / d * f * h;
          }
        }
        b.vx *= 1 - 0.25 * h;
        b.vy *= 1 - 0.25 * h;
        b.x += b.vx * h;
        b.y += b.vy * h;
      }

      // 공끼리 충돌
      const act = drum.filter(b => b.state === 'drum');
      const n = act.length, D = BR * 2;
      for (let i = 0; i < n; i++) {
        const a = act[i];
        for (let j = i + 1; j < n; j++) {
          const b = act[j];
          const dx = b.x - a.x, dy = b.y - a.y;
          const d2 = dx * dx + dy * dy;
          if (d2 >= D * D || d2 === 0) continue;
          const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
          const overlap = (D - d) / 2;
          a.x -= nx * overlap; a.y -= ny * overlap;
          b.x += nx * overlap; b.y += ny * overlap;
          const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (rv < 0) {
            const imp = -(1 + 0.9) * rv / 2;
            a.vx -= imp * nx; a.vy -= imp * ny;
            b.vx += imp * nx; b.vy += imp * ny;
          }
        }
      }

      // 드럼 벽 + 배출구
      for (const b of act) {
        const dx = b.x - CX, dy = b.y - CY;
        const d = Math.hypot(dx, dy);
        if (this.suction && Math.hypot(b.x - EXIT.x, b.y - EXIT.y) < BR + 7) {
          this.capture(b);
          continue;
        }
        if (d > R - BR) {
          const nx = dx / d, ny = dy / d;
          b.x = CX + nx * (R - BR);
          b.y = CY + ny * (R - BR);
          const vn = b.vx * nx + b.vy * ny;
          if (vn > 0) {
            b.vx -= (1 + 0.8) * vn * nx;
            b.vy -= (1 + 0.8) * vn * ny;
          }
        }
      }

      // 튜브를 지나가는 공
      for (const b of drum) {
        if (b.state !== 'tube') continue;
        b.p += h * 520;
        const pos = this.pathPos(b.p);
        b.x = pos.x; b.y = pos.y;
        if (pos.done) {
          b.state = 'out';
          const cb = b.resolve; b.resolve = null;
          this.onBallOut(b.n);
          if (cb) cb(b.n);
        }
      }
    }

    pathPos(p) {
      let rest = p;
      for (let i = 0; i < TUBE_PATH.length - 1; i++) {
        const a = TUBE_PATH[i], c = TUBE_PATH[i + 1];
        const len = Math.hypot(c.x - a.x, c.y - a.y);
        if (rest <= len) {
          const t = rest / len;
          return { x: a.x + (c.x - a.x) * t, y: a.y + (c.y - a.y) * t, done: false };
        }
        rest -= len;
      }
      const last = TUBE_PATH[TUBE_PATH.length - 1];
      return { x: last.x, y: last.y, done: true };
    }

    capture(b) {
      this.suction = false;
      b.state = 'tube';
      b.p = 0;
      b.resolve = this._pending;
      this._pending = null;
      this.onCapture(b.n);
    }

    wait(sec) {
      return new Promise(res => {
        const start = performance.now();
        const tick = () => {
          // timeScale 을 반영한 시뮬레이션 시간 기준으로 기다린다
          if ((performance.now() - start) / 1000 * this.timeScale >= sec) res();
          else requestAnimationFrame(tick);
        };
        tick();
      });
    }

    pullOne() {
      return new Promise(res => {
        this._pending = res;
        this.suckTime = 0;
        this.suction = true;
      });
    }

    // count 개의 공을 실제로 추첨한다 (마지막 공은 보너스)
    async draw(count, { onEach } = {}) {
      if (this.busy) return null;
      this.busy = true;
      if (this.inDrum().length < count) this.reset();
      this.blowerTarget = 1;
      await this.wait(2.6);
      const out = [];
      for (let i = 0; i < count; i++) {
        const n = await this.pullOne();
        out.push(n);
        if (onEach) onEach(n, i);
        if (i < count - 1) await this.wait(0.9);
      }
      this.blowerTarget = 0;
      await this.wait(1.2);
      this.busy = false;
      return out;
    }

    render() {
      const g = this.ctx, k = this.pix;
      g.setTransform(k, 0, 0, k, 0, 0);
      g.clearRect(0, 0, W, H);

      // 받침대
      g.fillStyle = '#1d2433';
      g.beginPath();
      g.moveTo(CX - 70, CY + R - 6); g.lineTo(CX + 70, CY + R - 6);
      g.lineTo(CX + 95, H - 4); g.lineTo(CX - 95, H - 4); g.closePath(); g.fill();
      g.fillStyle = '#2a3348';
      g.fillRect(CX - 110, H - 14, 220, 10);

      // 배출 튜브 (뒤)
      g.lineCap = 'round'; g.lineJoin = 'round';
      g.strokeStyle = 'rgba(170,210,255,0.16)';
      g.lineWidth = BR * 2 + 8;
      g.beginPath();
      TUBE_PATH.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y));
      g.stroke();

      // 드럼 유리
      const glass = g.createRadialGradient(CX - 50, CY - 70, 20, CX, CY, R + 6);
      glass.addColorStop(0, 'rgba(255,255,255,0.10)');
      glass.addColorStop(0.7, 'rgba(120,170,255,0.06)');
      glass.addColorStop(1, 'rgba(120,170,255,0.20)');
      g.fillStyle = glass;
      g.beginPath(); g.arc(CX, CY, R + 4, 0, Math.PI * 2); g.fill();

      // 송풍구 (바닥 팬)
      g.save();
      g.translate(CX, CY + R - 16);
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.beginPath(); g.ellipse(0, 0, 34, 9, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = `rgba(150,200,255,${0.25 + this.blower * 0.5})`;
      g.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const a = this.fanAngle + i * Math.PI / 2;
        g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * 30, Math.sin(a) * 7); g.stroke();
      }
      g.restore();
      if (this.blower > 0.05) {
        g.strokeStyle = `rgba(160,210,255,${0.12 * this.blower})`;
        g.lineWidth = 2;
        const t = performance.now() / 1000;
        for (let i = 0; i < 6; i++) {
          const x = CX - 50 + i * 20;
          const off = ((t * 220 + i * 37) % 120);
          g.beginPath();
          g.moveTo(x, CY + R - 30 - off);
          g.quadraticCurveTo(x + 8 * Math.sin(t * 6 + i), CY + R - 55 - off, x, CY + R - 80 - off);
          g.stroke();
        }
      }

      // 공 (드럼 안)
      const half = BR + 1;
      for (const b of this.balls) {
        if (b.state === 'out') continue;
        g.drawImage(this.sprites[b.n], b.x - half, b.y - half, half * 2, half * 2);
      }

      // 드럼 테두리 + 하이라이트
      g.strokeStyle = 'rgba(200,225,255,0.55)';
      g.lineWidth = 3;
      g.beginPath(); g.arc(CX, CY, R + 4, -Math.PI / 2 + 0.11, Math.PI * 1.5 - 0.11); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.lineWidth = 6;
      g.beginPath(); g.arc(CX, CY, R - 14, Math.PI * 1.05, Math.PI * 1.35); g.stroke();

      // 튜브 (앞, 유리 테두리)
      g.strokeStyle = 'rgba(200,225,255,0.35)';
      g.lineWidth = 1.5;
      for (const side of [-1, 1]) {
        g.beginPath();
        const off = (BR + 4) * side;
        g.moveTo(CX + off, CY - R + 2);
        g.lineTo(CX + off, TUBE_Y + 18 - (side > 0 ? 0 : 0));
        g.stroke();
      }
      g.beginPath(); g.moveTo(CX - BR - 4, TUBE_Y + 18); g.quadraticCurveTo(CX - BR - 4, TUBE_Y - BR - 4, CX + 18, TUBE_Y - BR - 4); g.lineTo(W, TUBE_Y - BR - 4); g.stroke();
      g.beginPath(); g.moveTo(CX + BR + 4, TUBE_Y + 18); g.quadraticCurveTo(CX + BR + 4, TUBE_Y + BR + 4, CX + 26, TUBE_Y + BR + 4); g.lineTo(W, TUBE_Y + BR + 4); g.stroke();

      // 배출구 표시
      g.fillStyle = this.suction ? '#ffd84d' : 'rgba(200,225,255,0.6)';
      g.beginPath(); g.arc(EXIT.x - BR - 6, EXIT.y + 2, 3, 0, Math.PI * 2); g.arc(EXIT.x + BR + 6, EXIT.y + 2, 3, 0, Math.PI * 2); g.fill();
    }
  }

  window.LottoMachine = LottoMachine;
  window.lottoBallColor = ballColor;
  window.secureRandom = rand;
})();
