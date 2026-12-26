/* The way in to /new and back. Only the owner and the administrator see it. */
(function(global) {
  'use strict';
  var isNew = document.documentElement.dataset.ui === 'new';

  function go() { global.location.assign(isNew ? '/' : '/new'); }
  function button(parent, id, html) {
    if (!parent || document.getElementById(id)) return;
    var node = document.createElement('button');
    node.id = id; node.type = 'button'; node.innerHTML = html;
    // The surrounding menus close themselves on click; this one leaves the page.
    node.addEventListener('click', function(event) { event.stopPropagation(); go(); });
    return node;
  }
  function show() {
    var menu = document.getElementById('mapQuickPopoverMoreV249');
    var label = isNew ? '기본버전으로 가기' : '최신버전으로 가기';
    var entry = button(menu, 'versionSwitchV1', '<span>' + label + '</span>');
    if (entry) menu.insertBefore(entry, menu.querySelector('hr'));
    var grid = document.querySelector('#jsMobileMoreLayerV1 .jsm-more-grid-v1');
    var phone = button(grid, 'versionSwitchPhoneV1', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h13l-3-3M20 16H7l3 3"></path></svg><span><strong>' +
      (isNew ? '기본버전' : '최신버전') + '</strong><small>' + (isNew ? '예전 화면으로 돌아가기' : '새 화면으로 바꾸기') + '</small></span>');
    if (phone) grid.append(phone);
    var bar = button(document.querySelector('.filters'), isNew ? 'nvBasic' : 'versionSwitchBarV1', label);
    if (!bar) return;
    if (!isNew) {
      // Same look as the link beside it, only as wide as its own words.
      bar.className = 'customer-shortcut-v287';
      bar.style.cssText = 'flex:0 0 auto;width:auto;cursor:pointer';
    }
    document.querySelector('.filters .customer-shortcut-v287').after(bar);
  }

  // The server refuses /new to other accounts. This covers the moments when
  // it could not finish that check before sending the page.
  document.addEventListener('js-user-profile', function(event) {
    if (event.detail && /^(owner|admin)$/.test(event.detail.role)) show();
    else if (isNew) global.location.replace('/');
  });
})(window);
