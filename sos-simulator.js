/* SafeMe: Offline Rescue — interactive Offline SOS Simulator.
   Contains:
   - SafeMeQR: a self-contained QR Code generator (byte mode, versions 1–20, EC level M with L
     fallback, Reed–Solomon over GF(256), mask optimization) that renders to <canvas>.
   - RubbleWhistle: a 3200 Hz Web Audio beacon with vibrato, started only from a user gesture.
   - Simulator controller: victim count, GPS lock with explicit loading/ok/fallback/error states,
     SOS status selection, QR generation, packet persistence into localStorage.
   Exposes window.SafeMe.SafeMeQR and window.SafeMe.Simulator. */
(function (global) {
  'use strict';

  var SafeMe = global.SafeMe = global.SafeMe || {};
  var Store = SafeMe.Store;
  var util = SafeMe.util;

  /* ---------------------------------------------------------------- QR engine */

  var TOTAL_CODEWORDS = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346, 404, 466, 532, 581, 655, 733, 815, 901, 991, 1085];
  var ECC_PER_BLOCK = {
    L: [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28],
    M: [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26]
  };
  var BLOCK_COUNTS = {
    L: [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8],
    M: [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16]
  };

  function SafeMeQR(text) {
    this.text = String(text);
    var bytes = new TextEncoder().encode(this.text);
    var ecl = 'M';
    var version = 1;
    while (version <= 20 && SafeMeQR.byteCapacity(version, ecl) < bytes.length) version++;
    if (version > 20) {
      ecl = 'L';
      version = 1;
      while (version <= 20 && SafeMeQR.byteCapacity(version, ecl) < bytes.length) version++;
    }
    if (version > 20) throw new Error('SOS payload exceeds QR capacity (~850 bytes max).');

    this.version = version;
    this.ecl = ecl;
    this.size = version * 4 + 17;
    this.modules = [];
    this.isFunction = [];
    for (var y = 0; y < this.size; y++) {
      this.modules.push(new Array(this.size).fill(false));
      this.isFunction.push(new Array(this.size).fill(false));
    }

    var codewords = SafeMeQR.makeDataCodewords(bytes, version, ecl);
    this.drawFunctionPatterns();
    this.drawCodewords(codewords);

    var bestMask = 0;
    var bestPenalty = Infinity;
    for (var m = 0; m < 8; m++) {
      this.drawFormatBits(m);
      this.applyMask(m);
      var penalty = this.penaltyScore();
      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        bestMask = m;
      }
      this.applyMask(m);
    }
    this.mask = bestMask;
    this.applyMask(bestMask);
    this.drawFormatBits(bestMask);
  }

  SafeMeQR.prototype.isDark = function (x, y) {
    return this.modules[y][x];
  };

  SafeMeQR.rawModules = function (version) {
    var result = (16 * version + 128) * version + 64;
    if (version >= 2) {
      var numAlign = Math.floor(version / 7) + 2;
      result -= (25 * numAlign - 10) * numAlign - 55;
      if (version >= 7) result -= 36;
    }
    return result;
  };

  SafeMeQR.dataCodewordCount = function (version, ecl) {
    return Math.floor(SafeMeQR.rawModules(version) / 8) -
      ECC_PER_BLOCK[ecl][version] * BLOCK_COUNTS[ecl][version];
  };

  SafeMeQR.byteCapacity = function (version, ecl) {
    var ccBits = version < 10 ? 8 : 16;
    return Math.floor((SafeMeQR.dataCodewordCount(version, ecl) * 8 - 4 - ccBits) / 8);
  };

  SafeMeQR.alignmentPositions = function (version) {
    if (version === 1) return [];
    var numAlign = Math.floor(version / 7) + 2;
    var step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (numAlign * 2 - 2)) * 2;
    var size = version * 4 + 17;
    var pos = [6];
    for (var i = size - 7; pos.length < numAlign; i -= step) pos.splice(1, 0, i);
    return pos;
  };

  SafeMeQR.gfMul = function (x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11D);
      z ^= ((y >>> i) & 1) * x;
    }
    return z & 0xFF;
  };

  SafeMeQR.rsDivisor = function (degree) {
    var result = new Array(degree).fill(0);
    result[degree - 1] = 1;
    var root = 1;
    for (var i = 0; i < degree; i++) {
      for (var j = 0; j < result.length; j++) {
        result[j] = SafeMeQR.gfMul(result[j], root);
        if (j + 1 < result.length) result[j] ^= result[j + 1];
      }
      root = SafeMeQR.gfMul(root, 0x02);
    }
    return result;
  };

  SafeMeQR.rsRemainder = function (data, divisor) {
    var result = new Array(divisor.length).fill(0);
    for (var d = 0; d < data.length; d++) {
      var factor = data[d] ^ result.shift();
      result.push(0);
      for (var i = 0; i < divisor.length; i++) result[i] ^= SafeMeQR.gfMul(divisor[i], factor);
    }
    return result;
  };

  SafeMeQR.makeDataCodewords = function (bytes, version, ecl) {
    var capacityBits = SafeMeQR.dataCodewordCount(version, ecl) * 8;
    var bits = [];
    var push = function (value, length) {
      for (var i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
    };
    push(0b0100, 4);
    push(bytes.length, version < 10 ? 8 : 16);
    for (var b = 0; b < bytes.length; b++) push(bytes[b], 8);
    push(0, Math.min(4, capacityBits - bits.length));
    while (bits.length % 8 !== 0) bits.push(0);
    var codewords = [];
    for (var k = 0; k < bits.length; k += 8) {
      var byte = 0;
      for (var j = 0; j < 8; j++) byte = (byte << 1) | bits[k + j];
      codewords.push(byte);
    }
    for (var pad = 0xEC; codewords.length < capacityBits / 8; pad ^= 0xFD) codewords.push(pad);

    var numBlocks = BLOCK_COUNTS[ecl][version];
    var eccLen = ECC_PER_BLOCK[ecl][version];
    var shortLen = Math.floor(codewords.length / numBlocks);
    var numLongBlocks = codewords.length % numBlocks;
    var divisor = SafeMeQR.rsDivisor(eccLen);
    var blocks = [];
    var cursor = 0;
    for (var i = 0; i < numBlocks; i++) {
      var datLen = shortLen + (i >= numBlocks - numLongBlocks ? 1 : 0);
      var dat = codewords.slice(cursor, cursor + datLen);
      cursor += datLen;
      blocks.push({ dat: dat, ecc: SafeMeQR.rsRemainder(dat, divisor) });
    }
    var out = [];
    var maxDat = shortLen + (numLongBlocks > 0 ? 1 : 0);
    for (var col = 0; col < maxDat; col++) {
      for (var blockA = 0; blockA < numBlocks; blockA++) {
        if (col < blocks[blockA].dat.length) out.push(blocks[blockA].dat[col]);
      }
    }
    for (var eccCol = 0; eccCol < eccLen; eccCol++) {
      for (var blockB = 0; blockB < numBlocks; blockB++) out.push(blocks[blockB].ecc[eccCol]);
    }
    return out;
  };

  SafeMeQR.prototype.setFunction = function (x, y, dark) {
    this.modules[y][x] = dark;
    this.isFunction[y][x] = true;
  };

  SafeMeQR.prototype.drawFunctionPatterns = function () {
    var size = this.size;
    var corners = [[3, 3], [size - 4, 3], [3, size - 4]];
    for (var c = 0; c < corners.length; c++) {
      var cx = corners[c][0];
      var cy = corners[c][1];
      for (var dy = -4; dy <= 4; dy++) {
        for (var dx = -4; dx <= 4; dx++) {
          var x = cx + dx;
          var y = cy + dy;
          if (x < 0 || x >= size || y < 0 || y >= size) continue;
          var dist = Math.max(Math.abs(dx), Math.abs(dy));
          this.setFunction(x, y, dist !== 2 && dist !== 4);
        }
      }
    }
    for (var i = 8; i < size - 8; i++) {
      var dark = i % 2 === 0;
      if (!this.isFunction[6][i]) this.setFunction(i, 6, dark);
      if (!this.isFunction[i][6]) this.setFunction(6, i, dark);
    }
    var pos = SafeMeQR.alignmentPositions(this.version);
    for (var a = 0; a < pos.length; a++) {
      for (var b = 0; b < pos.length; b++) {
        var acx = pos[a];
        var acy = pos[b];
        var onFinder = (acx === 6 && acy === 6) || (acx === 6 && acy === size - 7) || (acx === size - 7 && acy === 6);
        if (onFinder) continue;
        for (var ady = -2; ady <= 2; ady++) {
          for (var adx = -2; adx <= 2; adx++) {
            this.setFunction(acx + adx, acy + ady, Math.max(Math.abs(adx), Math.abs(ady)) !== 1);
          }
        }
      }
    }
    this.drawFormatBits(0);
    if (this.version >= 7) this.drawVersionInfo();
  };

  SafeMeQR.prototype.drawVersionInfo = function () {
    var size = this.size;
    var rem = this.version;
    for (var i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
    var bits = (this.version << 12) | rem;
    for (var n = 0; n < 18; n++) {
      var bit = ((bits >>> n) & 1) !== 0;
      var a = size - 11 + (n % 3);
      var b = Math.floor(n / 3);
      this.setFunction(a, b, bit);
      this.setFunction(b, a, bit);
    }
  };

  SafeMeQR.prototype.drawFormatBits = function (mask) {
    var size = this.size;
    var eclBits = this.ecl === 'L' ? 0b01 : 0b00;
    var data = (eclBits << 3) | mask;
    var rem = data;
    for (var i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    var bits = ((data << 10) | rem) ^ 0x5412;
    var bit = function (n) { return ((bits >>> n) & 1) !== 0; };
    for (var n0 = 0; n0 <= 5; n0++) this.setFunction(8, n0, bit(n0));
    this.setFunction(8, 7, bit(6));
    this.setFunction(8, 8, bit(7));
    this.setFunction(7, 8, bit(8));
    for (var n1 = 9; n1 < 15; n1++) this.setFunction(14 - n1, 8, bit(n1));
    for (var n2 = 0; n2 <= 7; n2++) this.setFunction(size - 1 - n2, 8, bit(n2));
    for (var n3 = 8; n3 < 15; n3++) this.setFunction(8, size - 15 + n3, bit(n3));
    this.setFunction(8, size - 8, true);
  };

  SafeMeQR.prototype.drawCodewords = function (data) {
    var size = this.size;
    var totalBits = data.length * 8;
    var bitIndex = 0;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        for (var j = 0; j < 2; j++) {
          var x = right - j;
          var upward = ((right + 1) & 2) === 0;
          var y = upward ? size - 1 - vert : vert;
          if (!this.isFunction[y][x] && bitIndex < totalBits) {
            this.modules[y][x] = ((data[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) !== 0;
            bitIndex++;
          }
        }
      }
    }
  };

  SafeMeQR.prototype.applyMask = function (mask) {
    var size = this.size;
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        if (this.isFunction[y][x]) continue;
        var dark;
        switch (mask) {
          case 0: dark = (x + y) % 2 === 0; break;
          case 1: dark = y % 2 === 0; break;
          case 2: dark = x % 3 === 0; break;
          case 3: dark = (x + y) % 3 === 0; break;
          case 4: dark = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
          case 5: dark = ((x * y) % 2) + ((x * y) % 3) === 0; break;
          case 6: dark = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
          default: dark = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0; break;
        }
        this.modules[y][x] = this.modules[y][x] !== dark;
      }
    }
  };

  SafeMeQR.prototype.penaltyScore = function () {
    var size = this.size;
    var modules = this.modules;
    var result = 0;
    for (var y = 0; y < size; y++) {
      var runColor = modules[y][0];
      var runLen = 1;
      for (var x = 1; x < size; x++) {
        if (modules[y][x] === runColor) {
          runLen++;
          if (runLen === 5) result += 3;
          else if (runLen > 5) result++;
        } else {
          runColor = modules[y][x];
          runLen = 1;
        }
      }
    }
    for (var c = 0; c < size; c++) {
      var colColor = modules[0][c];
      var colLen = 1;
      for (var r = 1; r < size; r++) {
        if (modules[r][c] === colColor) {
          colLen++;
          if (colLen === 5) result += 3;
          else if (colLen > 5) result++;
        } else {
          colColor = modules[r][c];
          colLen = 1;
        }
      }
    }
    for (var by = 0; by < size - 1; by++) {
      for (var bx = 0; bx < size - 1; bx++) {
        var cell = modules[by][bx];
        if (cell === modules[by][bx + 1] && cell === modules[by + 1][bx] && cell === modules[by + 1][bx + 1]) result += 3;
      }
    }
    var patA = [true, false, true, true, true, false, true, false, false, false, false];
    var patB = [false, false, false, false, true, false, true, true, true, false, true];
    for (var ly = 0; ly < size; ly++) {
      for (var lx = 0; lx + 11 <= size; lx++) {
        var matchA = true;
        var matchB = true;
        for (var ka = 0; ka < 11; ka++) {
          var va = modules[ly][lx + ka];
          if (va !== patA[ka]) matchA = false;
          if (va !== patB[ka]) matchB = false;
        }
        if (matchA || matchB) result += 40;
      }
    }
    for (var sx = 0; sx < size; sx++) {
      for (var sy = 0; sy + 11 <= size; sy++) {
        var m3A = true;
        var m3B = true;
        for (var kb = 0; kb < 11; kb++) {
          var vb = modules[sy + kb][sx];
          if (vb !== patA[kb]) m3A = false;
          if (vb !== patB[kb]) m3B = false;
        }
        if (m3A || m3B) result += 40;
      }
    }
    var darkCount = 0;
    for (var fy = 0; fy < size; fy++) {
      for (var fx = 0; fx < size; fx++) if (modules[fy][fx]) darkCount++;
    }
    var total = size * size;
    var k = Math.ceil(Math.abs(darkCount * 20 - total * 10) / total) - 1;
    result += k * 10;
    return result;
  };

  /* ------------------------------------------------------- Rubble Whistle tone */

  function RubbleWhistle() {
    this.ctx = null;
    this.osc = null;
    this.vibrato = null;
    this.gain = null;
    this.running = false;
  }

  RubbleWhistle.prototype.start = function () {
    var self = this;
    if (self.running) return Promise.resolve(true);
    var AudioCtx = global.AudioContext || global.webkitAudioContext;
    if (!AudioCtx) return Promise.reject(new Error('Web Audio API is not supported in this browser.'));
    try {
      if (!self.ctx) self.ctx = new AudioCtx();
    } catch (err) {
      return Promise.reject(new Error('Audio output is unavailable in this browser.'));
    }
    var ctx = self.ctx;
    var now = ctx.currentTime;
    var osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 3200;
    var vibrato = ctx.createOscillator();
    vibrato.frequency.value = 5;
    var vibratoGain = ctx.createGain();
    vibratoGain.gain.value = 40;
    vibrato.connect(vibratoGain);
    vibratoGain.connect(osc.frequency);
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.22, now + 0.08);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    vibrato.start(now);
    self.osc = osc;
    self.vibrato = vibrato;
    self.gain = gain;
    self.running = true;
    if (ctx.state === 'suspended') {
      try { ctx.resume().catch(function () { /* audio resumes on next gesture */ }); } catch (err) { /* resume unavailable */ }
    }
    return Promise.resolve(true);
  };

  RubbleWhistle.prototype.stop = function () {
    if (!this.running || !this.ctx) return;
    var now = this.ctx.currentTime;
    try {
      this.gain.gain.cancelScheduledValues(now);
      this.gain.gain.setValueAtTime(Math.max(this.gain.gain.value, 0.0001), now);
      this.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
      this.osc.stop(now + 0.08);
      this.vibrato.stop(now + 0.08);
    } catch (err) {
      /* Nodes already torn down. */
    }
    this.running = false;
  };

  /* ----------------------------------------------------------- UI controller */

  var FALLBACK_COORDS = { lat: -5.147665, lng: 119.432712, label: 'Makassar demo coordinates' };
  var state = {
    coords: null,
    gpsTone: 'idle',
    sos: null,
    pendingPacket: null,
    whistleOn: false
  };
  var els = {};
  var whistle = new RubbleWhistle();

  function setStatus(el, tone, text) {
    if (!el) return;
    el.dataset.tone = tone;
    el.textContent = text;
  }

  function toast(message, tone) {
    var root = document.getElementById('toast-root');
    if (!root) return;
    var el = document.createElement('div');
    el.className = 'toast toast-' + (tone || 'ok');
    el.textContent = message;
    root.appendChild(el);
    requestAnimationFrame(function () { el.classList.add('show'); });
    setTimeout(function () {
      el.classList.remove('show');
      setTimeout(function () { el.remove(); }, 320);
    }, 3400);
  }

  function currentVictims() {
    var checked = els.form.querySelector('input[name="sim-victims"]:checked');
    return checked ? checked.value : '1 Person';
  }

  function lockGps() {
    var btn = els.gpsBtn;
    btn.disabled = true;
    setStatus(els.gpsStatus, 'loading', 'Locating — requesting browser GPS permission…');
    if (!global.navigator || !global.navigator.geolocation) {
      applyFallback('Geolocation unavailable in this browser — using fallback coordinates.');
      return;
    }
    var settled = false;
    var finish = function (coords, tone, message) {
      if (settled) return;
      settled = true;
      btn.disabled = false;
      state.coords = coords;
      state.gpsTone = tone;
      setStatus(els.gpsStatus, tone, message);
    };
    var timeoutId = setTimeout(function () {
      applyFallback('GPS lookup timed out — using fallback coordinates. Tap Lock My GPS to retry.');
    }, 9500);
    var success = function (position) {
      clearTimeout(timeoutId);
      var coords = {
        lat: Number(position.coords.latitude.toFixed(6)),
        lng: Number(position.coords.longitude.toFixed(6)),
        acc: Math.round(position.coords.accuracy)
      };
      finish(coords, 'ok', 'GPS locked: ' + coords.lat + ', ' + coords.lng + ' (±' + coords.acc + ' m).');
    };
    var failure = function () {
      clearTimeout(timeoutId);
      applyFallback('GPS permission denied or unavailable — using fallback coordinates. Tap Lock My GPS to retry.');
    };
    try {
      global.navigator.geolocation.getCurrentPosition(success, failure, {
        enableHighAccuracy: true,
        timeout: 9000,
        maximumAge: 30000
      });
    } catch (err) {
      clearTimeout(timeoutId);
      applyFallback('Geolocation could not start — using fallback coordinates.');
    }
  }

  function applyFallback(message) {
    els.gpsBtn.disabled = false;
    state.coords = FALLBACK_COORDS;
    state.gpsTone = 'fallback';
    setStatus(els.gpsStatus, 'fallback', message + ' Fallback: ' + FALLBACK_COORDS.lat + ', ' + FALLBACK_COORDS.lng + '.');
  }

  function selectSos(button) {
    var options = els.sosOptions.querySelectorAll('.sos-opt');
    for (var i = 0; i < options.length; i++) {
      options[i].classList.remove('is-selected');
      options[i].setAttribute('aria-pressed', 'false');
    }
    button.classList.add('is-selected');
    button.setAttribute('aria-pressed', 'true');
    state.sos = button.dataset.sos;
    els.sosError.hidden = true;
  }

  function buildPacket() {
    var coords = state.coords || FALLBACK_COORDS;
    return {
      id: util.uid('SM'),
      ts: Date.now(),
      lat: typeof coords.lat === 'number' ? coords.lat : FALLBACK_COORDS.lat,
      lng: typeof coords.lng === 'number' ? coords.lng : FALLBACK_COORDS.lng,
      acc: typeof coords.acc === 'number' ? coords.acc : null,
      victims: currentVictims(),
      sos: state.sos,
      relay: 'qr',
      resolved: false,
      source: 'hero-simulator'
    };
  }

  function drawQr(canvas, qr, targetPx) {
    var quiet = 4;
    var scale = Math.max(3, Math.floor(targetPx / (qr.size + quiet * 2)));
    var px = (qr.size + quiet * 2) * scale;
    canvas.width = px;
    canvas.height = px;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = '#0F1B36';
    for (var y = 0; y < qr.size; y++) {
      for (var x = 0; x < qr.size; x++) {
        if (qr.isDark(x, y)) ctx.fillRect((x + quiet) * scale, (y + quiet) * scale, scale, scale);
      }
    }
    var cssSize = Math.round(px * Math.min(1, (targetPx + 8) / px));
    canvas.style.width = cssSize + 'px';
    canvas.style.height = cssSize + 'px';
  }

  function generateQr() {
    if (!state.sos) {
      els.sosError.hidden = false;
      setStatus(els.saveStatus, 'err', 'Pick an SOS status first (step 3), then generate the QR packet.');
      return;
    }
    if (!Store.isAvailable()) {
      setStatus(els.saveStatus, 'err', 'Browser storage is blocked — enable localStorage to build packets.');
      return;
    }
    var packet = buildPacket();
    var payload = JSON.stringify({
      app: 'SafeMe', id: packet.id, ts: packet.ts, lat: packet.lat, lng: packet.lng,
      acc: packet.acc, victims: packet.victims, sos: packet.sos, relay: 'qr'
    });
    try {
      var qr = new SafeMeQR(payload);
      drawQr(els.qrCanvas, qr, 264);
      els.qrWrap.hidden = false;
      els.qrCaption.textContent = 'SOS QR ' + payload.length + ' bytes · QR v' + qr.version +
        ' · EC ' + qr.ecl + ' · offline courier relay';
      state.pendingPacket = packet;
      setStatus(els.saveStatus, 'ok', 'QR packet built. Save it to the device outbox or let a courier scan it.');
    } catch (err) {
      setStatus(els.saveStatus, 'err', 'QR generation failed: ' + err.message);
    }
  }

  function toggleWhistle() {
    if (!state.whistleOn) {
      whistle.start().then(function () {
        state.whistleOn = true;
        setWhistleUi(true);
      }).catch(function (err) {
        toast(err.message, 'err');
      });
    } else {
      whistle.stop();
      state.whistleOn = false;
      setWhistleUi(false);
    }
  }

  function setWhistleUi(on) {
    els.whistleBtn.classList.toggle('is-active', on);
    els.whistleBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    els.whistleBtn.textContent = on ? 'Rubble Whistle · On' : 'Rubble Whistle · Off';
  }

  function savePacket() {
    if (!state.sos) {
      els.sosError.hidden = false;
      setStatus(els.saveStatus, 'err', 'Pick an SOS status first (step 3).');
      return;
    }
    if (!state.pendingPacket) {
      setStatus(els.saveStatus, 'err', 'Generate the SOS QR first (step 4), then save the packet.');
      return;
    }
    var ok = Store.addSosPacket(state.pendingPacket);
    if (!ok) {
      setStatus(els.saveStatus, 'err', 'Saving failed — storage quota or privacy mode is blocking writes.');
      return;
    }
    var saved = state.pendingPacket;
    setStatus(els.saveStatus, 'ok', 'SOS packet ' + saved.id + ' saved to this device outbox — visible in the Command Admin live queue.');
    toast('SOS packet saved — open admin.html to see the live queue.', 'ok');
    renderOutbox();
    state.pendingPacket = null;
    els.qrWrap.hidden = true;
  }

  function renderOutbox() {
    var list = els.outboxList;
    list.innerHTML = '';
    if (!Store.isAvailable()) {
      var errLi = document.createElement('li');
      errLi.className = 'outbox-empty';
      errLi.textContent = 'Storage unavailable — the outbox cannot be shown in this browser.';
      list.appendChild(errLi);
      return;
    }
    var packets = Store.getSosPackets().slice(0, 3);
    if (!packets.length) {
      var li = document.createElement('li');
      li.className = 'outbox-empty';
      li.textContent = 'No packets saved yet — your first SOS will appear here.';
      list.appendChild(li);
      return;
    }
    packets.forEach(function (packet) {
      var li = document.createElement('li');
      li.className = 'outbox-item';
      var left = document.createElement('span');
      left.className = 'outbox-id mono';
      left.textContent = packet.id;
      var mid = document.createElement('span');
      mid.className = 'outbox-sos';
      mid.textContent = packet.sos;
      var right = document.createElement('span');
      right.className = 'outbox-time';
      right.textContent = util.timeAgo(packet.ts);
      li.appendChild(left);
      li.appendChild(mid);
      li.appendChild(right);
      list.appendChild(li);
    });
  }

  function cacheEls() {
    els.form = document.getElementById('simulator');
    els.gpsBtn = document.getElementById('sim-gps-btn');
    els.gpsStatus = document.getElementById('sim-gps-status');
    els.sosOptions = document.getElementById('sim-sos-options');
    els.sosError = document.getElementById('sim-sos-error');
    els.qrBtn = document.getElementById('sim-qr-btn');
    els.whistleBtn = document.getElementById('sim-whistle-btn');
    els.qrWrap = document.getElementById('sim-qr-wrap');
    els.qrCanvas = document.getElementById('sim-qr-canvas');
    els.qrCaption = document.getElementById('sim-qr-caption');
    els.saveBtn = document.getElementById('sim-save-btn');
    els.saveStatus = document.getElementById('sim-save-status');
    els.outboxList = document.getElementById('sim-outbox-list');
  }

  function bind() {
    if (!els.form) return;
    els.gpsBtn.addEventListener('click', lockGps);
    var options = els.sosOptions.querySelectorAll('.sos-opt');
    for (var i = 0; i < options.length; i++) {
      (function (button) {
        button.addEventListener('click', function () { selectSos(button); });
      })(options[i]);
    }
    els.qrBtn.addEventListener('click', generateQr);
    els.whistleBtn.addEventListener('click', toggleWhistle);
    els.saveBtn.addEventListener('click', savePacket);
    global.addEventListener('safeme:change', function (event) {
      if (event.detail && event.detail.keys && event.detail.keys.indexOf(Store.KEYS.sos) !== -1) {
        renderOutbox();
      }
    });
    global.addEventListener('storage', function (event) {
      if (event.key === Store.KEYS.sos) renderOutbox();
    });
  }

  function init() {
    cacheEls();
    bind();
    if (els.form) renderOutbox();
  }

  SafeMe.SafeMeQR = SafeMeQR;
  SafeMe.RubbleWhistle = RubbleWhistle;
  SafeMe.Simulator = { init: init, state: state, FALLBACK_COORDS: FALLBACK_COORDS };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
