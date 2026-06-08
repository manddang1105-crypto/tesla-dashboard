#!/usr/bin/env node
/**
 * X32 Compact WebSocket ↔ OSC Bridge
 * 맥북 브라우저에서 X32 믹서를 무선으로 컨트롤하기 위한 서버
 *
 * 사용법:
 *   npm install osc ws
 *   node mixer-server.js [X32_IP]
 *
 * X32 IP 기본값: 192.168.1.100  (X32 Setup > Network에서 확인)
 * 브라우저에서: http://localhost:3000
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');
const dgram = require('dgram');

const X32_IP   = process.argv[2] || process.env.X32_IP || '192.168.1.100';
const X32_PORT = 10023;
const WS_PORT  = 3000;

// ── OSC 메시지 인코더/디코더 ───────────────────────────────────────────────

function encodeOSCString(str) {
  const buf = Buffer.alloc(Math.ceil((str.length + 1) / 4) * 4);
  buf.write(str + '\0', 0, 'ascii');
  return buf;
}

function encodeOSCFloat(val) {
  const buf = Buffer.allocUnsafe(4);
  buf.writeFloatBE(val, 0);
  return buf;
}

function encodeOSCInt(val) {
  const buf = Buffer.allocUnsafe(4);
  buf.writeInt32BE(val, 0);
  return buf;
}

function buildOSCMessage(address, args) {
  const addrBuf = encodeOSCString(address);
  let typeTags = ',';
  const argBufs = [];

  for (const a of args) {
    if (a.type === 'f') { typeTags += 'f'; argBufs.push(encodeOSCFloat(a.value)); }
    else if (a.type === 'i') { typeTags += 'i'; argBufs.push(encodeOSCInt(a.value)); }
    else if (a.type === 's') { typeTags += 's'; argBufs.push(encodeOSCString(a.value)); }
  }

  const typesBuf = encodeOSCString(typeTags);
  return Buffer.concat([addrBuf, typesBuf, ...argBufs]);
}

function readOSCString(buf, offset) {
  let end = offset;
  while (end < buf.length && buf[end] !== 0) end++;
  const str = buf.slice(offset, end).toString('ascii');
  const padded = Math.ceil((end - offset + 1) / 4) * 4;
  return { str, next: offset + padded };
}

function parseOSCMessage(buf) {
  try {
    const { str: address, next: n1 } = readOSCString(buf, 0);
    const { str: typeTags, next: n2 } = readOSCString(buf, n1);
    let offset = n2;
    const args = [];
    for (let i = 1; i < typeTags.length; i++) {
      const t = typeTags[i];
      if (t === 'f') {
        args.push({ type: 'f', value: buf.readFloatBE(offset) });
        offset += 4;
      } else if (t === 'i') {
        args.push({ type: 'i', value: buf.readInt32BE(offset) });
        offset += 4;
      } else if (t === 's') {
        const { str, next } = readOSCString(buf, offset);
        args.push({ type: 's', value: str });
        offset = next;
      }
    }
    return { address, args };
  } catch { return null; }
}

// ── UDP 소켓 (X32 통신) ──────────────────────────────────────────────────

const udp = dgram.createSocket('udp4');
udp.bind(10024, () => console.log(`[OSC] UDP 리스닝 포트 10024`));

function sendToX32(address, args) {
  const msg = buildOSCMessage(address, args);
  udp.send(msg, 0, msg.length, X32_PORT, X32_IP, (err) => {
    if (err) console.error('[OSC] 전송 오류:', err.message);
  });
}

// X32에서 값 읽기 (subscribe 방식)
function subscribeX32() {
  // /xremote: 10초마다 갱신 요청을 보내야 구독 유지
  sendToX32('/xremote', []);
  sendToX32('/xinfo', []);
}

// ── WebSocket 서버 ────────────────────────────────────────────────────────

const httpServer = http.createServer((req, res) => {
  if (req.url === '/' || req.url === '/mixer') {
    const file = path.join(__dirname, 'mixer.html');
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end('mixer.html not found'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(data);
    });
  } else {
    res.writeHead(404);
    res.end('Not Found');
  }
});

const wss = new WebSocket.Server({ server: httpServer });
const clients = new Set();

wss.on('connection', (ws) => {
  clients.add(ws);
  console.log(`[WS] 클라이언트 연결 (총 ${clients.size}명)`);

  // 연결 즉시 X32 구독 시작 및 현재 상태 요청
  subscribeX32();
  requestCurrentState();

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw);
      handleClientMessage(msg);
    } catch (e) {
      console.error('[WS] 메시지 파싱 오류:', e.message);
    }
  });

  ws.on('close', () => {
    clients.delete(ws);
    console.log(`[WS] 클라이언트 해제 (남은 ${clients.size}명)`);
  });
});

function broadcast(data) {
  const json = JSON.stringify(data);
  for (const ws of clients) {
    if (ws.readyState === WebSocket.OPEN) ws.send(json);
  }
}

// ── X32 → 브라우저: OSC 수신 처리 ────────────────────────────────────────

udp.on('message', (buf) => {
  const msg = parseOSCMessage(buf);
  if (!msg) return;

  const { address, args } = msg;

  // 채널 페이더  /ch/01/mix/fader
  const chFader = address.match(/^\/ch\/(\d{2})\/mix\/fader$/);
  if (chFader) {
    broadcast({ type: 'ch_fader', ch: parseInt(chFader[1]), value: args[0]?.value ?? 0 });
    return;
  }

  // 채널 뮤트  /ch/01/mix/on
  const chMute = address.match(/^\/ch\/(\d{2})\/mix\/on$/);
  if (chMute) {
    broadcast({ type: 'ch_mute', ch: parseInt(chMute[1]), on: args[0]?.value === 1 });
    return;
  }

  // FX 센드 레벨  /ch/01/mix/05/level  (FX Bus 1 = bus 5)
  const fxSend = address.match(/^\/ch\/(\d{2})\/mix\/(\d{2})\/level$/);
  if (fxSend) {
    broadcast({ type: 'fx_send', ch: parseInt(fxSend[1]), bus: parseInt(fxSend[2]), value: args[0]?.value ?? 0 });
    return;
  }

  // 메인 페이더  /main/st/mix/fader
  if (address === '/main/st/mix/fader') {
    broadcast({ type: 'main_fader', value: args[0]?.value ?? 0 });
    return;
  }

  // 채널 이름  /ch/01/config/name
  const chName = address.match(/^\/ch\/(\d{2})\/config\/name$/);
  if (chName) {
    broadcast({ type: 'ch_name', ch: parseInt(chName[1]), name: args[0]?.value ?? '' });
    return;
  }

  // xinfo 응답
  if (address === '/xinfo') {
    broadcast({ type: 'xinfo', ip: args[0]?.value, name: args[1]?.value, model: args[2]?.value });
    return;
  }
});

// ── 브라우저 → X32: 명령 처리 ────────────────────────────────────────────

function handleClientMessage(msg) {
  switch (msg.type) {

    case 'set_ch_fader': {
      // msg.ch: 1-32, msg.value: 0.0~1.0
      const addr = `/ch/${String(msg.ch).padStart(2,'0')}/mix/fader`;
      sendToX32(addr, [{ type: 'f', value: clamp01(msg.value) }]);
      break;
    }

    case 'set_ch_mute': {
      const addr = `/ch/${String(msg.ch).padStart(2,'0')}/mix/on`;
      sendToX32(addr, [{ type: 'i', value: msg.on ? 1 : 0 }]);
      break;
    }

    case 'set_fx_send': {
      // bus: 5=FX1, 6=FX2, 7=FX3, 8=FX4
      const addr = `/ch/${String(msg.ch).padStart(2,'0')}/mix/${String(msg.bus).padStart(2,'0')}/level`;
      sendToX32(addr, [{ type: 'f', value: clamp01(msg.value) }]);
      break;
    }

    case 'set_main_fader': {
      sendToX32('/main/st/mix/fader', [{ type: 'f', value: clamp01(msg.value) }]);
      break;
    }

    case 'subscribe':
      subscribeX32();
      requestCurrentState();
      break;

    case 'ping':
      broadcast({ type: 'pong' });
      break;
  }
}

function requestCurrentState() {
  // 채널 1-16 페이더/뮤트/이름/FX센드 읽기
  for (let ch = 1; ch <= 16; ch++) {
    const c = String(ch).padStart(2, '0');
    sendToX32(`/ch/${c}/mix/fader`, []);
    sendToX32(`/ch/${c}/mix/on`, []);
    sendToX32(`/ch/${c}/config/name`, []);
    sendToX32(`/ch/${c}/mix/05/level`, []);  // FX1 send
  }
  sendToX32('/main/st/mix/fader', []);
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

// ── xremote 유지 (10초마다) ───────────────────────────────────────────────

setInterval(() => {
  if (clients.size > 0) subscribeX32();
}, 9000);

// ── 시작 ─────────────────────────────────────────────────────────────────

httpServer.listen(WS_PORT, () => {
  console.log('');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('  교회 X32 무선 믹서 컨트롤러');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`  X32 믹서 IP : ${X32_IP}`);
  console.log(`  브라우저 주소: http://localhost:${WS_PORT}`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('');
  console.log('  X32와 맥북이 같은 WiFi에 연결되어 있어야 합니다.');
  console.log('  X32 IP는 믹서 Setup > Network 메뉴에서 확인하세요.');
  console.log('');
});
