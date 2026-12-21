const X_URL = 'https://x.com/holofancmm';

/** The bottom of the main pages: the X link, the notice set in the admin, and the copyright line. */
export function Footer({ text }: { text: string }) {
  return (
    <footer>
      <p className="social">
        <a className="social-x" href={X_URL} target="_blank" rel="noopener noreferrer" aria-label="Follow us on X (opens in a new tab)" title="X">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg>
        </a>
      </p>
      <p>{text}</p>
      <p className="copy">© 2026 Community MikoMask</p>
    </footer>
  );
}
