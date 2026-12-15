/* SafeMe: Offline Rescue — scroll-responsive 3D mesh network (Three.js).
   Strategy:
   - The page loads Three.js 0.170.0 via the single required CDN script tag. If that tag is
     unavailable (the UMD file was retired from recent three.js releases), this module loads
     the official 0.170.0 module build from the same CDN with a dynamic import — never npm.
   - WebGPU renderer is attempted first when navigator.gpu exists (three.webgpu.js build);
     any failure falls back to WebGL; total failure falls back to a CSS-only ambience layer.
   - The scene is a low-poly peer-to-peer mesh: node points, relay lines, and expanding
     pulse rings that rotate, expand, and shift perspective with scroll.
   - The render loop pauses when the tab is hidden and honors prefers-reduced-motion
     (single static frame, no scroll coupling). */
(function (global) {
  'use strict';

  var CDN = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/';
  var REDUCED = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function MeshMotion(canvas) {
    this.canvas = canvas;
    this.raf = 0;
    this.paused = false;
    this.disposed = false;
    this.scrollProgress = 0;
    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.group = null;
    this.waves = [];
    this.hubs = null;
    this.onScroll = this.onScroll.bind(this);
    this.onResize = this.onResize.bind(this);
    this.onVisibility = this.onVisibility.bind(this);
    this.tick = this.tick.bind(this);
  }

  MeshMotion.prototype.resolveThree = function () {
    var self = this;
    if (global.THREE) return Promise.resolve(global.THREE);
    return import(CDN + 'three.module.min.js')
      .catch(function () { return import(CDN + 'three.module.js'); })
      .catch(function () { return null; })
      .then(function (mod) { self.failed = !mod; return mod; });
  };

  MeshMotion.prototype.createRenderer = function (T) {
    var self = this;
    if (global.navigator && global.navigator.gpu) {
      return import(CDN + 'three.webgpu.js').then(function (gpuMod) {
        var renderer = new gpuMod.WebGPURenderer({
          canvas: self.canvas,
          antialias: true,
          alpha: true
        });
        return renderer.init().then(function () {
          return { renderer: renderer, T: gpuMod };
        });
      }).catch(function () {
        return self.createWebGlRenderer(T);
      });
    }
    return Promise.resolve(self.createWebGlRenderer(T));
  };

  MeshMotion.prototype.createWebGlRenderer = function (T) {
    var renderer = new T.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'low-power'
    });
    return { renderer: renderer, T: T };
  };

  MeshMotion.prototype.buildScene = function (T) {
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(52, global.innerWidth / global.innerHeight, 0.1, 100);
    this.camera.position.set(0, 0.4, 13);

    this.group = new T.Group();
    this.scene.add(this.group);

    var isMobile = global.innerWidth < 720;
    var nodeCount = isMobile ? 90 : 150;
    var radius = 4.2;

    var nodePositions = new Float32Array(nodeCount * 3);
    var nodeDirections = [];
    for (var i = 0; i < nodeCount; i++) {
      var theta = Math.random() * Math.PI * 2;
      var phi = Math.acos(2 * Math.random() - 1);
      var r = radius + Math.random() * 2.8;
      var x = r * Math.sin(phi) * Math.cos(theta);
      var y = (r * Math.sin(phi) * Math.sin(theta)) * 0.72;
      var z = r * Math.cos(phi);
      nodePositions[i * 3] = x;
      nodePositions[i * 3 + 1] = y;
      nodePositions[i * 3 + 2] = z;
      nodeDirections.push([x, y, z]);
    }

    var nodeGeometry = new T.BufferGeometry();
    nodeGeometry.setAttribute('position', new T.BufferAttribute(nodePositions, 3));
    var nodes = new T.Points(nodeGeometry, new T.PointsMaterial({
      color: 0x31405F,
      size: 0.085,
      transparent: true,
      opacity: 0.85,
      sizeAttenuation: true
    }));
    this.group.add(nodes);

    var hubPositions = [];
    for (var h = 0; h < nodeCount; h += 3) hubPositions.push(nodeDirections[h][0], nodeDirections[h][1], nodeDirections[h][2]);
    var hubGeometry = new T.BufferGeometry();
    hubGeometry.setAttribute('position', new T.BufferAttribute(new Float32Array(hubPositions), 3));
    this.hubs = new T.Points(hubGeometry, new T.PointsMaterial({
      color: 0xD87355,
      size: 0.16,
      transparent: true,
      opacity: 0.9,
      sizeAttenuation: true
    }));
    this.group.add(this.hubs);

    var linePositions = [];
    for (var a = 0; a < nodeCount; a++) {
      for (var b = a + 1; b < nodeCount; b++) {
        var dx = nodeDirections[a][0] - nodeDirections[b][0];
        var dy = nodeDirections[a][1] - nodeDirections[b][1];
        var dz = nodeDirections[a][2] - nodeDirections[b][2];
        if (dx * dx + dy * dy + dz * dz < 3.4) {
          linePositions.push(
            nodeDirections[a][0], nodeDirections[a][1], nodeDirections[a][2],
            nodeDirections[b][0], nodeDirections[b][1], nodeDirections[b][2]
          );
        }
      }
    }
    var lineGeometry = new T.BufferGeometry();
    lineGeometry.setAttribute('position', new T.BufferAttribute(new Float32Array(linePositions), 3));
    var lines = new T.LineSegments(lineGeometry, new T.LineBasicMaterial({
      color: 0x6E6A47,
      transparent: true,
      opacity: 0.3
    }));
    this.group.add(lines);

    this.waves = [];
    for (var w = 0; w < 3; w++) {
      var ring = new T.Mesh(
        new T.RingGeometry(0.97, 1.0, 72),
        new T.MeshBasicMaterial({
          color: 0xD87355,
          transparent: true,
          opacity: 0.3,
          side: T.DoubleSide,
          depthWrite: false
        })
      );
      ring.rotation.x = -Math.PI / 2.4;
      this.group.add(ring);
      this.waves.push(ring);
    }
  };

  MeshMotion.prototype.onScroll = function () {
    var doc = document.documentElement;
    var max = Math.max(1, (doc.scrollHeight - global.innerHeight));
    this.scrollProgress = Math.min(1, Math.max(0, global.scrollY / max));
  };

  MeshMotion.prototype.onResize = function () {
    if (!this.renderer || !this.camera) return;
    this.camera.aspect = global.innerWidth / global.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(global.innerWidth, global.innerHeight, false);
    this.renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
  };

  MeshMotion.prototype.onVisibility = function () {
    if (document.hidden) {
      this.paused = true;
      if (this.raf) global.cancelAnimationFrame(this.raf);
      this.raf = 0;
    } else if (!REDUCED && !this.disposed) {
      this.paused = false;
      this.raf = global.requestAnimationFrame(this.tick);
    }
  };

  MeshMotion.prototype.tick = function (time) {
    if (this.paused || this.disposed) return;
    var p = this.scrollProgress;
    var targetRotY = 0.5 + p * Math.PI * 1.6;
    var targetRotX = Math.sin(p * Math.PI) * 0.18 - 0.05;
    this.group.rotation.y += (targetRotY - this.group.rotation.y) * 0.055;
    this.group.rotation.x += (targetRotX - this.group.rotation.x) * 0.055;
    var s = 1 + p * 0.38;
    this.group.scale.x += (s - this.group.scale.x) * 0.05;
    this.group.scale.y += (s - this.group.scale.y) * 0.05;
    this.group.scale.z += (s - this.group.scale.z) * 0.05;
    this.camera.position.z += ((13 - p * 3.6) - this.camera.position.z) * 0.05;
    if (this.hubs) this.hubs.rotation.y -= 0.0011;

    var t = (time || 0) * 0.00025;
    for (var i = 0; i < this.waves.length; i++) {
      var phase = (t + i / this.waves.length) % 1;
      var scale = 1.6 + phase * 10;
      this.waves[i].scale.set(scale, scale, scale);
      this.waves[i].material.opacity = 0.34 * (1 - phase) * (0.45 + p * 0.55);
    }
    this.renderer.render(this.scene, this.camera);
    this.raf = global.requestAnimationFrame(this.tick);
  };

  MeshMotion.prototype.bind = function () {
    global.addEventListener('scroll', this.onScroll, { passive: true });
    global.addEventListener('resize', this.onResize, { passive: true });
    document.addEventListener('visibilitychange', this.onVisibility);
    global.addEventListener('pagehide', this.destroy.bind(this), { once: true });
    this.onScroll();
    this.onResize();
  };

  MeshMotion.prototype.start = function () {
    var self = this;
    return this.resolveThree().then(function (T) {
      if (self.disposed) return;
      if (!T || !T.Scene) {
        self.fallbackToCss();
        return;
      }
      return self.createRenderer(T).then(function (pack) {
        if (self.disposed) return;
        self.renderer = pack.renderer;
        self.buildScene(pack.T);
        if (REDUCED) {
          self.group.rotation.set(-0.05, 0.6, 0);
          self.renderer.render(self.scene, self.camera);
        } else {
          self.bind();
          self.raf = global.requestAnimationFrame(self.tick);
        }
      });
    }).catch(function () {
      self.fallbackToCss();
    });
  };

  MeshMotion.prototype.fallbackToCss = function () {
    document.body.classList.add('no-3d');
  };

  MeshMotion.prototype.destroy = function () {
    this.disposed = true;
    if (this.raf) global.cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.paused = true;
    global.removeEventListener('scroll', this.onScroll);
    global.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibility);
    if (this.renderer && typeof this.renderer.dispose === 'function') {
      try { this.renderer.dispose(); } catch (err) { /* already released */ }
    }
  };

  var instance = null;

  function init() {
    var canvas = document.getElementById('mesh-canvas');
    if (!canvas || instance) return;
    if (REDUCED) document.body.classList.add('reduced-motion');
    instance = new MeshMotion(canvas);
    instance.start();
  }

  global.SafeMe = global.SafeMe || {};
  global.SafeMe.Motion = {
    init: init,
    destroy: function () { if (instance) instance.destroy(); }
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
