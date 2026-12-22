/**
 * Whether the page plays as a film ("on"), shows one still per scene because motion is unwanted ("ask"),
 * or shows stills because this browser cannot do more ("none"). It lives on <html>, so CSS can follow it.
 */
export type Mode = "on" | "ask" | "none";

const listeners = new Set<() => void>();
const root = () => document.documentElement;

export const mode = {
  get: (): Mode => (root().dataset.film as Mode | undefined) ?? "none",
  server: (): Mode => "none",
  set(next: Mode) {
    if (root().dataset.film === next) return;
    root().dataset.film = next;
    if (next !== "on") delete root().dataset.picture;
    listeners.forEach((tell) => tell());
  },
  subscribe(tell: () => void) {
    listeners.add(tell);
    return () => void listeners.delete(tell);
  },
};

/** Choices last until the tab is closed. */
export const remember = {
  get(key: string) {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      sessionStorage.setItem(key, value);
    } catch {
      // some private windows refuse; the choice then lasts for this page
    }
  },
};

/**
 * Runs before the first paint, so the page never lays itself out twice. In the film the words wait to be told when to show.
 * If nobody has told them long after everything has loaded, something is broken, and the page of stills takes over.
 */
export const CHOOSE = `(function(d,w){try{var s=null;try{s=w.sessionStorage.getItem("film")}catch(e){}var c=w.navigator.connection;d.film=!w.WebGL2RenderingContext?"none":s==="play"||w.location.search.indexOf("film=on")>0?"on":w.matchMedia("(prefers-reduced-motion: reduce)").matches||(c&&c.saveData)?"ask":"on";w.addEventListener("load",function(){w.setTimeout(function(){if(!d.told)d.film="none"},9000)})}catch(e){}})(document.documentElement.dataset,window)`;
