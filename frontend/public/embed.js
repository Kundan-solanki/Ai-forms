(function () {
  var script = document.currentScript;
  if (!script) return;
  var url = script.getAttribute('data-form');
  if (!url) return;
  var container = document.querySelector('[data-aiforms-slug]');
  var iframe = document.createElement('iframe');
  iframe.src = url;
  iframe.style.width = '100%';
  iframe.style.minHeight = '680px';
  iframe.style.border = '1px solid #e4e4e7';
  iframe.style.borderRadius = '8px';
  if (container) {
    container.appendChild(iframe);
  } else {
    script.parentNode.insertBefore(iframe, script.nextSibling);
  }
})();
