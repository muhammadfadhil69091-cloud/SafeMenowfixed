/* SafeMe: Offline Rescue — public landing page logic.
   Renders the product/plan grid and the microblog from localStorage with explicit
   loading, empty, and error states; powers the detail modal, mobile navigation,
   and toast notifications. */
(function (global) {
  'use strict';

  var SafeMe = global.SafeMe = global.SafeMe || {};
  var Store = SafeMe.Store;
  var util = SafeMe.util;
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

  function skeletonGrid(count) {
    var html = '';
    for (var i = 0; i < count; i++) {
      html += '<div class="card-skel" aria-hidden="true">' +
        '<div class="skel-line skel-w40"></div>' +
        '<div class="skel-line skel-w80"></div>' +
        '<div class="skel-line"></div>' +
        '<div class="skel-line skel-w60"></div>' +
        '</div>';
    }
    return html;
  }

  function stateBlock(kind, title, text, actionHtml) {
    return '<div class="state-block is-' + kind + '">' +
      '<div class="state-icon" aria-hidden="true">' +
      (kind === 'error'
        ? '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l9.5 17H2.5L12 3z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.4" r="0.4"/></svg>'
        : '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M9 12h6"/></svg>') +
      '</div>' +
      '<h3>' + title + '</h3>' +
      '<p>' + text + '</p>' +
      (actionHtml || '') +
      '</div>';
  }

  function categoryClass(category) {
    switch (category) {
      case 'Preparedness': return 'tag-preparedness';
      case 'Product Release': return 'tag-release';
      case 'Official Update': return 'tag-official';
      default: return 'tag-field';
    }
  }

  /* ------------------------------------------------------------------- modal */

  var modal = {
    lastFocus: null,
    open: function (html) {
      var root = document.getElementById('modal-root');
      if (!root) return;
      modal.lastFocus = document.activeElement;
      root.innerHTML = '<div class="modal" role="dialog" aria-modal="true">' +
        '<button type="button" class="modal-close" aria-label="Close dialog">' +
        '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg>' +
        '</button>' + html + '</div>';
      root.hidden = false;
      root.classList.add('is-open');
      document.body.style.overflow = 'hidden';
      var closeBtn = root.querySelector('.modal-close');
      closeBtn.focus();
      root.querySelector('.modal').addEventListener('click', function (event) {
        if (event.target === root.querySelector('.modal')) modal.close();
      });
      closeBtn.addEventListener('click', modal.close);
      root.addEventListener('keydown', modal.onKeydown);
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

  /* --------------------------------------------------------------- products */

  function renderProducts() {
    var grid = els.productsGrid;
    grid.innerHTML = skeletonGrid(3);
    wait(280).then(function () {
      if (!Store.isAvailable()) {
        grid.innerHTML = stateBlock('error', 'Storage unavailable',
          'This browser is blocking localStorage, so the plan list cannot load.',
          '<button type="button" class="btn btn-ghost" id="products-retry">Retry</button>');
        bindRetry('products-retry', renderProducts);
        return;
      }
      var products;
      try {
        products = Store.getProducts();
      } catch (err) {
        grid.innerHTML = stateBlock('error', 'Could not read plans',
          'Stored plan data is unreadable in this browser.',
          '<button type="button" class="btn btn-ghost" id="products-retry">Retry</button>');
        bindRetry('products-retry', renderProducts);
        return;
      }
      if (!products.length) {
        grid.innerHTML = stateBlock('empty', 'No plans published yet',
          'The product grid is empty. Restore the demo plans to preview the showcase.',
          '<button type="button" class="btn btn-primary" id="products-restore">Restore demo content</button>');
        bindRetry('products-restore', function () {
          Store.resetDemoData();
          toast('Demo plans restored.', 'ok');
        });
        return;
      }
      var html = '';
      products.forEach(function (product) {
        var preview = product.features.slice(0, 3).map(function (feature) {
          return '<li>' + util.escapeHtml(feature) + '</li>';
        }).join('');
        html += '<article class="product-card card">' +
          '<div class="card-top"><h3>' + util.escapeHtml(product.name) + '</h3>' +
          '<span class="price-chip">' + util.escapeHtml(product.price) + '</span></div>' +
          '<p class="card-tier">' + util.escapeHtml(product.tier) + '</p>' +
          '<p class="card-audience">' + util.escapeHtml(product.audience) + '</p>' +
          '<ul class="card-features">' + preview + '</ul>' +
          '<button type="button" class="btn btn-dark btn-block product-details-btn" data-id="' + util.escapeHtml(product.id) + '">View details</button>' +
          '</article>';
      });
      grid.innerHTML = html;
    });
  }

  function bindRetry(id, handler) {
    var button = document.getElementById(id);
    if (button) button.addEventListener('click', handler);
  }

  function openProductModal(id) {
    var product = Store.getProducts().find(function (p) { return p.id === id; });
    if (!product) {
      toast('That plan no longer exists in the demo data.', 'err');
      renderProducts();
      return;
    }
    var features = product.features.map(function (feature) {
      return '<li>' + util.escapeHtml(feature) + '</li>';
    }).join('');
    modal.open(
      '<p class="modal-eyebrow">SafeMe Solutions</p>' +
      '<h3 class="modal-title">' + util.escapeHtml(product.name) + '</h3>' +
      '<div class="modal-meta"><span class="price-chip">' + util.escapeHtml(product.price) + '</span>' +
      '<span class="modal-tier">' + util.escapeHtml(product.tier) + '</span></div>' +
      '<p class="modal-body-text">' + util.escapeHtml(product.description) + '</p>' +
      '<h4 class="modal-subhead">What is included</h4>' +
      '<ul class="modal-features">' + features + '</ul>' +
      '<div class="modal-actions">' +
      '<button type="button" class="btn btn-primary" id="modal-demo-request">Request a demo</button>' +
      '<button type="button" class="btn btn-ghost modal-close-btn">Close</button>' +
      '</div>'
    );
    document.getElementById('modal-demo-request').addEventListener('click', function () {
      toast('Demo request captured locally — this preview runs without a backend.', 'ok');
      modal.close();
    });
    document.querySelector('.modal-close-btn').addEventListener('click', modal.close);
  }

  /* ------------------------------------------------------------------ posts */

  function renderPosts() {
    var grid = els.postsGrid;
    grid.innerHTML = skeletonGrid(3);
    wait(280).then(function () {
      if (!Store.isAvailable()) {
        grid.innerHTML = stateBlock('error', 'Storage unavailable',
          'This browser is blocking localStorage, so safety updates cannot load.',
          '<button type="button" class="btn btn-ghost" id="posts-retry">Retry</button>');
        bindRetry('posts-retry', renderPosts);
        return;
      }
      var posts;
      try {
        posts = Store.getPosts().slice().sort(function (a, b) {
          return (b.date || '').localeCompare(a.date || '');
        });
      } catch (err) {
        grid.innerHTML = stateBlock('error', 'Could not read updates',
          'Stored update data is unreadable in this browser.',
          '<button type="button" class="btn btn-ghost" id="posts-retry">Retry</button>');
        bindRetry('posts-retry', renderPosts);
        return;
      }
      if (!posts.length) {
        grid.innerHTML = stateBlock('empty', 'No safety updates yet',
          'The microblog is empty. Restore demo updates to preview the feed.',
          '<button type="button" class="btn btn-primary" id="posts-restore">Restore demo content</button>');
        bindRetry('posts-restore', function () {
          Store.resetDemoData();
          toast('Demo updates restored.', 'ok');
        });
        return;
      }
      var html = '';
      posts.slice(0, 6).forEach(function (post) {
        html += '<article class="post-card card">' +
          '<div class="card-meta"><span class="tag-chip ' + categoryClass(post.category) + '">' + util.escapeHtml(post.category) + '</span>' +
          '<time datetime="' + util.escapeHtml(post.date) + '">' + util.escapeHtml(util.fmtDate(post.date)) + '</time></div>' +
          '<h3>' + util.escapeHtml(post.title) + '</h3>' +
          '<p>' + util.escapeHtml(post.excerpt) + '</p>' +
          '<button type="button" class="text-link post-read-btn" data-id="' + util.escapeHtml(post.id) + '">Read update' +
          '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>' +
          '</button></article>';
      });
      grid.innerHTML = html;
    });
  }

  function openPostModal(id) {
    var post = Store.getPosts().find(function (p) { return p.id === id; });
    if (!post) {
      toast('That update no longer exists in the demo data.', 'err');
      renderPosts();
      return;
    }
    modal.open(
      '<div class="card-meta"><span class="tag-chip ' + categoryClass(post.category) + '">' + util.escapeHtml(post.category) + '</span>' +
      '<time datetime="' + util.escapeHtml(post.date) + '">' + util.escapeHtml(util.fmtDate(post.date)) + '</time>' +
      '<span class="modal-author">by ' + util.escapeHtml(post.author) + '</span></div>' +
      '<h3 class="modal-title">' + util.escapeHtml(post.title) + '</h3>' +
      '<p class="modal-body-text"><strong>' + util.escapeHtml(post.excerpt) + '</strong></p>' +
      '<p class="modal-body-text">' + util.escapeHtml(post.body) + '</p>' +
      '<div class="modal-actions">' +
      '<button type="button" class="btn btn-ghost modal-close-btn">Close</button>' +
      '</div>'
    );
    document.querySelector('.modal-close-btn').addEventListener('click', modal.close);
  }

  /* ------------------------------------------------------------- navigation */

  function bindNav() {
    var toggle = document.getElementById('nav-toggle');
    var header = document.querySelector('.site-header');
    if (toggle && header) {
      toggle.addEventListener('click', function () {
        var open = header.classList.toggle('nav-open');
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      document.querySelectorAll('.site-nav a').forEach(function (link) {
        link.addEventListener('click', function () {
          header.classList.remove('nav-open');
          toggle.setAttribute('aria-expanded', 'false');
        });
      });
    }
  }

  function init() {
    els.productsGrid = document.getElementById('products-grid');
    els.postsGrid = document.getElementById('posts-grid');
    if (!els.productsGrid && !els.postsGrid) return;

    bindNav();
    renderProducts();
    renderPosts();

    if (els.productsGrid) {
      els.productsGrid.addEventListener('click', function (event) {
        var button = event.target.closest('.product-details-btn');
        if (button) openProductModal(button.dataset.id);
      });
    }
    if (els.postsGrid) {
      els.postsGrid.addEventListener('click', function (event) {
        var button = event.target.closest('.post-read-btn');
        if (button) openPostModal(button.dataset.id);
      });
    }

    global.addEventListener(Store.CHANGE_EVENT, function (event) {
      if (!event.detail || !event.detail.keys) return;
      event.detail.keys.forEach(function (key) {
        if (key === Store.KEYS.products) renderProducts();
        if (key === Store.KEYS.posts) renderPosts();
      });
    });
    global.addEventListener('storage', function (event) {
      if (!event.key) return;
      if (event.key === Store.KEYS.products) renderProducts();
      if (event.key === Store.KEYS.posts) renderPosts();
    });
  }

  SafeMe.App = { init: init, toast: toast, modal: modal };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
