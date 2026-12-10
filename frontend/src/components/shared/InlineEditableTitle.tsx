import { useState, useEffect, useLayoutEffect, useRef, useCallback, useImperativeHandle } from 'react';
import type { CSSProperties, Ref } from 'react';
import { useUpdateTask } from '../../hooks/useTasks';
import { TASK_TITLE_FIELD_RIGHT_INSET_PX } from './taskTitleFieldConstants';

const textareaBoxStyle: CSSProperties = {
  border: 'none',
  background: 'transparent',
  outline: 'none',
  resize: 'none',
  overflow: 'hidden',
  padding: 0,
  margin: 0,
  fontFamily: 'inherit',
  display: 'block',
  minWidth: 0,
  maxWidth: '100%',
};

const mirrorStyle: CSSProperties = {
  position: 'absolute',
  left: 0,
  top: 0,
  zIndex: -1,
  whiteSpace: 'pre-wrap',
  visibility: 'hidden',
  pointerEvents: 'none',
  width: 'max-content',
  maxWidth: 'none',
  padding: 0,
  margin: 0,
  fontFamily: 'inherit',
  boxSizing: 'border-box',
};

export interface InlineEditableTitleHandle {
  save: () => Promise<boolean>;
}

export function InlineEditableTitle({
  taskId,
  initialTitle,
  style,
  ref: editorRef,
}: {
  taskId: string;
  initialTitle: string;
  style?: CSSProperties;
  ref?: Ref<InlineEditableTitleHandle>;
}) {
  const [value, setValue] = useState(initialTitle);
  const { mutateAsync: updateTask } = useUpdateTask();
  const ref = useRef<HTMLTextAreaElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const valueRef = useRef(value);
  const savedRef = useRef(initialTitle);
  const pendingSaveRef = useRef<Promise<boolean>>(Promise.resolve(true));
  valueRef.current = value;

  const {
    width: _ignoreW,
    height: _ignoreH,
    minWidth: _ignoreMinW,
    maxWidth: _ignoreMaxW,
    alignSelf: _ignoreAlign,
    ...typographyStyle
  } = style ?? {};

  useEffect(() => {
    if (valueRef.current === savedRef.current) setValue(initialTitle);
    savedRef.current = initialTitle;
  }, [initialTitle]);

  const save = useCallback(() => {
    const current = valueRef.current;
    const pending = pendingSaveRef.current.then(async () => {
      if (current === savedRef.current) return true;
      try {
        await updateTask({ id: taskId, data: { title: current } });
        savedRef.current = current;
        return true;
      } catch {
        return false;
      }
    });
    pendingSaveRef.current = pending;
    return pending;
  }, [taskId, updateTask]);

  useImperativeHandle(editorRef, () => ({ save }), [save]);
  useEffect(() => () => { void save(); }, [save]);

  const syncTitleLayout = useCallback(() => {
    const el = ref.current;
    const wrap = rowRef.current;
    const mirror = measureRef.current;
    if (!el || !wrap || !mirror) return;
    const cs = getComputedStyle(wrap);
    const pl = parseFloat(cs.paddingLeft) || 0;
    const pr = parseFloat(cs.paddingRight) || 0;
    const maxW = wrap.clientWidth - pl - pr;
    // getBoundingClientRect avoids integer truncation; ceil prevents textarea clipping vs mirror
    const needed = Math.ceil(mirror.getBoundingClientRect().width);
    const w = Math.min(Math.max(needed, 1), maxW);
    el.style.width = `${w}px`;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  useLayoutEffect(() => {
    syncTitleLayout();
  }, [value, syncTitleLayout]);

  useEffect(() => {
    const wrap = rowRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver(() => syncTitleLayout());
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [syncTitleLayout]);

  return (
    <div
      ref={rowRef}
      style={{
        position: 'relative',
        boxSizing: 'border-box',
        width: '100%',
        minWidth: 0,
        maxWidth: '100%',
        paddingRight: TASK_TITLE_FIELD_RIGHT_INSET_PX,
      }}
    >
      <span ref={measureRef} aria-hidden style={{ ...mirrorStyle, ...typographyStyle }}>
        {value.length > 0 ? value : '\u00a0'}
      </span>
      <textarea
        ref={ref}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        rows={1}
        style={{
          ...textareaBoxStyle,
          ...typographyStyle,
        }}
      />
    </div>
  );
}
