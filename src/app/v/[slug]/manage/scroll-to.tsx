'use client';

import { useEffect, useRef } from 'react';

/** Opens the calendar at the given row instead of at the start of the day. */
export default function ScrollTo({ row }: { row: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const box = ref.current?.parentElement;
    const target = box?.querySelectorAll<HTMLTableRowElement>('tbody tr')[row];
    const head = box?.querySelector('thead');
    if (box && target && head) box.scrollTop = target.offsetTop - head.offsetHeight;
  }, [row]);
  return <span ref={ref} hidden />;
}
