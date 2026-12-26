import type { PickedElement } from '../node/protocol'
import { LINE_ATTR } from '../node/line-attr.mjs'

// Finds what the user points at: something written in the slide (marked with its
// lines by node/markdown.mjs) or a component used in it. What the layout or the
// theme adds is neither, so it cannot be picked.

export interface Pick {
  el: Element
  info: PickedElement
}

/** The parts of Vue's internal instance used here. Vue sets them on elements in dev. */
interface Instance {
  type: { __name?: string, name?: string, __file?: string }
  vnode: { ctx: Instance | null }
  subTree?: { el: unknown }
  parent: Instance | null
}

const SLIDE_FILE = /__slidev_\d+\.md$/
const LINED = `[${LINE_ATTR}]`
/** Components that Slidev makes out of plain Markdown, by what the user wrote. */
const MARKDOWN_COMPONENTS: Record<string, string> = {
  CodeBlockWrapper: 'code block',
  ShikiMagicMove: 'code block',
  KaTexBlockWrapper: 'formula',
}

function pageOf(el: Element, no: number) {
  const page = el.closest('.slidev-page')
  const pageNo = page?.getAttribute('data-slidev-no')
  // The presenter view also shows the next slide.
  return pageNo == null || Number(pageNo) === no ? page : null
}

/** The innermost component around `el` that the slide itself uses. */
function componentOf(el: Element, page: Element) {
  let node: Element | null = el
  while (node && !('__vueParentComponent' in node))
    node = node.parentElement
  let instance = (node as { __vueParentComponent?: Instance } | null)?.__vueParentComponent ?? null
  for (; instance; instance = instance.parent) {
    const file = instance.type.__file ?? ''
    if (SLIDE_FILE.test(file))
      return null
    const root = instance.subTree?.el
    if (root instanceof Element && root.contains(el) && page.contains(root) && root !== page
      && SLIDE_FILE.test(instance.vnode.ctx?.type.__file ?? '') && !/[\\/]layouts[\\/]/.test(file))
      return { root, name: instance.type.__name ?? instance.type.name, file }
  }
  return null
}

/** Which use of a component on the page `root` is, and how many there are. */
function nthOf(root: Element, name: string, page: Element): [number, number] | undefined {
  const roots = new Set<Element>()
  for (const el of page.querySelectorAll('*')) {
    const found = '__vueParentComponent' in el ? componentOf(el, page) : null
    if (found?.name === name)
      roots.add(found.root)
  }
  const index = [...roots].indexOf(root)
  return index < 0 ? undefined : [index, roots.size]
}

export function pick(from: Element, no: number): Pick | null {
  const page = pageOf(from, no)
  if (!page)
    return null
  // Drawings and formulas are picked whole, not by their inner parts.
  let whole = from.closest('.katex') ?? from
  for (let svg = whole.closest('svg'); svg; svg = whole.parentElement?.closest('svg') ?? null)
    whole = svg
  let lined = whole.closest(LINED)
  if (lined && !page.contains(lined))
    lined = null
  const component = componentOf(from, page)
  if (!lined && !component)
    return null

  let el: Element
  let used = component
  if (component && (!lined || lined.contains(component.root))) {
    el = component.root
  }
  else {
    used = null
    // So is code.
    el = from.closest('pre') ? lined! : whole
  }

  const media = el.matches('img, video, iframe') ? el : el.querySelector('img, video, iframe')
  const text = ((el as HTMLElement).innerText || media?.getAttribute('alt') || '').replace(/\s+/g, ' ').trim().slice(0, 200)
  // Vite turns small images into data: URLs, which say nothing about the source.
  const src = media?.getAttribute('src')
  const name = used?.name
  // The line of an HTML element around a component is not the component's.
  const own = !used || lined === el
  const lines = own ? lined?.getAttribute(LINE_ATTR)?.split('-').map(Number) : undefined
  return {
    el,
    info: {
      tag: el.tagName.toLowerCase(),
      classes: el.getAttribute('class')?.slice(0, 200) || undefined,
      text: text || undefined,
      src: src && !src.startsWith('data:') ? src.slice(0, 300) : undefined,
      component: name && !(name in MARKDOWN_COMPONENTS) ? name : undefined,
      kind: name ? MARKDOWN_COMPONENTS[name] : undefined,
      // A component that comes with Slidev or a package is not one to edit.
      componentFile: used && !used.file.includes('node_modules') ? used.file || undefined : undefined,
      nth: used && !own && name ? nthOf(el, name, page) : undefined,
      lines: lines?.length === 2 && lines.every(Number.isInteger) ? [lines[0], lines[1]] : undefined,
    },
  }
}

export function pickAt(x: number, y: number, no: number): Pick | null {
  for (const el of document.elementsFromPoint(x, y)) {
    const found = pick(el, no)
    if (found)
      return found
  }
  return null
}

/** The next larger thing around a pick, such as the list around an item. */
export function pickAround(current: Pick, no: number): Pick | null {
  for (let el = current.el.parentElement; el; el = el.parentElement) {
    const found = pick(el, no)
    if (found && found.el !== current.el && found.el.contains(current.el))
      return found
  }
  return null
}

/** Finds the element of an earlier pick again, after the page was drawn anew. */
export function locate(info: PickedElement, no: number): Element | null {
  let similar: Element | null = null
  for (const page of document.querySelectorAll('.slidev-page')) {
    for (const el of page.querySelectorAll(info.tag)) {
      const found = pick(el, no)
      if (found?.el !== el || found.info.text !== info.text || found.info.component !== info.component || found.info.src !== info.src)
        continue
      if (String(found.info.lines) === String(info.lines) && String(found.info.nth) === String(info.nth))
        return el
      similar ??= el
    }
  }
  return similar
}
