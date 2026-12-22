"use client";

import { useEffect } from "react";

/**
 * Next only knows the history entries it made itself. After a plain #link, Back to that entry changes the address
 * and leaves the old page standing. This hands every such entry over to Next as soon as it exists.
 */
export function HashHistory() {
  useEffect(() => {
    const adopt = () => {
      if (!window.history.state) window.history.replaceState(null, "", window.location.href);
    };
    window.addEventListener("hashchange", adopt);
    return () => window.removeEventListener("hashchange", adopt);
  }, []);
  return null;
}
