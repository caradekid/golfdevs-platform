'use client';

/** Ticking it recalculates the total, so nobody pays without the extra for not pressing a button. */
export default function AutoCheck({ name, value, label, checked }: { name: string; value: string; label: string; checked: boolean }) {
  return (
    <label className="flex min-h-8 cursor-pointer items-center gap-2.5">
      <input type="checkbox" name={name} value={value} className="size-4 accent-primary" defaultChecked={checked} onChange={(e) => e.currentTarget.form!.requestSubmit()} /> {label}
    </label>
  );
}
