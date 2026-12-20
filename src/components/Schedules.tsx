"use client";
// src/components/Schedules.tsx
// The saved email reports. Shows only in a browser that opened the private
// link, because the Worker refuses the list to everyone else.

import { useEffect, useState } from "react";
import { deleteSchedule, listSchedules, type Schedule } from "@/lib/api";

export default function Schedules({ saved }: { saved: Schedule | null }) {
  const [items, setItems] = useState<Schedule[] | null>(null);
  const [status, setStatus] = useState("");

  useEffect(() => {
    let live = true;
    listSchedules().then((list) => live && setItems(list));
    return () => {
      live = false;
    };
  }, []);

  // Show a new save at once, replacing the old entry for the same page.
  useEffect(() => {
    if (!saved) return;
    queueMicrotask(() => setItems((list) => [...(list ?? []).filter((s) => s.id !== saved.id), saved]));
  }, [saved]);

  if (!items) {
    return (
      <section className="block schedules" aria-labelledby="schedules-title">
        <h2 id="schedules-title">Email reports</h2>
        <p className="muted">
          Save a check as a daily or weekly email, and get only the problems that are new since the last report. Saved reports show here after you enter the owner code in the email form under a check.
        </p>
      </section>
    );
  }

  async function remove(item: Schedule) {
    if (await deleteSchedule(item.id)) {
      setItems((list) => (list ?? []).filter((s) => s.id !== item.id));
      setStatus(`Stopped the email report for ${item.url}.`);
    } else {
      setStatus("The report could not be removed. Try again.");
    }
  }

  return (
    <section className="block schedules" aria-labelledby="schedules-title">
      <h2 id="schedules-title">Email reports</h2>
      {items.length === 0 ? (
        <p className="muted">No email reports yet. Run a check, then choose &ldquo;Email me this report&rdquo; under the results.</p>
      ) : (
        <ul className="schedules__list">
          {items.map((item) => (
            <li key={item.id}>
              <div>
                <p className="schedules__url">{item.url}</p>
                <p className="muted">
                  To {item.email}, {item.frequency === "daily" ? "every morning" : "every Monday morning"}
                  {item.lighthouse ? ", with Lighthouse" : ""}
                  {item.checkLinks ? ", with link checks" : ""}
                  {item.confirmed === false ? ". Waiting for the address to confirm Cloudflare's email." : ""}
                </p>
              </div>
              <button type="button" className="button button--small" onClick={() => remove(item)}>
                Stop<span className="visually-hidden"> the email report for {item.url}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="status" role="status" aria-live="polite">
        {status}
      </p>
    </section>
  );
}
