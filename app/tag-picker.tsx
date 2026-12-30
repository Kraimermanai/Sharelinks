"use client";

import { FORMAT_TAGS, TOPIC_TAGS } from "@/lib/tags";

export function TopicPicker({
  topic,
  onChange,
}: {
  topic: string;
  onChange: (slug: string) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-2 text-sm">
      <legend className="font-medium">Ämne</legend>
      <div className="flex flex-wrap gap-2">
        {TOPIC_TAGS.map((item) => {
          const selected = topic === item.slug;
          return (
            <button
              key={item.slug}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(item.slug)}
              className={`sl-chip ${selected ? "is-active" : ""}`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function FormatPicker({
  formats,
  onChange,
}: {
  formats: string[];
  onChange: (next: string[]) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-2 text-sm">
      <legend className="font-medium">Format (högst två)</legend>
      <div className="flex flex-wrap gap-2">
        {FORMAT_TAGS.map((item) => {
          const selected = formats.includes(item.slug);
          return (
            <button
              key={item.slug}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                if (selected) {
                  onChange(formats.filter((slug) => slug !== item.slug));
                  return;
                }
                if (formats.length >= 2) {
                  return;
                }
                onChange([...formats, item.slug]);
              }}
              className={`sl-chip ${selected ? "is-active" : ""}`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
