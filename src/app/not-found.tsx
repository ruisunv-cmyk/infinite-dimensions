import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="not-found">
      <p className="kicker">Signal lost · 404</p>
      <h1 className="not-found-title">
        This passage <em>does not exist</em>.
      </h1>
      <p>
        The address you followed is not one of the six worlds. It may have been a
        fragment of a fragment — a corridor that folded back on itself and closed. The
        Threshold and the Nexus are still exactly where you left them.
      </p>
      <div className="not-found-links">
        <Link href="/">Return to the Threshold</Link>
        <Link href="/nexus">Enter the Nexus</Link>
        <Link href="/archive">Open the Archive</Link>
      </div>
    </main>
  );
}
