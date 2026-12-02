(() => {
  type EventName = "vote" | "voted" | "resize" | "ready" | "error";
  type Listener = (payload: Record<string, unknown>) => void;

  const listeners: Record<string, Listener[]> = {};
  const win = window as unknown as {
    PollPulse?: {
      on: (event: EventName, cb: Listener) => () => void;
    };
  };

  if (!win.PollPulse) {
    win.PollPulse = {
      on(event: EventName, cb: Listener) {
        const key = event === "vote" ? "voted" : event;
        if (!listeners[key]) listeners[key] = [];
        listeners[key].push(cb);
        return () => {
          listeners[key] = (listeners[key] ?? []).filter((fn) => fn !== cb);
        };
      },
    };
  }

  const current =
    (document.currentScript as HTMLScriptElement | null) ||
    document.querySelector<HTMLScriptElement>("script[data-poll]");

  if (!current) return;
  const code = current.getAttribute("data-poll");
  if (!code) return;

  const scriptOrigin = new URL(current.src, window.location.href).origin;
  const params = new URLSearchParams();
  const theme = current.getAttribute("data-theme") || "auto";
  const results = current.getAttribute("data-results") || "1";
  const compact = current.getAttribute("data-compact");
  const accent = current.getAttribute("data-accent");

  params.set("theme", theme);
  params.set("results", results);
  if (compact) params.set("compact", compact);
  if (accent) params.set("accent", accent);

  const iframeSrc = `${scriptOrigin}/embed/${encodeURIComponent(code)}?${params.toString()}`;
  const iframe = document.createElement("iframe");
  iframe.title = `PollPulse ${code}`;
  iframe.style.width = "100%";
  iframe.style.minHeight = "220px";
  iframe.style.border = "0";
  iframe.style.overflow = "hidden";
  iframe.setAttribute(
    "sandbox",
    "allow-scripts allow-same-origin allow-forms allow-popups",
  );

  let loaded = false;
  const loadIframe = () => {
    if (loaded) return;
    loaded = true;
    iframe.src = iframeSrc;
  };

  if (typeof IntersectionObserver !== "undefined") {
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        loadIframe();
        observer.disconnect();
      }
    });
    observer.observe(iframe);
  } else {
    loadIframe();
  }

  window.addEventListener("message", (event: MessageEvent) => {
    if (event.origin !== scriptOrigin) return;
    const data = event.data as {
      source?: string;
      v?: number;
      type?: string;
      payload?: Record<string, unknown>;
    } | null;
    if (!data || data.source !== "pollpulse" || data.v !== 1 || !data.type) return;

    if (data.type === "resize" && data.payload && typeof data.payload.height === "number") {
      iframe.style.height = `${data.payload.height}px`;
    }

    const cbs = listeners[data.type] ?? [];
    for (const cb of cbs) {
      try {
        cb(data.payload ?? {});
      } catch {
        // Ignore host listener error
      }
    }
  });

  current.parentNode?.insertBefore(iframe, current.nextSibling);
})();
