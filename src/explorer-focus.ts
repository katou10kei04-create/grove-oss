import { useLayoutEffect, useRef } from "react";

export interface DetailFocusRequest {
  keyboard: boolean;
  returnTo: HTMLElement | null;
}

// Non-modal panes keep list/pane navigation available. Pointer selection must
// not move focus or scroll the page.
export function useDetailFocus(key: string, request?: DetailFocusRequest) {
  const panel = useRef<HTMLElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  const keyboard = useRef(false);
  useLayoutEffect(() => {
    const element = panel.current;
    const previous = document.activeElement;
    if (!element || !(previous instanceof HTMLElement)) return;
    if (request) origin.current = request.returnTo;
    else if (previous !== document.body && !element.contains(previous))
      origin.current = previous;
    const fromKeyboard = request?.keyboard ?? (
      previous.matches(":focus-visible") ||
      (previous === document.body && keyboard.current)
    );
    if (!element.contains(previous) && fromKeyboard)
      element.focus({ preventScroll: true });
    keyboard.current = fromKeyboard;
    const keydown = () => { keyboard.current = true; };
    const pointerdown = () => { keyboard.current = false; };
    element.addEventListener("keydown", keydown, true);
    element.addEventListener("pointerdown", pointerdown, true);
    return () => {
      element.removeEventListener("keydown", keydown, true);
      element.removeEventListener("pointerdown", pointerdown, true);
      if (element.contains(document.activeElement) ||
          (document.activeElement === document.body && keyboard.current)) {
        const visibleOrigin = origin.current?.isConnected &&
          origin.current.getClientRects().length > 0 &&
          getComputedStyle(origin.current).visibility !== "hidden";
        const target = visibleOrigin ? origin.current :
          origin.current?.closest(".sidebar")
            ? element.closest(".app-shell")?.querySelector<HTMLElement>(".mobile-menu")
            : element.closest("main");
        target?.focus({ preventScroll: true });
      }
    };
  }, [key, request]);
  return panel;
}

export function useMobileMenuFocus(open: boolean) {
  const menu = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    const mobile = window.matchMedia("(max-width: 650px)");
    if (mobile.matches) {
      if (open)
        menu.current
          ?.querySelector<HTMLElement>("button:not(:disabled), a[href]")
          ?.focus({ preventScroll: true });
      else if (wasOpen.current && (
        menu.current?.contains(document.activeElement) ||
        document.activeElement === document.body ||
        document.activeElement?.classList.contains("sidebar-overlay")
      )) button.current?.focus({ preventScroll: true });
    }
    wasOpen.current = open;
    const resize = () => {
      if (mobile.matches && !open && menu.current?.contains(document.activeElement))
        button.current?.focus({ preventScroll: true });
    };
    mobile.addEventListener("change", resize);
    return () => mobile.removeEventListener("change", resize);
  }, [open]);
  return { menu, button };
}
