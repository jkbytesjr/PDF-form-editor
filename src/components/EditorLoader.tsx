"use client";

import dynamic from "next/dynamic";

// The editor depends on canvas, workers and other browser APIs: no prerendering.
const Editor = dynamic(() => import("./Editor"), {
  ssr: false,
  loading: () => <p className="grid h-dvh place-items-center text-sm text-zinc-500">Loading editor…</p>,
});

export default function EditorLoader() {
  return <Editor />;
}
