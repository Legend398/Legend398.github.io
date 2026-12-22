"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { profile } from "@/lib/portfolio";

const [first, ...rest] = profile.name.split(" ");

type HomeProps = { place: string; path: string; className?: string; "data-nav"?: string; children: ReactNode };

/** A place on the home page. On that page itself it is a plain anchor, which the browser follows every time it is pressed. Next follows its own only once. */
function Home({ place, path, ...rest }: HomeProps) {
  return path === "/" ? <a href={`#${place || "main-content"}`} {...rest} /> : <Link href={place ? `/#${place}` : "/"} {...rest} />;
}

export function SiteHeader() {
  const path = usePathname();
  return (
    <header className="siteHeader" data-menu>
      <Home place="" path={path} className="siteName">
        {first}
        <span className="surname">&nbsp;{rest.join(" ")}</span>
      </Home>
      <nav aria-label="Main">
        <Home place="work" path={path} data-nav="work">
          Work
        </Home>
        <Home place="about" path={path} data-nav="about">
          About
        </Home>
        <a href={profile.resume}>Résumé</a>
        <Home place="contact" path={path} data-nav="contact">
          Contact
        </Home>
      </nav>
    </header>
  );
}
