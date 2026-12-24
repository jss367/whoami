# whoami

A single-page demo of what a website can learn from your browser, network, and interactions.

Hosted at https://jss367.github.io/whoami/

## Try it

- Scroll, copy some text, or switch tabs. The activity panel measures how long sections are visible and shows pointer movement in a grid. Several sections can be visible at once.
- Resize the window or switch networks and reload. Compare which fingerprint inputs changed and which stayed the same. The network address, window size, pixel ratio, and color scheme are tracked separately from the combined fingerprint.
- Clear just the visit cookie to see the local counter continue. Open another copy of the page to see the tabs discover each other.
- Share your location to compare the browser’s estimate with the IP estimate. The page calculates the distance locally.

## What the demo stores and sends

The page asks [ipapi](https://ipapi.co/) for an estimate based on the public IP address. The latency test fetches this page again. The page never uploads activity totals, the heatmap, fingerprint hashes, or browser location coordinates.

- **Page memory** holds the activity totals, a coarse grid of pointer movements, and the two location estimates. Copy events increment a counter without reading the clipboard.
- **A first-party cookie** stores the visit count and last visit time for up to a year. Like other cookies, it accompanies matching requests to the host.
- **Local storage** holds a separate visit count and hashes from the last completed comparison, including a hash of the IP address. Hashes can still be identifying. Clearing site data removes the stored comparison and both counters.
- **BroadcastChannel** lets copies of the demo in the same storage partition exchange temporary tab IDs and presence messages. A sleeping tab may stop responding.
