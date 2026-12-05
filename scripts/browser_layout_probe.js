// Evaluate against the rendered document. Scrolling containers may intentionally
// hide offscreen content. Truncated labels still need a way to read the full text.
({ touch = false } = {}) => {
  const tolerance = 2;
  const root = document.documentElement;
  const styles = new Map();
  const bounds = new Map();
  const result = { overflow: Math.max(0, root.scrollWidth - innerWidth), clipped: [], smallTargets: [] };
  const reported = new Set();

  function css(element) {
    if (!styles.has(element)) styles.set(element, getComputedStyle(element));
    return styles.get(element);
  }

  function box(element) {
    if (!bounds.has(element)) bounds.set(element, element.getBoundingClientRect());
    return bounds.get(element);
  }

  function describe(element) {
    const tag = element.tagName.toLowerCase();
    const id = element.id ? '#' + element.id : '';
    const classes = typeof element.className === 'string' ? element.className.split(/\s+/).filter(Boolean).slice(0, 8) : [];
    return tag + id + (classes.length ? '.' + classes.join('.') : '');
  }

  function label(element) {
    return (element.getAttribute('aria-label') || element.innerText || element.title || element.getAttribute('name') || '').trim().slice(0, 180);
  }

  function record(list, entry) {
    const key = JSON.stringify(entry);
    if (reported.has(key)) return;
    reported.add(key);
    list.push(entry);
  }

  function exposed(text, element, stop) {
    const normalized = text.replace(/\s+/g, ' ').trim();
    for (let here = element; here && here !== stop.parentElement; here = here.parentElement) {
      const alternate = here.getAttribute('title') || '';
      if (alternate.replace(/\s+/g, ' ').trim().includes(normalized)) return true;
    }
    // The truncating element can sit inside a labeled navigation control.
    const control = stop.closest('button, a[href], [role="button"]');
    return Boolean(control?.title?.replace(/\s+/g, ' ').includes(normalized));
  }

  // Range rectangles preserve the geometry of each laid-out line, including
  // the portion hidden by text-overflow. scrollWidth alone misses clipped text
  // inside a flex child whose own content box is wider than its parent.
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent.trim();
    const element = node.parentElement;
    if (!text || !element || element.closest('script, style, select, textarea, [hidden], .sr-only, [aria-hidden="true"]')) continue;
    if (css(element).visibility !== 'visible') continue;
    const closedDetails = element.closest('details:not([open])');
    if (closedDetails && !closedDetails.querySelector(':scope > summary')?.contains(element)) continue;
    // Visually hidden mobile table headings retain their accessible headers.
    const heading = element.closest('thead');
    if (heading && css(heading).clipPath !== 'none' && box(heading).width <= 2 && box(heading).height <= 2) continue;
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      if (rect.width < 1 || rect.height < 1) continue;
      let horizontalScroll = false;
      let verticalScroll = false;
      let clipped = null;
      let readable = false;
      for (let ancestor = element; ancestor && ancestor !== root && ancestor !== document.body; ancestor = ancestor.parentElement) {
        const style = css(ancestor);
        const outer = box(ancestor);
        if (['auto', 'scroll'].includes(style.overflowX) && ancestor.scrollWidth > ancestor.clientWidth + tolerance) horizontalScroll = true;
        if (['auto', 'scroll'].includes(style.overflowY) && ancestor.scrollHeight > ancestor.clientHeight + tolerance) verticalScroll = true;
        const outsideX = rect.left < outer.left - tolerance || rect.right > outer.right + tolerance;
        const outsideY = rect.top < outer.top - tolerance || rect.bottom > outer.bottom + tolerance;
        if ((!horizontalScroll && outsideX && ['hidden', 'clip'].includes(style.overflowX))
          || (!verticalScroll && outsideY && ['hidden', 'clip'].includes(style.overflowY))) {
          const deliberate = style.textOverflow === 'ellipsis' || style.webkitLineClamp !== 'none';
          if (deliberate && exposed(text, element, ancestor)) { readable = true; break; }
          clipped = ancestor;
          break;
        }
        if (ancestor.matches("dialog:modal")) break;
      }
      if (!readable && (clipped || (!horizontalScroll && (rect.left < -tolerance || rect.right > innerWidth + tolerance)))) {
        record(result.clipped, {
          text: text.slice(0, 180),
          element: describe(element),
          clippedBy: clipped ? describe(clipped) : 'viewport',
        });
        break;
      }
    }
  }

  if (touch) {
    for (const element of document.querySelectorAll('button, a[href], select, input:not([type="hidden"]), textarea, summary, [role="button"]')) {
      if (element.closest('[aria-hidden="true"], .sr-only') || css(element).visibility !== 'visible') continue;
      if (element.matches('a[href]') && css(element).display === 'inline') continue;
      if (element.matches(':disabled')) continue;
      const targets = [element, ...(element.labels ?? [])].map(box);
      const [rect] = targets;
      if (!rect.width || !rect.height) continue;
      if (!targets.some(area => area.width >= 43.5 && area.height >= 43.5)) {
        record(result.smallTargets, { label: label(element), element: describe(element), width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    }
  }
  return result;
}
