/* SafeMe: Offline Rescue — shared base module.
   Versioned localStorage persistence, demo seed data, cross-view events, small utilities.
   Loaded first by both pages; exposes window.SafeMe.Store and window.SafeMe.util. */
(function (global) {
  'use strict';

  var KEY_PREFIX = 'safeme.v1.';
  var KEYS = {
    products: KEY_PREFIX + 'products',
    posts: KEY_PREFIX + 'posts',
    sos: KEY_PREFIX + 'sos_packets',
    session: KEY_PREFIX + 'admin_session'
  };
  var CHANGE_EVENT = 'safeme:change';
  var SCHEMA_VERSION = 1;

  var SEED_PRODUCTS = [
    {
      id: 'citizen-app',
      name: 'SafeMe Citizen App',
      price: 'Free',
      tier: 'General Citizens & Families',
      audience: 'Everyday citizens, families, hikers, concert-goers',
      description: 'The offline rescue utility that lives on every phone. When towers fall, the app turns your device into a moving SOS beacon: lock GPS, mark victim count, and let the packet hop device-to-device until any phone finds signal.',
      features: [
        'Offline peer-to-peer SOS chat that survives full network blackouts',
        'Interactive SOS transmitter with GPS lock and victim count (1–15+ people)',
        'QR courier relay and 3200 Hz acoustic pulse for rubble and dead zones',
        'Collective victim reporter — one phone files SOS for children, elderly, and neighbors',
        'Rubble Whistle beacon tone that rescuers can locate by ear'
      ]
    },
    {
      id: 'partner-sdk',
      name: 'SafeMe Partner SDK',
      price: 'Institutions',
      tier: 'Embeddable < 2 MB SDK',
      audience: 'Weather, local news, campus and municipal app publishers',
      description: 'Embed SafeMe into the apps people already open daily. Under 2 MB, zero background battery drain, and automatic multi-app arbitration so only one device instance ever runs the relay.',
      features: [
        'Under 2 MB footprint with zero-idle-drain triggers',
        'Automatic multi-app arbitration across every installed SafeMe-powered app',
        'QR / acoustic / peer-sync relay engine shared by all partner apps',
        'White-label SOS transmitter and victim reporter UI components',
        'One-line activation for earthquake, flood, and blackout event modes'
      ]
    },
    {
      id: 'enterprise-command',
      name: 'SafeMe Enterprise Command',
      price: 'B2B',
      tier: 'Insurance · Industry · SAR & BPBD',
      audience: 'Insurance providers, mining and industrial sites, high-rise buildings, universities, SAR/BPBD teams',
      description: 'The operational Safety & Incident Command Dashboard. Live incoming SOS packets, collective victim counts, and zone triage for professional rescue coordination — no hardware procurement required.',
      features: [
        'Live incoming SOS packet monitor with resolve workflow',
        'Collective victim count aggregation per incident zone',
        'Zone triage, incident assignment, and response status tracking',
        'Verified digital signatures protecting official evacuation routes',
        'Audit-ready incident exports for insurers and regulators'
      ]
    }
  ];

  var SEED_POSTS = [
    {
      id: 'post-quake-habits',
      title: 'Five Offline Habits to Save on Every Family Phone Before the Next Quake',
      category: 'Preparedness',
      date: '2026-12-02',
      author: 'SafeMe Editorial',
      excerpt: 'Printed maps dissolve in floodwater and cloud backups die with the network. These five offline-first habits take ten minutes to set up and keep working when every tower is down.',
      body: 'When the ground stops shaking, the network usually does not come back for hours. Every family phone should be able to work alone. First, lock your home GPS coordinates into the SafeMe transmitter once a month so the packet builds instantly under stress. Second, agree on a family code word set for "evacuate", "need water", and "we are safe" — the SOS statuses map straight onto them. Third, rehearse one QR courier relay: generate the code, walk it to a second phone, scan, forward. Fourth, keep the Rubble Whistle test in your monthly drill so children recognize the 3200 Hz tone. Fifth, empty your device outbox after every drill so a real packet never sits behind stale demo data. Offline readiness is a habit, not a purchase.'
    },
    {
      id: 'post-sdk-1-4',
      title: 'SafeMe SDK v1.4: Acoustic Relay Now Survives Airplane Mode',
      category: 'Product Release',
      date: '2026-11-18',
      author: 'SafeMe Engineering',
      excerpt: 'The new acoustic courier encodes SOS packets into 3200 Hz pulse trains that any nearby microphone can catch — even with radios, Bluetooth, and Wi-Fi fully switched off.',
      body: 'Version 1.4 of the partner SDK ships the narrowband acoustic courier as a default relay mode. Packets are serialized into frequency-shift pulse trains centered on 3200 Hz, sized under two kilobits, and decodable by any phone within a few meters — no pairing, no radios, no permissions beyond the microphone the device already grants. Multi-app arbitration now negotiates relay duty across every installed partner app in under 200 milliseconds, so a municipal app, a campus app, and SafeMe Citizen on the same handset never double-send a packet. The relay engine remains under the 2 MB embed budget, and zero-idle-drain triggers keep battery cost at effectively nothing until an event is declared.'
    },
    {
      id: 'post-makassar-drill',
      title: 'Makassar Blackout Drill: 84% of Offline SOS Packets Reached Command in Under 90 Seconds',
      category: 'Official Update',
      date: '2026-10-27',
      author: 'SafeMe Field Team',
      excerpt: 'During October’s city-wide grid-down exercise, 212 volunteer devices relayed 1,380 SOS packets across six districts with zero connectivity — no towers, no internet, no hardware.',
      body: 'The October blackout drill cut all cellular and internet service across six Makassar districts for two hours. Volunteers carried ordinary smartphones running SafeMe Citizen plus three partner apps, and coordinated rescue role-players representing SAR and BPBD teams. Of 1,380 packets generated, 84 percent reached the Incident Command Dashboard in under 90 seconds purely by QR courier hops, acoustic relays, and outbox uploads from the first devices to regain signal. The remaining packets were resolved within eight minutes. Collective victim reporting proved decisive: 41 simulated households without working phones were filed through 17 neighbor devices. Full methodology and per-district timings are available to enterprise and agency partners on request.'
    }
  ];

  function isAvailable() {
    try {
      var probe = KEY_PREFIX + 'probe';
      global.localStorage.setItem(probe, '1');
      global.localStorage.removeItem(probe);
      return true;
    } catch (err) {
      return false;
    }
  }

  function emit(keys) {
    try {
      global.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { keys: keys } }));
    } catch (err) {
      /* CustomEvent unavailable in very old engines — polling keeps views fresh. */
    }
  }

  function readBox(key) {
    try {
      var raw = global.localStorage.getItem(key);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (err) {
      return null;
    }
  }

  function writeBox(key, items, silent) {
    try {
      global.localStorage.setItem(key, JSON.stringify({ _v: SCHEMA_VERSION, items: items }));
      if (!silent) emit([key]);
      return true;
    } catch (err) {
      return false;
    }
  }

  function readCollection(key, seed) {
    var box = readBox(key);
    if (box && box._v === SCHEMA_VERSION && Array.isArray(box.items)) {
      return box.items;
    }
    writeBox(key, seed, true);
    return seed.slice();
  }

  var Store = {
    KEYS: KEYS,
    CHANGE_EVENT: CHANGE_EVENT,
    isAvailable: isAvailable,

    getProducts: function () {
      return readCollection(KEYS.products, SEED_PRODUCTS);
    },
    saveProducts: function (items) {
      return writeBox(KEYS.products, items);
    },
    addProduct: function (item) {
      var items = Store.getProducts();
      items.push(item);
      return writeBox(KEYS.products, items);
    },
    updateProduct: function (id, patch) {
      var items = Store.getProducts();
      var index = items.findIndex(function (p) { return p.id === id; });
      if (index === -1) return false;
      items[index] = Object.assign({}, items[index], patch, { id: id });
      return writeBox(KEYS.products, items);
    },
    deleteProduct: function (id) {
      var items = Store.getProducts().filter(function (p) { return p.id !== id; });
      return writeBox(KEYS.products, items);
    },

    getPosts: function () {
      return readCollection(KEYS.posts, SEED_POSTS);
    },
    savePosts: function (items) {
      return writeBox(KEYS.posts, items);
    },
    addPost: function (item) {
      var items = Store.getPosts();
      items.push(item);
      return writeBox(KEYS.posts, items);
    },
    updatePost: function (id, patch) {
      var items = Store.getPosts();
      var index = items.findIndex(function (p) { return p.id === id; });
      if (index === -1) return false;
      items[index] = Object.assign({}, items[index], patch, { id: id });
      return writeBox(KEYS.posts, items);
    },
    deletePost: function (id) {
      var items = Store.getPosts().filter(function (p) { return p.id !== id; });
      return writeBox(KEYS.posts, items);
    },

    getSosPackets: function () {
      return readCollection(KEYS.sos, []);
    },
    addSosPacket: function (packet) {
      var items = Store.getSosPackets();
      items.unshift(packet);
      return writeBox(KEYS.sos, items);
    },
    markSosResolved: function (id) {
      var items = Store.getSosPackets();
      var index = items.findIndex(function (p) { return p.id === id; });
      if (index === -1) return false;
      items[index].resolved = true;
      return writeBox(KEYS.sos, items);
    },
    deleteSosPacket: function (id) {
      var items = Store.getSosPackets().filter(function (p) { return p.id !== id; });
      return writeBox(KEYS.sos, items);
    },
    clearSosQueue: function () {
      return writeBox(KEYS.sos, []);
    },

    resetDemoData: function () {
      var okProducts = writeBox(KEYS.products, SEED_PRODUCTS);
      var okPosts = writeBox(KEYS.posts, SEED_POSTS);
      return okProducts && okPosts;
    },

    getSession: function () {
      try {
        var raw = global.sessionStorage.getItem(KEYS.session);
        return raw ? JSON.parse(raw) : null;
      } catch (err) {
        return null;
      }
    },
    setSession: function (session) {
      try {
        global.sessionStorage.setItem(KEYS.session, JSON.stringify(session));
        return true;
      } catch (err) {
        return false;
      }
    },
    clearSession: function () {
      try {
        global.sessionStorage.removeItem(KEYS.session);
      } catch (err) {
        /* Session already gone. */
      }
    }
  };

  var util = {
    uid: function (prefix) {
      return (prefix || 'id') + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    },
    escapeHtml: function (value) {
      return String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    },
    fmtDateTime: function (ts) {
      try {
        return new Date(ts).toLocaleString('en-GB', {
          day: '2-digit', month: 'short', year: 'numeric',
          hour: '2-digit', minute: '2-digit'
        });
      } catch (err) {
        return String(ts);
      }
    },
    fmtDate: function (iso) {
      try {
        return new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', {
          day: '2-digit', month: 'short', year: 'numeric'
        });
      } catch (err) {
        return String(iso);
      }
    },
    timeAgo: function (ts) {
      var diff = Math.max(0, Date.now() - ts);
      var minutes = Math.floor(diff / 60000);
      if (minutes < 1) return 'just now';
      if (minutes === 1) return '1 min ago';
      if (minutes < 60) return minutes + ' min ago';
      var hours = Math.floor(minutes / 60);
      if (hours === 1) return '1 hour ago';
      if (hours < 24) return hours + ' hours ago';
      return Math.floor(hours / 24) + ' days ago';
    }
  };

  global.SafeMe = global.SafeMe || {};
  global.SafeMe.Store = Store;
  global.SafeMe.util = util;
})(typeof window !== 'undefined' ? window : globalThis);
