
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from "react";
import { useLocation } from "react-router";
import { ToastContext } from "../useToast";
import "../styles/feedback.css";

const toastDuration = 3000;

const supportsPopover =
  typeof HTMLElement !== "undefined" &&
  "showPopover" in HTMLElement.prototype;

function ToastCard({ notice, onDismiss, onClose }) {
  const remaining = useRef(toastDuration);

  const [focused, setFocused] = useState(false);
  const [interacting, setInteracting] = useState(false);

  const isError = notice.type === "error";

  useEffect(() => {
    // Errors remain visible until manually dismissed.
    if (isError || focused || interacting) return;

    const started = performance.now();

    const timer = window.setTimeout(
      () => onDismiss(notice.id),
      remaining.current
    );

    return () => {
      window.clearTimeout(timer);

      remaining.current = Math.max(
        0,
        remaining.current - (performance.now() - started)
      );
    };
  }, [isError, focused, interacting, notice.id, onDismiss]);

  return (
    <div
      className={`doin-toast-card doin-toast--${notice.type}`}
      data-toast-id={notice.id}
      onPointerEnter={() => setInteracting(true)}
      onPointerLeave={() => setInteracting(false)}
      onPointerCancel={() => setInteracting(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <circle cx="12" cy="12" r="9" />

        {isError ? (
          <>
            <path d="M12 7v6" />
            <path d="M12 16h.01" />
          </>
        ) : (
          <path d="m8 12 2.5 2.5L16 9" />
        )}
      </svg>

      <p>{notice.message}</p>

      <button
        type="button"
        className="doin-button doin-toast-close"
        aria-label="Dismiss notification"
        onClick={() => onClose(notice.id)}
      >
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}

function ToastStack({ notices, onDismiss }) {
  const toastRef = useRef(null);
  const previousFocus = useRef(null);
  const { key: routeKey } = useLocation();

  useLayoutEffect(() => {
    const toast = toastRef.current;

    if (supportsPopover && !toast.matches(":popover-open")) {
      toast.showPopover();
    }
  }, []);

  useLayoutEffect(() => {
    const toast = toastRef.current;

    function placeToast() {
      toast.style.removeProperty("top");

      const navTop =
        document.querySelector(".navbar")
          ?.getBoundingClientRect().top ?? window.innerHeight;

      const visibleBottom =
        (window.visualViewport?.height ?? window.innerHeight) +
        (window.visualViewport?.offsetTop ?? 0);

      const limit = Math.min(navTop, visibleBottom) - 8;

      toast.style.maxHeight = `${Math.max(
        0,
        limit - toast.getBoundingClientRect().top
      )}px`;

      const box = toast.getBoundingClientRect();

      const controls = Array.from(
        document.querySelectorAll(
          ".app-layout :is(a[href], button, input, select, textarea, summary), #root > main :is(a[href], button, input, select, textarea, summary)"
        ),
        (element) => element.getBoundingClientRect()
      ).filter((control) =>
        control.width &&
        control.height &&
        control.bottom > box.top &&
        control.top < limit &&
        control.right > box.left &&
        control.left < box.right
      ).sort((a, b) => a.top - b.top);

      let top = box.top;

      for (const control of controls) {
        if (top + box.height + 4 <= control.top) break;

        if (top < control.bottom + 4) {
          top = control.bottom + 4;
        }
      }

      const fits = top + box.height <= limit;

      toast.toggleAttribute("data-overlap", !fits);

      if (fits) toast.style.top = `${top}px`;
    }

    placeToast();

    const observer = new ResizeObserver(placeToast);
    observer.observe(toast);

    const content = document.querySelector(".page-content");
    const mutations = new MutationObserver(placeToast);

    if (content) {
      observer.observe(content);

      mutations.observe(content, {
        childList: true,
        subtree: true,
        characterData: true
      });
    }

    window.addEventListener("scroll", placeToast, {
      passive: true
    });

    window.addEventListener("resize", placeToast);

    window.visualViewport?.addEventListener(
      "resize", placeToast
    );

    window.visualViewport?.addEventListener(
      "scroll", placeToast
    );

    return () => {
      observer.disconnect();
      mutations.disconnect();

      window.removeEventListener("scroll", placeToast);
      window.removeEventListener("resize", placeToast);

      window.visualViewport?.removeEventListener(
        "resize", placeToast
      );

      window.visualViewport?.removeEventListener(
        "scroll", placeToast
      );
    };
  }, [routeKey]);

  function closeNotice(id) {
    const stack = toastRef.current;

    const card = stack.querySelector(
      `[data-toast-id="${id}"]`
    );

    if (card?.contains(document.activeElement)) {
      const next = Array.from(
        stack.querySelectorAll(".doin-toast-card")
      ).find((item) => item !== card);

      if (next) {
        next.querySelector("button")?.focus();
      } else if (previousFocus.current?.isConnected) {
        previousFocus.current.focus({
          preventScroll: true
        });
      }
    }

    onDismiss(id);
  }

  return (
    <div
      className="doin-toast"
      ref={toastRef}
      popover={supportsPopover ? "manual" : undefined}
      role="region"
      aria-label="Notification"
      onFocusCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          previousFocus.current = event.relatedTarget;
        }
      }}
    >
      {notices.map((notice) => (
        <ToastCard
          key={notice.id}
          notice={notice}
          onDismiss={onDismiss}
          onClose={closeNotice}
        />
      ))}
    </div>
  );
}

export default function ToastProvider({ children }) {
  const [notices, setNotices] = useState([]);
  const nextId = useRef(0);

  const showToast = useCallback((message, type = "success") => {
    if (typeof message !== "string" || !message.trim()) {
      return;
    }

    const next = {
      id: ++nextId.current,
      message: message.trim(),
      type: type === "error" ? "error" : "success"
    };

    setNotices((current) => {
      const duplicate = current.some((notice) =>
        notice.message === next.message &&
        notice.type === next.type
      );

      if (duplicate) return current;

      return [...current, next];
    });
  }, []);

  const dismiss = useCallback((id) => {
    setNotices((current) =>
      current.filter((notice) => notice.id !== id)
    );
  }, []);

  return (
    <ToastContext.Provider value={showToast}>
      {children}

      <div
        className="doin-sr-only"
        role="status"
        aria-atomic="false"
        aria-relevant="additions text"
      >
        {notices.filter((notice) => notice.type === "success")
          .map((notice) => (
            <p key={notice.id}>{notice.message}</p>
          ))}
      </div>

      <div
        className="doin-sr-only doin-toast-error-announcement"
        aria-live="assertive"
        aria-atomic="false"
        aria-relevant="additions text"
      >
        {notices.filter((notice) => notice.type === "error")
          .map((notice) => (
            <p key={notice.id}>{notice.message}</p>
          ))}
      </div>

      {notices.length > 0 && (
        <ToastStack
          notices={notices}
          onDismiss={dismiss}
        />
      )}
    </ToastContext.Provider>
  );
}
