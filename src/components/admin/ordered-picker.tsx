"use client";
import { useState, useEffect } from "react";
import { api } from "../api";
import { ArrowUp, ArrowDown, X } from "lucide-react";
import { dictionary, type Locale } from "@/i18n";
import { Button } from "../ui/button";
export function OrderedPicker({
  name,
  label,
  initial,
  options,
  locale,
  searchUrl,
}: {
  name: string;
  label: string;
  initial: string[];
  options: { id: string; label: string }[];
  locale: Locale;
  searchUrl?: string;
}) {
  const d = dictionary(locale),
    [selected, setSelected] = useState(initial);
  const [query, setQuery] = useState("");
  const [remote, setRemote] = useState<typeof options | null>(null);
  const [searchError, setSearchError] = useState(false);
  const [searching, setSearching] = useState(false);
  const [labels, setLabels] = useState(
    new Map(options.map((option) => [option.id, option.label])),
  );
  const available = remote ?? options;
  useEffect(() => {
    if (!searchUrl) return;
    let active = true;
    const timer = setTimeout(() => {
      setSearching(true);
      setSearchError(false);
      void api<{ id: string; name?: string; title?: string }[]>(
        `${searchUrl}&q=${encodeURIComponent(query)}`,
      )
        .then((result) => {
          if (active) {
            const next = result.data.map((item) => ({
              id: item.id,
              label: item.name ?? item.title ?? item.id,
            }));
            setRemote(next);
            setLabels(
              (previous) =>
                new Map([
                  ...previous,
                  ...next.map((item) => [item.id, item.label] as const),
                ]),
            );
          }
        })
        .catch(() => {
          if (active) setSearchError(true);
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, searchUrl]);
  useEffect(() => {
    if (!searchUrl || !initial.length) return;
    let active = true;
    void api<{ id: string; name?: string; title?: string }[]>(
      `${searchUrl}&ids=${encodeURIComponent(initial.join(","))}`,
    )
      .then((result) => {
        if (active)
          setLabels(
            (previous) =>
              new Map([
                ...previous,
                ...result.data.map(
                  (item) =>
                    [item.id, item.name ?? item.title ?? item.id] as const,
                ),
              ]),
          );
      })
      .catch(() => {
        if (active) setSearchError(true);
      });
    return () => {
      active = false;
    };
  }, [initial, searchUrl]);
  function move(index: number, direction: number) {
    setSelected((previous) => {
      const next = [...previous];
      [next[index], next[index + direction]] = [
        next[index + direction],
        next[index],
      ];
      return next;
    });
  }
  return (
    <fieldset className="field full">
      <legend>{label}</legend>
      {searchUrl && (
        <label className="field">
          <span>{d.search}</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      )}
      {searching && <p role="status">{d.loading}</p>}
      {searchError && <p role="alert">{d.error}</p>}
      {selected.length > 0 && (
        <div className="ordered-selection">
          <span className="small">{d.selected}</span>
          {selected.map((id, index) => (
            <div key={id} className="ordered-selection-row">
              <input type="hidden" name={name} value={id} />
              <span>
                {index + 1}. {labels.get(id) ?? d.loading}
              </span>
              <div>
                <Button
                  variant="ghost"
                  size="icon"
                  type="button"
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                  aria-label={`${d.moveUp}: ${options.find((o) => o.id === id)?.label ?? ""}`}
                >
                  <ArrowUp size={15} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  type="button"
                  disabled={index === selected.length - 1}
                  onClick={() => move(index, 1)}
                  aria-label={`${d.moveDown}: ${options.find((o) => o.id === id)?.label ?? ""}`}
                >
                  <ArrowDown size={15} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  type="button"
                  onClick={() =>
                    setSelected((previous) =>
                      previous.filter((value) => value !== id),
                    )
                  }
                  aria-label={`${d.remove}: ${options.find((o) => o.id === id)?.label ?? ""}`}
                >
                  <X size={15} />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
      <label className="field" style={{ marginBottom: 0 }}>
        <span>{d.selectItems}</span>
        <select
          value=""
          onChange={(e) => {
            const id = e.target.value;
            if (id) setSelected((previous) => [...previous, id]);
          }}
        >
          <option value="">{d.choose}</option>
          {available
            .filter((o) => !selected.includes(o.id))
            .map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
        </select>
      </label>
    </fieldset>
  );
}
