// Small, dependency-free DOM + control widgets. Controls return handles so the
// app can update their displayed value when state changes elsewhere.

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Omit<HTMLElementTagNameMap[K], 'style' | 'dataset'>> & {
    class?: string;
    style?: string;
    dataset?: Record<string, string>;
  } = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  const { class: className, dataset, style, ...rest } = props as Record<string, unknown>;
  if (className) node.className = className as string;
  if (dataset) for (const [k, v] of Object.entries(dataset)) node.dataset[k] = v;
  if (typeof style === 'string') node.style.cssText = style;
  Object.assign(node, rest);
  for (const c of children) node.append(typeof c === 'string' ? document.createTextNode(c) : c);
  return node;
}

export function clear(node: Node): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export interface SliderOpts {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  unit?: string;
  format?: (v: number) => string;
  onInput: (v: number) => void;
  title?: string;
}

export interface SliderHandle {
  root: HTMLElement;
  input: HTMLInputElement;
  setValue: (v: number) => void;
}

export function slider(opts: SliderOpts): SliderHandle {
  const id = `sl-${Math.random().toString(36).slice(2, 8)}`;
  const fmt = opts.format ?? ((v: number) => `${v}${opts.unit ?? ''}`);
  const valueEl = el('span', { class: 'ctl-value' }, [fmt(opts.value)]);
  const input = el('input', {
    type: 'range',
    id,
    min: String(opts.min),
    max: String(opts.max),
    step: String(opts.step),
    value: String(opts.value),
  }) as HTMLInputElement;
  input.setAttribute('aria-label', opts.label);
  input.addEventListener('input', () => {
    const v = parseFloat(input.value);
    valueEl.textContent = fmt(v);
    opts.onInput(v);
  });
  const label = el('label', { class: 'ctl-label', htmlFor: id }, [opts.label]);
  const root = el('div', { class: 'ctl ctl-slider', title: opts.title ?? '' }, [
    el('div', { class: 'ctl-head' }, [label, valueEl]),
    input,
  ]);
  return {
    root,
    input,
    setValue: (v: number) => {
      input.value = String(v);
      valueEl.textContent = fmt(v);
    },
  };
}

export interface SelectOpts {
  label: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
}

export function selectControl(opts: SelectOpts): { root: HTMLElement; select: HTMLSelectElement } {
  const id = `se-${Math.random().toString(36).slice(2, 8)}`;
  const select = el('select', { id }) as HTMLSelectElement;
  for (const o of opts.options) {
    select.append(el('option', { value: o.value }, [o.label]));
  }
  select.value = opts.value;
  select.setAttribute('aria-label', opts.label);
  select.addEventListener('change', () => opts.onChange(select.value));
  const root = el('div', { class: 'ctl ctl-select' }, [
    el('label', { class: 'ctl-label', htmlFor: id }, [opts.label]),
    select,
  ]);
  return { root, select };
}

export function toggle(opts: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  title?: string;
}): { root: HTMLElement; input: HTMLInputElement } {
  const id = `tg-${Math.random().toString(36).slice(2, 8)}`;
  const input = el('input', { type: 'checkbox', id, checked: opts.checked }) as HTMLInputElement;
  input.addEventListener('change', () => opts.onChange(input.checked));
  const root = el('div', { class: 'ctl ctl-toggle', title: opts.title ?? '' }, [
    el('label', { class: 'switch', htmlFor: id }, [input, el('span', { class: 'slider-track' })]),
    el('label', { class: 'ctl-label', htmlFor: id }, [opts.label]),
  ]);
  return { root, input };
}

export function button(
  label: string,
  onClick: () => void,
  className = '',
): HTMLButtonElement {
  const b = el('button', { class: `btn ${className}`.trim(), type: 'button' }, [label]);
  b.addEventListener('click', onClick);
  return b;
}

export interface SegmentedHandle {
  root: HTMLElement;
  setActive: (value: string) => void;
}

export function segmented(opts: {
  label: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
}): SegmentedHandle {
  const buttons = new Map<string, HTMLButtonElement>();
  const group = el('div', { class: 'segmented', role: 'group' });
  group.setAttribute('aria-label', opts.label);
  for (const o of opts.options) {
    const b = el('button', { class: 'seg-btn', type: 'button' }, [o.label]);
    b.addEventListener('click', () => opts.onChange(o.value));
    buttons.set(o.value, b);
    group.append(b);
  }
  const setActive = (value: string) => {
    for (const [v, b] of buttons) {
      const on = v === value;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
  };
  setActive(opts.value);
  const root = el('div', { class: 'ctl ctl-segmented' }, [
    el('label', { class: 'ctl-label' }, [opts.label]),
    group,
  ]);
  return { root, setActive };
}

export function section(title: string, body: HTMLElement, opts: { icon?: string } = {}): HTMLElement {
  return el('section', { class: 'panel-section' }, [
    el('h2', { class: 'section-title' }, [opts.icon ? `${opts.icon} ${title}` : title]),
    body,
  ]);
}

export interface MeterHandle {
  root: HTMLElement;
  set: (level: number, clip: boolean) => void;
}

export function meter(label: string): MeterHandle {
  const fill = el('div', { class: 'meter-fill' });
  const bar = el('div', { class: 'meter-bar' }, [fill]);
  const root = el('div', { class: 'meter' }, [
    el('span', { class: 'meter-label' }, [label]),
    bar,
  ]);
  return {
    root,
    set: (level: number, clip: boolean) => {
      fill.style.width = `${Math.max(0, Math.min(1, level)) * 100}%`;
      fill.classList.toggle('clip', clip);
    },
  };
}
