export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  const { style, ...rest } = props;
  if (style) node.style.cssText = style;
  Object.assign(node, rest);
  node.append(...children);
  return node;
}

let current;
export function toast(text, action) {
  current?.remove();
  const box = el('div', { role: 'status', style: 'position:fixed;left:16px;right:16px;bottom:76px;z-index:2147483600;display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:6px;background:#212121;color:#fff;font:14px/1.5 Inter,system-ui,sans-serif' },
    el('span', { style: 'flex:1;overflow-wrap:anywhere', textContent: text }));
  if (action) box.append(el('button', { type: 'button', textContent: action.label, style: 'border:0;background:transparent;color:#4db6ac;font-size:14px;padding:4px', onclick: () => { box.remove(); action.run(); } }));
  document.body.append(box);
  current = box;
  setTimeout(() => box.remove(), 6000);
}
