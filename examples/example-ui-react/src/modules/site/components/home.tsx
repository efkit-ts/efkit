import { useState } from "react";

/** The theme's utilities are Tailwind classes, on the element that shows them. */
export function Home() {
  const [clicks, setClicks] = useState(0);
  return (
    <>
      <button
        className="clicks mb-4 rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700"
        onClick={() => setClicks((n) => n + 1)}
      >
        {`Clicked ${clicks} times in the browser`}
      </button>
      <p className="theme-note rounded-md border-l-4 border-green-500 bg-green-50 px-4 py-3">
        A theme composed with <span className="accent text-purple-700">Tailwind CSS</span>.
      </p>
      <ul className="tour">
        <li>
          <a href="/users">/users</a>
          <span>
            A section: a layout over <code>/users</code> with its own data, and a list page.
          </span>
        </li>
        <li>
          <a href="/users/2">/users/2</a>
          <span>The same page with an id: the list stays and a slot shows the detail over it.</span>
        </li>
        <li>
          <a href="/users/99">/users/99</a>
          <span>An id nobody has: the slot's own data says so.</span>
        </li>
        <li>
          <a href="/dashboard?range=week">/dashboard?range=week</a>
          <span>
            Stats loaded by the page's handler in its module scope, and the request's query as
            context.
          </span>
        </li>
      </ul>
    </>
  );
}
