/* SafeMe: Offline Rescue — Admin & Safety Command Dashboard logic.
   Demonstration-only login (sessionStorage), full CRUD for products/plans and
   microblog posts, a live incoming SOS queue fed by the public hero simulator,
   and a Reset Demo Data control. All data stays in browser localStorage. */
(function (global) {
  'use strict';

  var SafeMe = global.SafeMe = global.SafeMe || {};
  var Store = SafeMe.Store;
  var util = SafeMe.util;
  var DEMO_EMAIL = 'admin@safeme.demo';
  var DEMO_PASSWORD = 'safeme2026';
  var CATEGORIES = ['Preparedness', 'Product Release', 'Official Update', 'Field Report'];
  var state = { activeTab: 'products', pollTimer: 0 };
  var els = {};

  /* --------------------------------------------------------------- utilities */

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

  function wait(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function stateBlock(kind, title, text, actionHtml) {
    return '<div class="state-block is-' + kind + '">' +
      '<h3>' + title + '</h3>' +
      '<p>' + text + '</p>' +
      (actionHtml || '') +
      '</div>';
  }

  function skeletonRows(count) {
    var html = '<div class="table-scroll"><table class="data-table"><tbody>';
    for (var i = 0; i < count; i++) {
      html += '<tr><td><div class="skel-line skel-w80"></div></td><td><div class="skel-line skel-w40"></div></td><td><div class="skel-line skel-w60"></div></td></tr>';
    }
    return html + '</tbody></table></div>';
  }

  /* ------------------------------------------------------------------- modal */

  var modal = {
    lastFocus: null,
    open: function (html, onMount) {
      var root = document.getElementById('modal-root');
      if (!root) return;
      modal.lastFocus = document.activeElement;
      root.innerHTML = '<div class="modal modal-form" role="dialog" aria-modal="true">' +
        '<button type="button" class="modal-close" aria-label="Close dialog">' +
        '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg>' +
        '</button>' + html + '</div>';
      root.hidden = false;
      root.classList.add('is-open');
      document.body.style.overflow = 'hidden';
      var closeBtn = root.querySelector('.modal-close');
      closeBtn.focus();
      closeBtn.addEventListener('click', modal.close);
      root.querySelector('.modal').addEventListener('click', function (event) {
        if (event.target === root.querySelector('.modal')) modal.close();
      });
      root.addEventListener('keydown', modal.onKeydown);
      if (onMount) onMount(root);
    },
    onKeydown: function (event) {
      var root = document.getElementById('modal-root');
      if (event.key === 'Escape') modal.close();
      if (event.key === 'Tab' && root) {
        var focusables = root.querySelectorAll('button, a, input, select, textarea');
        if (!focusables.length) return;
        var first = focusables[0];
        var last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    },
    close: function () {
      var root = document.getElementById('modal-root');
      if (!root) return;
      root.classList.remove('is-open');
      root.hidden = true;
      root.innerHTML = '';
      document.body.style.overflow = '';
      if (modal.lastFocus && modal.lastFocus.focus) modal.lastFocus.focus();
    }
  };

  function confirmAction(title, message, confirmLabel) {
    return new Promise(function (resolve) {
      modal.open(
        '<h3 class="modal-title">' + util.escapeHtml(title) + '</h3>' +
        '<p class="modal-body-text">' + util.escapeHtml(message) + '</p>' +
        '<div class="modal-actions">' +
        '<button type="button" class="btn btn-danger" id="confirm-yes">' + util.escapeHtml(confirmLabel) + '</button>' +
        '<button type="button" class="btn btn-ghost" id="confirm-no">Cancel</button>' +
        '</div>',
        function (root) {
          root.querySelector('#confirm-yes').addEventListener('click', function () {
            modal.close();
            resolve(true);
          });
          root.querySelector('#confirm-no').addEventListener('click', function () {
            modal.close();
            resolve(false);
          });
        }
      );
    });
  }

  /* -------------------------------------------------------------------- auth */

  function showLogin() {
    els.login.hidden = false;
    els.app.hidden = true;
  }

  function showApp() {
    els.login.hidden = true;
    els.app.hidden = false;
    switchTab(state.activeTab);
    renderCurrent();
  }

  function handleLogin(event) {
    event.preventDefault();
    var email = els.email.value.trim().toLowerCase();
    var password = els.password.value;
    els.loginError.hidden = true;
    els.email.classList.remove('is-invalid');
    els.password.classList.remove('is-invalid');
    if (!email) {
      els.email.classList.add('is-invalid');
      els.loginError.textContent = 'Enter the demo email to continue.';
      els.loginError.hidden = false;
      return;
    }
    if (!password) {
      els.password.classList.add('is-invalid');
      els.loginError.textContent = 'Enter the demo password to continue.';
      els.loginError.hidden = false;
      return;
    }
    if (email !== DEMO_EMAIL || password !== DEMO_PASSWORD) {
      els.loginError.textContent = 'Invalid credentials. Use admin@safeme.demo / safeme2026.';
      els.loginError.hidden = false;
      return;
    }
    Store.setSession({ user: email, ts: Date.now() });
    toast('Signed in to the demo command console.', 'ok');
    showApp();
  }

  function handleLogout() {
    Store.clearSession();
    toast('Signed out.', 'info');
    showLogin();
  }

  /* -------------------------------------------------------------------- tabs */

  function switchTab(name) {
    state.activeTab = name;
    els.tabs.forEach(function (tab) {
      var isTarget = tab.dataset.tab === name;
      tab.classList.toggle('is-active', isTarget);
      tab.setAttribute('aria-selected', isTarget ? 'true' : 'false');
    });
    ['products', 'posts', 'sos'].forEach(function (panel) {
      document.getElementById('panel-' + panel).hidden = panel !== name;
    });
  }

  function renderCurrent() {
    if (state.activeTab === 'products') renderProductsAdmin();
    if (state.activeTab === 'posts') renderPostsAdmin();
    if (state.activeTab === 'sos') renderSosAdmin();
    renderCounts();
  }

  function renderCounts() {
    document.getElementById('count-products').textContent = String(Store.getProducts().length);
    document.getElementById('count-posts').textContent = String(Store.getPosts().length);
    var open = Store.getSosPackets().filter(function (p) { return !p.resolved; }).length;
    document.getElementById('count-sos').textContent = String(open);
  }

  /* ---------------------------------------------------------------- products */

  function renderProductsAdmin() {
    var host = els.productsAdmin;
    host.innerHTML = skeletonRows(3);
    wait(220).then(function () {
      if (!Store.isAvailable()) {
        host.innerHTML = stateBlock('error', 'Storage unavailable',
          'localStorage is blocked in this browser, so records cannot be read or written.');
        return;
      }
      var products = Store.getProducts();
      if (!products.length) {
        host.innerHTML = stateBlock('empty', 'No products or plans',
          'The catalog is empty. Create a plan or restore the demo seed.',
          '<button type="button" class="btn btn-primary" id="seed-products-btn">Restore demo plans</button>');
        document.getElementById('seed-products-btn').addEventListener('click', function () {
          Store.resetDemoData();
          renderCurrent();
          toast('Demo plans restored.', 'ok');
        });
        return;
      }
      var rows = products.map(function (product) {
        return '<tr>' +
          '<td><strong>' + util.escapeHtml(product.name) + '</strong><span class="row-sub">' + util.escapeHtml(product.tier) + '</span></td>' +
          '<td><span class="price-chip">' + util.escapeHtml(product.price) + '</span></td>' +
          '<td class="row-sub">' + util.escapeHtml(product.audience) + '</td>' +
          '<td><div class="row-actions">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="edit-product" data-id="' + util.escapeHtml(product.id) + '">Edit</button>' +
          '<button type="button" class="btn btn-danger btn-sm" data-action="delete-product" data-id="' + util.escapeHtml(product.id) + '">Delete</button>' +
          '</div></td></tr>';
      }).join('');
      host.innerHTML = '<div class="table-scroll"><table class="data-table">' +
        '<thead><tr><th scope="col">Product / plan</th><th scope="col">Price</th><th scope="col">Audience</th><th scope="col">Actions</th></tr></thead>' +
        '<tbody>' + rows + '</tbody></table></div>';
    });
  }

  function validateField(input, messageEl, condition, message) {
    if (condition) {
      input.classList.remove('is-invalid');
      messageEl.hidden = true;
      return true;
    }
    input.classList.add('is-invalid');
    messageEl.textContent = message;
    messageEl.hidden = false;
    return false;
  }

  function openProductForm(id) {
    var product = id ? Store.getProducts().find(function (p) { return p.id === id; }) : null;
    var isEdit = Boolean(product);
    modal.open(
      '<h3 class="modal-title">' + (isEdit ? 'Edit product / plan' : 'New product / plan') + '</h3>' +
      '<form id="product-form" class="form-grid" novalidate>' +
      '<div class="field field-span"><label for="pf-name">Name *</label>' +
      '<input id="pf-name" type="text" value="' + util.escapeHtml(product ? product.name : '') + '" required>' +
      '<p class="field-msg" hidden></p></div>' +
      '<div class="field"><label for="pf-price">Price label *</label>' +
      '<input id="pf-price" type="text" value="' + util.escapeHtml(product ? product.price : '') + '" placeholder="Free, Institutions, B2B…">' +
      '<p class="field-msg" hidden></p></div>' +
      '<div class="field"><label for="pf-tier">Tier / subtitle</label>' +
      '<input id="pf-tier" type="text" value="' + util.escapeHtml(product ? product.tier : '') + '"></div>' +
      '<div class="field field-span"><label for="pf-audience">Audience</label>' +
      '<input id="pf-audience" type="text" value="' + util.escapeHtml(product ? product.audience : '') + '"></div>' +
      '<div class="field field-span"><label for="pf-description">Description</label>' +
      '<textarea id="pf-description" rows="3">' + util.escapeHtml(product ? product.description : '') + '</textarea></div>' +
      '<div class="field field-span"><label for="pf-features">Features (one per line)</label>' +
      '<textarea id="pf-features" rows="5">' + util.escapeHtml(product ? product.features.join('\n') : '') + '</textarea></div>' +
      '<div class="modal-actions field-span">' +
      '<button type="submit" class="btn btn-primary">' + (isEdit ? 'Save changes' : 'Create product') + '</button>' +
      '<button type="button" class="btn btn-ghost modal-close-btn">Cancel</button>' +
      '</div></form>',
      function (root) {
        root.querySelector('.modal-close-btn').addEventListener('click', modal.close);
        root.querySelector('#product-form').addEventListener('submit', function (event) {
          event.preventDefault();
          var name = root.querySelector('#pf-name');
          var price = root.querySelector('#pf-price');
          var nameMsg = name.parentElement.querySelector('.field-msg');
          var priceMsg = price.parentElement.querySelector('.field-msg');
          var valid = true;
          valid = validateField(name, nameMsg, name.value.trim().length >= 2, 'Give the product a name (at least 2 characters).') && valid;
          valid = validateField(price, priceMsg, price.value.trim().length >= 1, 'A price label is required (e.g. Free, Institutions, B2B).') && valid;
          if (!valid) return;
          var patch = {
            name: name.value.trim(),
            price: price.value.trim(),
            tier: root.querySelector('#pf-tier').value.trim(),
            audience: root.querySelector('#pf-audience').value.trim(),
            description: root.querySelector('#pf-description').value.trim(),
            features: root.querySelector('#pf-features').value.split('\n').map(function (line) {
              return line.trim();
            }).filter(Boolean)
          };
          var ok = isEdit ? Store.updateProduct(product.id, patch) : Store.addProduct(Object.assign({ id: util.uid('plan') }, patch));
          modal.close();
          toast(ok ? (isEdit ? 'Product updated.' : 'Product created.') : 'Save failed — storage is not writable.', ok ? 'ok' : 'err');
          renderCurrent();
        });
      }
    );
  }

  function deleteProduct(id) {
    var product = Store.getProducts().find(function (p) { return p.id === id; });
    if (!product) return;
    confirmAction('Delete product', 'Delete “' + product.name + '” from the demo catalog? This cannot be undone.', 'Delete').then(function (yes) {
      if (!yes) return;
      var ok = Store.deleteProduct(id);
      toast(ok ? 'Product deleted.' : 'Delete failed — storage is not writable.', ok ? 'ok' : 'err');
      renderCurrent();
    });
  }

  /* ------------------------------------------------------------------- posts */

  function renderPostsAdmin() {
    var host = els.postsAdmin;
    host.innerHTML = skeletonRows(3);
    wait(220).then(function () {
      if (!Store.isAvailable()) {
        host.innerHTML = stateBlock('error', 'Storage unavailable',
          'localStorage is blocked in this browser, so updates cannot be read or written.');
        return;
      }
      var posts = Store.getPosts().slice().sort(function (a, b) {
        return (b.date || '').localeCompare(a.date || '');
      });
      if (!posts.length) {
        host.innerHTML = stateBlock('empty', 'No safety updates',
          'The microblog is empty. Publish an update or restore the demo seed.',
          '<button type="button" class="btn btn-primary" id="seed-posts-btn">Restore demo updates</button>');
        document.getElementById('seed-posts-btn').addEventListener('click', function () {
          Store.resetDemoData();
          renderCurrent();
          toast('Demo updates restored.', 'ok');
        });
        return;
      }
      var rows = posts.map(function (post) {
        return '<tr>' +
          '<td><strong>' + util.escapeHtml(post.title) + '</strong><span class="row-sub">' + util.escapeHtml(post.excerpt) + '</span></td>' +
          '<td><span class="tag-chip ' + tagClass(post.category) + '">' + util.escapeHtml(post.category) + '</span></td>' +
          '<td>' + util.escapeHtml(util.fmtDate(post.date)) + '</td>' +
          '<td><div class="row-actions">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="edit-post" data-id="' + util.escapeHtml(post.id) + '">Edit</button>' +
          '<button type="button" class="btn btn-danger btn-sm" data-action="delete-post" data-id="' + util.escapeHtml(post.id) + '">Delete</button>' +
          '</div></td></tr>';
      }).join('');
      host.innerHTML = '<div class="table-scroll"><table class="data-table">' +
        '<thead><tr><th scope="col">Update</th><th scope="col">Category</th><th scope="col">Date</th><th scope="col">Actions</th></tr></thead>' +
        '<tbody>' + rows + '</tbody></table></div>';
    });
  }

  function tagClass(category) {
    switch (category) {
      case 'Preparedness': return 'tag-preparedness';
      case 'Product Release': return 'tag-release';
      case 'Official Update': return 'tag-official';
      default: return 'tag-field';
    }
  }

  function openPostForm(id) {
    var post = id ? Store.getPosts().find(function (p) { return p.id === id; }) : null;
    var isEdit = Boolean(post);
    var today = new Date().toISOString().slice(0, 10);
    var options = CATEGORIES.map(function (category) {
      var selected = post && post.category === category ? ' selected' : (!post && category === 'Preparedness' ? ' selected' : '');
      return '<option value="' + category + '"' + selected + '>' + category + '</option>';
    }).join('');
    modal.open(
      '<h3 class="modal-title">' + (isEdit ? 'Edit safety update' : 'New safety update') + '</h3>' +
      '<form id="post-form" class="form-grid" novalidate>' +
      '<div class="field field-span"><label for="po-title">Title *</label>' +
      '<input id="po-title" type="text" value="' + util.escapeHtml(post ? post.title : '') + '">' +
      '<p class="field-msg" hidden></p></div>' +
      '<div class="field"><label for="po-category">Category *</label>' +
      '<select id="po-category">' + options + '</select></div>' +
      '<div class="field"><label for="po-date">Date *</label>' +
      '<input id="po-date" type="date" value="' + util.escapeHtml(post ? post.date : today) + '">' +
      '<p class="field-msg" hidden></p></div>' +
      '<div class="field field-span"><label for="po-excerpt">Excerpt *</label>' +
      '<textarea id="po-excerpt" rows="2">' + util.escapeHtml(post ? post.excerpt : '') + '</textarea>' +
      '<p class="field-msg" hidden></p></div>' +
      '<div class="field field-span"><label for="po-body">Body</label>' +
      '<textarea id="po-body" rows="6">' + util.escapeHtml(post ? post.body : '') + '</textarea></div>' +
      '<div class="modal-actions field-span">' +
      '<button type="submit" class="btn btn-primary">' + (isEdit ? 'Save changes' : 'Publish update') + '</button>' +
      '<button type="button" class="btn btn-ghost modal-close-btn">Cancel</button>' +
      '</div></form>',
      function (root) {
        root.querySelector('.modal-close-btn').addEventListener('click', modal.close);
        root.querySelector('#post-form').addEventListener('submit', function (event) {
          event.preventDefault();
          var title = root.querySelector('#po-title');
          var date = root.querySelector('#po-date');
          var excerpt = root.querySelector('#po-excerpt');
          var valid = true;
          valid = validateField(title, title.parentElement.querySelector('.field-msg'), title.value.trim().length >= 4, 'A title of at least 4 characters is required.') && valid;
          valid = validateField(date, date.parentElement.querySelector('.field-msg'), /^\d{4}-\d{2}-\d{2}$/.test(date.value), 'Pick a valid publication date.') && valid;
          valid = validateField(excerpt, excerpt.parentElement.querySelector('.field-msg'), excerpt.value.trim().length >= 10, 'Write a short excerpt (at least 10 characters).') && valid;
          if (!valid) return;
          var patch = {
            title: title.value.trim(),
            category: root.querySelector('#po-category').value,
            date: date.value,
            excerpt: excerpt.value.trim(),
            body: root.querySelector('#po-body').value.trim(),
            author: post && post.author ? post.author : 'Command Admin'
          };
          var ok = isEdit ? Store.updatePost(post.id, patch) : Store.addPost(Object.assign({ id: util.uid('post') }, patch));
          modal.close();
          toast(ok ? (isEdit ? 'Update saved.' : 'Update published.') : 'Save failed — storage is not writable.', ok ? 'ok' : 'err');
          renderCurrent();
        });
      }
    );
  }

  function deletePost(id) {
    var post = Store.getPosts().find(function (p) { return p.id === id; });
    if (!post) return;
    confirmAction('Delete update', 'Delete “' + post.title + '” from the microblog? This cannot be undone.', 'Delete').then(function (yes) {
      if (!yes) return;
      var ok = Store.deletePost(id);
      toast(ok ? 'Update deleted.' : 'Delete failed — storage is not writable.', ok ? 'ok' : 'err');
      renderCurrent();
    });
  }

  /* --------------------------------------------------------------- SOS queue */

  function sosChip(packet) {
    if (packet.sos === 'Need Evacuation') return 'chip-danger';
    if (packet.sos === 'Need Medicine/Water') return 'chip-warn';
    return 'chip-ok';
  }

  function renderSosAdmin() {
    var host = els.sosAdmin;
    if (!Store.isAvailable()) {
      host.innerHTML = stateBlock('error', 'Storage unavailable',
        'localStorage is blocked in this browser, so the SOS queue cannot be read.');
      return;
    }
    var packets = Store.getSosPackets();
    if (!packets.length) {
      host.innerHTML = stateBlock('empty', 'The queue is clear',
        'No incoming SOS packets. Open the public page, build a packet in the hero simulator, and save it — it appears here in real time.',
        '<a class="btn btn-primary" href="./index.html#simulator">Open the SOS simulator</a>');
      renderCounts();
      return;
    }
    var cards = packets.map(function (packet) {
      var statusChip = packet.resolved
        ? '<span class="chip chip-resolved">Resolved</span>'
        : '<span class="chip chip-new">New</span>';
      var coords = packet.lat + ', ' + packet.lng + (packet.acc ? ' (±' + packet.acc + ' m)' : '');
      return '<article class="queue-card' + (packet.resolved ? ' is-resolved' : '') + '">' +
        '<div class="queue-head">' +
        '<span class="mono queue-id">' + util.escapeHtml(packet.id) + '</span>' +
        statusChip + '</div>' +
        '<div class="queue-meta">' +
        '<span class="chip ' + sosChip(packet) + '">' + util.escapeHtml(packet.sos) + '</span>' +
        '<span class="chip chip-info">' + util.escapeHtml(packet.victims) + '</span>' +
        '<span class="queue-time">' + util.escapeHtml(util.fmtDateTime(packet.ts)) + ' · ' + util.escapeHtml(util.timeAgo(packet.ts)) + '</span>' +
        '</div>' +
        '<p class="queue-coords mono">' + util.escapeHtml(coords) + '</p>' +
        '<div class="row-actions">' +
        (packet.resolved
          ? '<span class="resolved-note">Incident marked resolved</span>'
          : '<button type="button" class="btn btn-olive btn-sm" data-action="resolve-sos" data-id="' + util.escapeHtml(packet.id) + '">Mark resolved</button>') +
        '<button type="button" class="btn btn-danger btn-sm" data-action="delete-sos" data-id="' + util.escapeHtml(packet.id) + '">Delete packet</button>' +
        '</div></article>';
    }).join('');
    host.innerHTML = '<div class="queue-grid">' + cards + '</div>';
    renderCounts();
  }

  /* ---------------------------------------------------------------- actions */

  function onHostClick(event) {
    var button = event.target.closest('button[data-action]');
    if (!button) return;
    var id = button.dataset.id;
    switch (button.dataset.action) {
      case 'edit-product': openProductForm(id); break;
      case 'delete-product': deleteProduct(id); break;
      case 'edit-post': openPostForm(id); break;
      case 'delete-post': deletePost(id); break;
      case 'resolve-sos':
        Store.markSosResolved(id);
        toast('Incident marked resolved.', 'ok');
        renderSosAdmin();
        break;
      case 'delete-sos':
        Store.deleteSosPacket(id);
        toast('Packet removed from the demo queue.', 'info');
        renderSosAdmin();
        break;
      default: break;
    }
  }

  function cacheEls() {
    els.login = document.getElementById('admin-login');
    els.app = document.getElementById('admin-app');
    els.form = document.getElementById('login-form');
    els.email = document.getElementById('login-email');
    els.password = document.getElementById('login-password');
    els.loginError = document.getElementById('login-error');
    els.productsAdmin = document.getElementById('products-admin');
    els.postsAdmin = document.getElementById('posts-admin');
    els.sosAdmin = document.getElementById('sos-admin');
    els.tabs = Array.prototype.slice.call(document.querySelectorAll('.tab'));
  }

  function bind() {
    if (!els.form) return;
    els.form.addEventListener('submit', handleLogin);
    document.getElementById('logout-btn').addEventListener('click', handleLogout);
    document.getElementById('reset-demo-btn').addEventListener('click', function () {
      confirmAction('Reset demo data', 'Restore the factory-seeded products and microblog posts? The SOS queue is not affected.', 'Reset now').then(function (yes) {
        if (!yes) return;
        var ok = Store.resetDemoData();
        renderCurrent();
        toast(ok ? 'Demo data restored to the factory seed.' : 'Reset failed — storage is not writable.', ok ? 'ok' : 'err');
      });
    });
    document.getElementById('new-product-btn').addEventListener('click', function () { openProductForm(null); });
    document.getElementById('new-post-btn').addEventListener('click', function () { openPostForm(null); });
    document.getElementById('clear-queue-btn').addEventListener('click', function () {
      confirmAction('Clear demo queue', 'Remove every packet currently in the incoming SOS queue?', 'Clear queue').then(function (yes) {
        if (!yes) return;
        var ok = Store.clearSosQueue();
        toast(ok ? 'Demo SOS queue cleared.' : 'Clear failed — storage is not writable.', ok ? 'ok' : 'err');
        renderSosAdmin();
      });
    });
    els.tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        switchTab(tab.dataset.tab);
        renderCurrent();
      });
    });
    els.productsAdmin.addEventListener('click', onHostClick);
    els.postsAdmin.addEventListener('click', onHostClick);
    els.sosAdmin.addEventListener('click', onHostClick);

    global.addEventListener(Store.CHANGE_EVENT, renderCounts);
    global.addEventListener('storage', function (event) {
      if (event.key === Store.KEYS.sos && state.activeTab === 'sos') renderSosAdmin();
      if (event.key) renderCounts();
    });
    clearInterval(state.pollTimer);
    state.pollTimer = setInterval(function () {
      if (!els.app.hidden) {
        renderCounts();
        if (state.activeTab === 'sos') renderSosAdmin();
      }
    }, 4000);
  }

  function init() {
    cacheEls();
    bind();
    if (!Store.isAvailable()) {
      els.loginError.textContent = 'This browser is blocking localStorage — the demo dashboard cannot persist data.';
      els.loginError.hidden = false;
    }
    if (Store.getSession()) showApp();
    else showLogin();
  }

  SafeMe.Admin = { init: init };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
