/** A link that leaves the site. It opens beside this page, and says so to people who cannot see that. */
export function Out({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  return (
    <a className={className} href={href} rel="noreferrer" target="_blank">
      {children}
      <span className="srOnly"> (opens in a new tab)</span>
    </a>
  );
}
